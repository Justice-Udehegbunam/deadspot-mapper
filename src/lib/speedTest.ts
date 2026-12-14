/* ------------------------------------------------------------------ */
/*  Real-time network telemetry engine for the Live Speedometer        */
/* ------------------------------------------------------------------ */

/**
 * A `noscript`-free, callback-driven pipeline:
 *
 *   Stage A — ping probes to Cloudflare's edge → latency / jitter / loss
 *   Stage B — streamed parallel CF-edge downloads → live ticks + samples
 *   Stage C — concurrent 1 MB POST uploads to the edge → live upload ticks
 *
 * Every number travels over the user's real ISP path to a public internet
 * measurement point. If a stage cannot reach it (one polite retry per
 * stage), the run ends with no number for that stage — loopback results
 * are never substituted, so nothing can masquerade as an ISP measurement.
 */

export type Stage = "latency" | "download" | "upload" | "done";

export interface LatencyCard {
  latency: string;
  jitter: string;
  loss: string;
}

export interface DeadspotLog {
  id: string;
  timestamp: number;
  speedMbps: number;
  latencyMs: number;
  status: string;
}

export interface SpeedTestCallbacks {
  /** Aborting this signal cancels every in-flight request. */
  signal: AbortSignal;
  onStage: (stage: Stage) => void;
  onStatus: (text: string) => void;
  onSubtitle: (text: string) => void;
  /** Fired after every ping so the card fills in progressively. */
  onLatencyProgress: (card: LatencyCard) => void;
  onTick: (stage: "download" | "upload", mbps: number) => void;
  onDownloadFinal: (mbps: number) => void;
  onUploadFinal: (mbps: number) => void;
}

/* ------------------------- tuning constants ------------------------ */

const PING_COUNT = 8; // Stage A samples
const PING_TIMEOUT_MS = 3000;

/** Measurement target for latency/upload — the real internet path.
 *  Also used by the ISP Hub's 5-minute probe so both steps measure the
 *  same route; nothing local (loopback) may ever feed displayed numbers. */
export const CF_LATENCY_URL = (r: number) =>
  `https://speed.cloudflare.com/__down?bytes=0&r=${r}`;
const CF_UPLOAD_URL = "https://speed.cloudflare.com/__up";
const UPLOAD_TIMEOUT_MS = 25_000; // one 1 MB POST on a slow line
const UPLOAD_PARALLEL = 3; // Ookla-style aggregate: several concurrent 1 MB
// flows; cumulative accounting makes this safe (bytes ÷ window either way)

// Leaner second-shape used only when the first shape confirmed nothing: on a
// struggling uplink, one sequential half-MB POST acks where parallel MB
// posts starve (radio scheduling) — the configuration that matched the
// honest single-flow rate in field tests.
const RETRY_PAYLOAD_BYTES = 512 * 1024;
const RETRY_UPLOAD_PARALLEL = 1;
const RETRY_UPLOAD_TIMEOUT_MS = 30_000;

const DOWNLOAD_TICKS = 24; // Stage B sample ticks
const DOWNLOAD_DURATION_MS = 6000; // longer than a radio burst, shorter than Ookla's 15 s
const DOWNLOAD_STREAM_BYTES = 10_000_000; // teased from Cloudflare, streamed
const DOWNLOAD_PARALLEL = 4; // aggregate capacity, mirroring Ookla's method
const DOWNLOAD_MAX_BYTES = 60 * 1024 * 1024; // be kind to capped data plans

const UPLOAD_TICKS = 24; // Stage C sample ticks — informational; the loop is time-based
const UPLOAD_DURATION_MS = 6000; // window long enough to swallow the first burst
const UPLOAD_PAYLOAD_BYTES = 1024 * 1024; // 1 MB POST body to the edge
const UPLOAD_MAX_BYTES = 15 * 1024 * 1024; // cap total upload for data plans

const POOR_SPEED_THRESHOLD = 1.5; // Mbps — below this we log a dead spot

/* --------------------------- small helpers ------------------------- */

const sleep = (ms: number) =>
  new Promise<void>((resolve) => setTimeout(resolve, ms));

