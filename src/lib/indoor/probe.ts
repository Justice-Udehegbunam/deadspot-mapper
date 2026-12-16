/* ------------------------------------------------------------------ */
/*  Indoor mapper — network measurement pipeline                       */
/*                                                                     */
/*  Real samples use the SAME Cloudflare edge as Step 1's speed test:  */
/*    __down?bytes=0      → round-trip latency                         */
/*    __down?bytes=1e6    → short-burst download throughput            */
/*  The local /api/probe route is deliberately NOT used here: on a     */
/*  laptop it measures OS loopback, and on a phone it measures the     */
/*  Wi-Fi hop to that laptop — neither is the internet/cellular path   */
/*  an indoor dead-spot map is meant to characterise.                  */
/*  Packet loss and Wi-Fi RSSI are NOT measurable from a browser here  */
/*  (RSSI stays null, documented as a limitation). Simulated samples   */
/*  are generated separately and always labelled as simulated.        */
/* ------------------------------------------------------------------ */

import { CF_LATENCY_URL } from "@/lib/speedTest";
import type { SimBias } from "./simulator";

export interface LiveProbe {
  throughputMbps: number | null;
  latencyMs: number | null;
}

/** 1 MB is a CAP, not a requirement: a fast line finishes it well inside
 *  the budget, a dead zone (<0.65 Mbps) stops at 3 s with ~2 MBit worth of
 *  bytes already received — enough for an honest low reading. */
const CF_DOWNLOAD_BYTES = 1_000_000;
const LATENCY_TIMEOUT_MS = 4_000;
const DOWNLOAD_BUDGET_MS = 3_000;

/** Link a caller's abort signal (session reset / source switch) into each
 *  request controller; the short per-request budgets still apply. */
function linkAbort(external: AbortSignal | undefined, internal: AbortController): void {
  if (!external) return;
  if (external.aborted) internal.abort();
  else external.addEventListener("abort", () => internal.abort(), { once: true });
}

/** One real measurement across the actual internet path. `external` lets
 *  the scan hook cancel a probe that is still in flight on reset. */
export async function takeRealMeasurement(external?: AbortSignal): Promise<LiveProbe> {
  // --- latency (independent of the download budget) ---
  let latencyMs: number | null = null;
  {
    const ac = new AbortController();
    linkAbort(external, ac);
    const timer = setTimeout(() => ac.abort(), LATENCY_TIMEOUT_MS);
    try {
      const t0 = performance.now();
      const res = await fetch(CF_LATENCY_URL(Date.now()), { cache: "no-store", signal: ac.signal });
      await res.arrayBuffer();
      if (res.ok) latencyMs = performance.now() - t0;
    } catch {
      latencyMs = null;
    } finally {
      clearTimeout(timer);
    }
  }

  // --- throughput: stream chunks within a 3 s window (Step-1 style) ---
  let throughputMbps: number | null = null;
  let bytes = 0;
  let reader: ReadableStreamDefaultReader<Uint8Array> | null = null;
  const deadline = performance.now() + DOWNLOAD_BUDGET_MS;
  const ac = new AbortController();
  linkAbort(external, ac);
  const timer = setTimeout(() => ac.abort(), DOWNLOAD_BUDGET_MS);
  const t1 = performance.now();

  try {
    const res = await fetch(
      `https://speed.cloudflare.com/__down?bytes=${CF_DOWNLOAD_BYTES}&cb=${Date.now().toString(36)}`,
      { cache: "no-store", signal: ac.signal, mode: "cors" }
    );
    if (!res.ok || !res.body) throw new Error("edge stream unavailable");
    reader = res.body.getReader();
    for (;;) {
      const { done, value } = await reader.read();
      if (done) break; // full 1 MB arrived before the deadline
      bytes += value.byteLength;
      if (performance.now() >= deadline) break; // stop cleanly in a dead zone
    }
  } catch {
    /* AbortController deadline / network error — partial bytes are still
       reported below, exactly what a weak spot needs to show a low value. */
  } finally {
    if (reader) void reader.cancel().catch(() => {});
    clearTimeout(timer);
    const secs = (performance.now() - t1) / 1000;
    if (bytes > 0 && secs > 0.001) throughputMbps = (bytes * 8) / secs / 1e6;
  }

  return { throughputMbps, latencyMs };
}

export interface SimSample {
  throughputMbps: number;
  latencyMs: number;
  packetLossPct: number | null;
}

/**
 * Simulated sample generator (desktop testing). `bias` steers the
 * profile: strong ≈ 2× base, weak ≈ 0.2× base with real-looking loss.
 */
export function simulateMeasurement(bias: SimBias): SimSample {
  const noise = (v: number) => v * (0.65 + Math.random() * 0.7); // ±35%

  let thr: number;
  if (bias === "strong") thr = noise(30);
  else if (bias === "weak") thr = noise(3.4);
  else thr = noise(18);
  thr = Math.max(0.4, Math.min(120, thr));

  const latency = Math.max(
    9,
    Math.min(320, 16 + 420 / (thr + 2) + Math.random() * 9)
  );
  const loss =
    thr < 5 ? Math.round(Math.random() * 250) / 100 : thr < 15 ? Math.round(Math.random() * 40) / 100 : 0;

  return { throughputMbps: Math.round(thr * 10) / 10, latencyMs: Math.round(latency), packetLossPct: loss };
}