/** fetch() wrapper that never hangs forever and honors the outer signal. */
async function timedFetch(
  url: string,
  init: RequestInit,
  outer: AbortSignal,
  timeoutMs: number
): Promise<Response> {
  const inner = new AbortController();
  const onOuterAbort = () => inner.abort();
  outer.addEventListener("abort", onOuterAbort, { once: true });
  const timer = setTimeout(() => inner.abort(), timeoutMs);
  try {
    return await fetch(url, { ...init, signal: inner.signal });
  } finally {
    clearTimeout(timer);
    outer.removeEventListener("abort", onOuterAbort);
  }
}

function makePayload(bytes: number): Uint8Array {
  const buf = new Uint8Array(bytes);
  const CHUNK = 65536;
  for (let off = 0; off < buf.length; off += CHUNK) {
    crypto.getRandomValues(buf.subarray(off, Math.min(off + CHUNK, buf.length)));
  }
  return buf;
}

function mean(values: number[]): number {
  if (values.length === 0) return 0;
  return values.reduce((a, b) => a + b, 0) / values.length;
}

/* --------------------- connection type detection ------------------- */

export function connectionSubtitle(): string {
  if (typeof navigator === "undefined") return "Current: mobile network";
  if (!navigator.onLine) return "Current: offline — dead spot detected";

  const conn = (
    navigator as Navigator & { connection?: { type?: string; effectiveType?: string } }
  ).connection;
  if (!conn) return "Current: mobile network";

  const eff = conn.effectiveType ? ` (${conn.effectiveType})` : "";
  if (conn.type === "wifi") return `Current: Wi-Fi${eff}`;
  if (conn.type === "cellular") return `Current: mobile network${eff}`;
  if (conn.type) return `Current: ${conn.type}${eff}`;
  if (conn.effectiveType) return `Current: mobile network (${conn.effectiveType})`;
  return "Current: mobile network";
}

/* ------------------------ dead-spot logging ------------------------ */

export function appendDeadspotLog(
  entry: Omit<DeadspotLog, "id" | "timestamp"> & { id?: string; timestamp?: number }
): DeadspotLog | null {
  if (typeof window === "undefined") return null;
  const log: DeadspotLog = {
    id:
      typeof crypto !== "undefined" && "randomUUID" in crypto
        ? crypto.randomUUID()
        : `${Date.now()}-${Math.random().toString(16).slice(2)}`,
    timestamp: Date.now(),
    speedMbps: entry.speedMbps,
    latencyMs: entry.latencyMs,
    status: entry.status,
  };
  try {
    const raw = window.localStorage.getItem("deadspot_logs");
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    const records: DeadspotLog[] = Array.isArray(parsed) ? parsed : [];
    records.push(log);
    window.localStorage.setItem("deadspot_logs", JSON.stringify(records));
  } catch {
    try {
      window.localStorage.setItem("deadspot_logs", JSON.stringify([log]));
    } catch {
      /* storage full / private mode — swallow */
    }
  }
  return log;
}

/* --------------------------- Stage A: ping ------------------------- */

/** Run PING_COUNT pings against one endpoint and report progress live. */
async function pingStage(
  cb: SpeedTestCallbacks,
  urlFor: (r: number) => string
): Promise<{ rtts: number[]; failures: number }> {
  const rtts: number[] = [];
  let failures = 0;

  const publish = () => {
    cb.onLatencyProgress({
      latency: rtts.length ? mean(rtts).toFixed(0) : "--",
      jitter:
        rtts.length >= 2
          ? mean(
              rtts.slice(1).map((v, i) => Math.abs(v - rtts[i]))
            ).toFixed(1)
          : "--",
      loss: rtts.length === 0 && failures === PING_COUNT
        ? "--"
        : ((failures / PING_COUNT) * 100).toFixed(1),
    });
  };

  for (let i = 0; i < PING_COUNT; i++) {
    if (cb.signal.aborted) break;
    const t0 = performance.now();
    try {
      const res = await timedFetch(
        urlFor(Math.random()),
        { method: "GET" },
        cb.signal,
        PING_TIMEOUT_MS
      );
      if (!res.ok) throw new Error(String(res.status));
      await res.blob(); // drain the body so the round trip is complete
      rtts.push(performance.now() - t0);
    } catch {
      failures += 1;
    }
    publish();
  }

  return { rtts, failures };
}

async function measureLatency(
  cb: SpeedTestCallbacks
): Promise<{ latencyMs: number; jitterMs: number; lossPct: number }> {
  // Primary: ping the Cloudflare edge — a REAL round trip over the user's
  // ISP path.
  let probe = await pingStage(cb, CF_LATENCY_URL);
  if (probe.rtts.length === 0 && !cb.signal.aborted) {
    // One polite retry: transient blips close the door and reopen quickly.
    cb.onStatus("First ping round didn't get through — retrying once...");
    await sleep(1200);
    if (!cb.signal.aborted) probe = await pingStage(cb, CF_LATENCY_URL);
  }
  const rtts = probe.rtts;
  const failures = probe.failures;

  const latencyMs = mean(rtts);
  const jitterMs =
    rtts.length >= 2
      ? mean(rtts.slice(1).map((v, i) => Math.abs(v - rtts[i])))
      : 0;
  const lossPct = (failures / PING_COUNT) * 100;

  cb.onLatencyProgress({
    latency: rtts.length ? latencyMs.toFixed(0) : "--",
    jitter: rtts.length >= 2 ? jitterMs.toFixed(1) : "--",
    loss: rtts.length === 0 ? "--" : lossPct.toFixed(1),
  });

  return { latencyMs, jitterMs, lossPct };
}

/* ------------------------- Stage B: download ----------------------- */

/** One full download window against the edge. Returns 0 when nothing
 *  moved (edge unreachable / aborted) — callers decide the retry policy. */
async function attemptDownload(
  cb: SpeedTestCallbacks,
  controller: AbortController
): Promise<number> {
  let bytes = 0;

  const chain = async (index: number) => {
    try {
      let res = await fetch(
        `https://speed.cloudflare.com/__down?bytes=${DOWNLOAD_STREAM_BYTES}&ch=${index}&r=${Math.random()}`,
        { cache: "no-store", signal: controller.signal, mode: "cors" }
      );
      if (!res.ok || !res.body) throw new Error("cloudflare stream unavailable");
      for (;;) {
        const reader = res.body.getReader();
        for (;;) {
          const { done, value } = await reader.read();
          if (done) break;
          bytes += value.byteLength;
        }
        if (
          bytes >= DOWNLOAD_MAX_BYTES ||
          performance.now() >= windowStart + DOWNLOAD_DURATION_MS ||
          cb.signal.aborted
        ) {
          break;
        }
        res = await fetch(
          `https://speed.cloudflare.com/__down?bytes=${DOWNLOAD_STREAM_BYTES}&ch=${index}&r=${Math.random()}`,
          { cache: "no-store", signal: controller.signal, mode: "cors" }
        );
        if (!res.ok || !res.body) break;
      }
    } catch {
      /* aborted or cloudflare unreachable — expected once the window ends */
    }
  };

  const windowStart = performance.now();
  let lastT = windowStart;
  let lastCounted = 0;
  void Promise.allSettled(
    Array.from({ length: DOWNLOAD_PARALLEL }, (_, i) => chain(i))
  );

  const tickInterval = DOWNLOAD_DURATION_MS / DOWNLOAD_TICKS;
  const until = windowStart + DOWNLOAD_DURATION_MS;

  while (performance.now() < until && !cb.signal.aborted) {
    await sleep(tickInterval);
    const now = performance.now();
    const dt = now - lastT;
    if (dt > 20) {
      // Live display keeps the per-tick instantaneous rate for needle
      // liveliness; the FINAL average below is cumulative and spike-proof.
      const delta = bytes - lastCounted;
      const mbps = (delta * 8) / dt / 1000;
      if (delta > 0) cb.onTick("download", mbps);
      lastCounted = bytes;
    }
    lastT = now;
  }

  // Snapshot BEFORE aborting: bytes still landing after the window is
  // drain, and must not stretch (or flatter) the measurement.
  const bytesAtWindowEnd = bytes;

  // Final number = cumulative bytes over the window duration — the same
  // definition Ookla/Fast use, immune to bursty tick inclusion.
  return lastT > windowStart ? (bytesAtWindowEnd * 8) / (lastT - windowStart) / 1000 : 0;
}

async function measureDownload(cb: SpeedTestCallbacks): Promise<number> {
  const controller = new AbortController();
  const onOuterAbort = () => controller.abort();
  cb.signal.addEventListener("abort", onOuterAbort, { once: true });

  try {
    const first = await attemptDownload(cb, controller);
    if (first > 0 || cb.signal.aborted) return first;

    // Nothing moved. One polite retry (option B): transient blips close
    // the door and reopen within seconds. Beyond that we do NOT invent or
    // fall back to a loopback figure — no result is shown (option C).
    cb.onStatus("Download didn't get through — retrying once...");
    await sleep(1200);
    if (cb.signal.aborted) return 0;
    const second = await attemptDownload(cb, controller);
    if (second > 0) return second;
    return 0;
  } finally {
    cb.signal.removeEventListener("abort", onOuterAbort);
    controller.abort();
  }
}

/* -------------------------- Stage C: upload ------------------------ */

/** One full upload window against the edge. The rate is bytes CONFIRMED by
 *  the edge ÷ the actual time those confirmations took (including drain) —
 *  so a slow-but-working line yields its real figure, and 0 means the edge
 *  confirmed nothing at all (unreachable / aborted). */
type UploadOutcome = { mbps: number; failure?: string };

async function attemptUpload(
  cb: SpeedTestCallbacks,
  workerCtl: AbortController,
  payloadBytes: number,
  parallel: number,
  timeoutMs: number
): Promise<UploadOutcome> {
  const payload = makePayload(payloadBytes);
  const acked = { bytes: 0, lastAckAt: 0 };
  const windowStart = performance.now();
  let failure: string | undefined;
  const tickInterval = UPLOAD_DURATION_MS / UPLOAD_TICKS;
  const until = windowStart + UPLOAD_DURATION_MS;

  const worker = async () => {
    try {
      while (
        acked.bytes < UPLOAD_MAX_BYTES &&
        performance.now() < until &&
        !workerCtl.signal.aborted
      ) {
        const res = await timedFetch(
          CF_UPLOAD_URL,
          {
            method: "POST",
            body: payload as unknown as BodyInit,
            cache: "no-store",
            headers: { "Content-Type": "application/octet-stream" },
          },
          workerCtl.signal,
          timeoutMs
        );
        if (!res.ok) {
          if (!failure) failure = `the edge replied HTTP ${res.status}`;
          return;
        }
        await res.blob(); // confirm delivery before counting the bytes
        acked.bytes += payload.byteLength;
        acked.lastAckAt = performance.now();
      }
    } catch {
      if (!failure && !workerCtl.signal.aborted) {
        failure = "POST timed out or failed before delivery";
      }
    }
  };

  const tickThread = (async () => {
    while (performance.now() < until && !workerCtl.signal.aborted) {
      await sleep(tickInterval);
      const now = performance.now();
      if (now - windowStart > 20) {
        // Cumulative average during the window — progressive, never a
        // spike artifact. Shows what has been confirmed so far ÷ elapsed.
        const cumMbps = (acked.bytes * 8) / (now - windowStart) / 1000;
        cb.onTick("upload", cumMbps);
      }
    }
    if (acked.bytes === 0 && !workerCtl.signal.aborted) {
      cb.onStatus("Confirming in-flight uploads...");
    }
  })();

  await Promise.allSettled(
    Array.from({ length: parallel }, () => worker())
  );
  void tickThread; // ends itself when the window closes

  // Final rate: bytes confirmed ÷ how long the confirmations actually
  // took. Boundaries follow the work, so slow pipes tell their slow truth
  // rather than reporting a fake "unreachable".
  const mbps =
    acked.lastAckAt > windowStart
      ? (acked.bytes * 8) / (acked.lastAckAt - windowStart) / 1000
      : 0;

  return { mbps, failure: mbps > 0 ? undefined : failure };
}

async function measureUpload(cb: SpeedTestCallbacks): Promise<number> {
  // Primary: upload to the Cloudflare edge over the real ISP path.
  // Several concurrent 1 MB POSTs (Ookla-style aggregate capacity); the
  // confirm-time-based accounting makes the aggregate honest.
  const workerCtl = new AbortController();
  const onOuterAbort = () => workerCtl.abort();
  cb.signal.addEventListener("abort", onOuterAbort, { once: true });

  try {
    const first = await attemptUpload(
      cb,
      workerCtl,
      UPLOAD_PAYLOAD_BYTES,
      UPLOAD_PARALLEL,
      UPLOAD_TIMEOUT_MS
    );
    if (first.mbps > 0 || cb.signal.aborted) return first.mbps;

    // Nothing was delivered. One polite retry (option B) with a LEANER
    // shape: one sequential half-MB POST acks where parallel MB posts
    // starve on a struggling radio. If the edge is really down we show NO
    // number (option C) — no loopback substitute exists.
    cb.onStatus(
      first.failure
        ? `Upload didn't get through (${first.failure}) — retrying once with a leaner probe...`
        : "Upload didn't get through — retrying once with a leaner probe..."
    );
    await sleep(1200);
    if (cb.signal.aborted) return 0;
    const second = await attemptUpload(
      cb,
      workerCtl,
      RETRY_PAYLOAD_BYTES,
      RETRY_UPLOAD_PARALLEL,
      RETRY_UPLOAD_TIMEOUT_MS
    );
    if (second.mbps > 0) return second.mbps;
    cb.onStatus(
      second.failure
        ? `Upload still couldn't reach the measurement point after the retry (${second.failure}) — no figure shown.`
        : "Upload still couldn't reach the measurement point after the retry — no figure shown."
    );
    return 0;
  } finally {
    cb.signal.removeEventListener("abort", onOuterAbort);
    workerCtl.abort();
  }
}

/* ------------------------ the full pipeline ------------------------ */

export async function runSpeedTest(cb: SpeedTestCallbacks): Promise<void> {
  cb.onSubtitle(connectionSubtitle());

  if (typeof navigator !== "undefined" && !navigator.onLine) {
    cb.onStatus("Offline — dead spot detected.");
    appendDeadspotLog({ speedMbps: 0, latencyMs: 0, status: "offline" });
    cb.onStage("done");
    return;
  }

  try {
    /* -------- Stage A — latency, jitter, packet loss -------- */
    cb.onStage("latency");
    cb.onStatus("Checking network latency...");
    const latency = await measureLatency(cb);
    if (cb.signal.aborted) return;

    /* -------- Stage B — real download throughput -------- */
    cb.onStage("download");
    cb.onStatus("Checking download speed.");
    const downloadMbps = await measureDownload(cb);
    if (cb.signal.aborted) return;

    if (downloadMbps <= 0) {
      // Option C: nothing was shown as a number — say what happened.
      appendDeadspotLog({
        speedMbps: 0,
        latencyMs: Number(latency.latencyMs.toFixed(1)),
        status: "unreachable",
      });
      cb.onStatus(
        "Measurement point unreachable — check your connection and try again."
      );
      return;
    }
    cb.onDownloadFinal(downloadMbps);

    // SIWES dead-spot logger
    if (downloadMbps < POOR_SPEED_THRESHOLD) {
      appendDeadspotLog({
        speedMbps: Number(downloadMbps.toFixed(2)),
        latencyMs: Number(latency.latencyMs.toFixed(1)),
        status: "slow",
      });
    }

    /* -------- Stage C — real upload throughput -------- */
    cb.onStage("upload");
    cb.onStatus("Checking upload speed.");
    const uploadMbps = await measureUpload(cb);
    if (cb.signal.aborted) return;

    if (uploadMbps <= 0) {
      // The download above was a real result; the upload simply failed to
      // reach the edge this run. Prompt, don't fabricate.
      cb.onStatus(
        "Upload didn't reach the measurement point — download shown; try again for the upload figure."
      );
      return;
    }
    cb.onUploadFinal(uploadMbps);

    cb.onStatus("Speed test complete.");
  } catch {
    cb.onStatus("Speed test failed — try again.");
  } finally {
    cb.onStage("done");
  }
}
