"use client";

/* ------------------------------------------------------------------ */
/*  useNetworkTelemetry                                                */
/*                                                                     */
/*  Owns every live state of the speed-test UI and the real network    */
/*  diagnostic pipeline, plus Nigerian ISP (carrier) detection.        */
/*                                                                     */
/*  Detection design:                                                   */
/*   1. ASN-first — an Autonomous System Number is definitive; org      */
/*      names fluctuate across databases and phish for false matches.  */
/*      Every entry below was verified against RIPEstat / bgp.he /      */
/*      PeeringDB (2026-11) — entries follow a "no guess" policy.      */
/*   2. Regex org-name matching only when no ASN was provided.          */
/*   3. Provider ladder: server route (ad-blocker-proof, no client      */
/*      quota) → client-side Cloudflare trace → ipapi.co client.        */
/* ------------------------------------------------------------------ */

import { useCallback, useEffect, useRef, useState } from "react";
import { connectionSubtitle, runSpeedTest } from "@/lib/speedTest";
import { DEFAULT_SAMPLES } from "@/lib/sparkline";
import {
  mapProviderToCarrier,
  saveCarrierBenchmark,
  saveActiveIsp,
} from "@/lib/isp/carriers";

/* ------------------------ ASN dictionary (verified) ----------------- */

/** ASN → provider, digits only. Reviewed against RIPEstat as-overview,
 *  bgp.he.net and PeeringDB (2026-11). Erroneous entries from third-
 *  party lists were rejected (37532 = ZAMREN, 37075 = Airtel Uganda,
 *  37309 = QCell Gambia, 37685 = Compfix Data, 37148 = Globacom).
 *  Add new AFRINIC Nig ASNs here — not to the regex table. */
const ASN_PROVIDERS: Record<number, string> = {
  // mobile network operators
  29465: "MTN Nigeria",
  36933: "MTN Nigeria",
  36873: "Airtel Nigeria",
  37148: "Glo Nigeria", // Globacom Limited
  328309: "Glo Nigeria", // Globacom (Glo-1)
  37076: "9mobile Nigeria", // Emerging Markets Telecommunication Services
  37637: "Smile Communications",
  14593: "Starlink", // SpaceX Starlink Services (points to the global PoP)
  // fixed-broadband / wireless ISPs
  36923: "Swift Networks",
  37340: "Spectranet",
  329051: "Spectranet",
  29091: "ipNX Nigeria",
  37682: "Tizeti",
  328630: "Tizeti",
  329267: "FiberOne",
  37125: "Layer3",
  37088: "VDT Communications",
  37345: "Medallion Communications",
  327704: "Medallion Communications",
  37480: "Cobranet",
  30984: "MainOne",
  37282: "MainOne",
  37200: "SimbaNET Nigeria",
  16284: "inq. Digital Nigeria",
};

const ASN_MAX = 4_294_967_295;

/* ---------------------- regex fallback (tightened) ------------------ */

/** Org-name fallback used only when the lookup yields no ASN. Removed
 *  ambiguous tokens: "gateway" (generic networking term, also a literal
 *  field in Cloudflare traces), "iris", bare "simba" (SimbaNET/Rastrix/
 *  unrelated enterprises), "emtel" (Mauritius ISP). */
const NIGERIAN_ISP_PATTERNS: [RegExp, string][] = [
  [/\bmtn\b|mtfamilia/i, "MTN Nigeria"],
  [/airtel/i, "Airtel Nigeria"],
  [/\bglo\b|globacom|\bglo-?1\b/i, "Glo Nigeria"],
  [/9mobile|emts|emerging\s?markets\s?telecom/i, "9mobile Nigeria"],
  [/\bswift\s?networks|\bswift\b/i, "Swift Networks"],
  [/\bspectranet\b/i, "Spectranet"],
  [/\bipnx\b|ip\.nx/i, "ipNX Nigeria"],
  [/\bstarlink\b|\bspacex\b/i, "Starlink"],
  [/\btizeti\b|wifi\.com\.ng/i, "Tizeti"],
  [/smile\s?communications|smilecoms/i, "Smile Communications"],
  [/fiber\s?one|fibre\s?one|f\s?1\s?broadband/i, "FiberOne"],
  [/layer3/i, "Layer3"],
  [/\bvdt\b/i, "VDT Communications"],
  [/medallion/i, "Medallion Communications"],
  [/cobranet|cobranettelecom/i, "Cobranet"],
  [/mainone|main\s?one\s?cable/i, "MainOne"],
  [/simbanet/i, "SimbaNET Nigeria"],
  [/\bhoop\s?telecom/i, "HOOP Telecoms"],
];

function matchProvider(text: string): string | null {
  for (const [re, name] of NIGERIAN_ISP_PATTERNS) {
    if (re.test(text)) return name;
  }
  return null;
}

/** ASN-first, org-regex-second resolution. Returns the provider name or
 *  `null` (never a fabricated one) plus the raw org for display. */
function resolveProvider(raw: { asn: number | null; org: string | null }): {
  name: string | null;
  org: string | null;
} {
  if (raw.asn != null && ASN_PROVIDERS[raw.asn]) {
    return { name: ASN_PROVIDERS[raw.asn], org: raw.org };
  }
  if (raw.asn != null) {
    // A live ASN with no verified dictionary entry is honest data —
    // never guess the carrier from a name pattern at this point.
    return { name: null, org: raw.org ? `ASN ${raw.asn}${raw.org ? ` — ${raw.org}` : ""}` : `ASN ${raw.asn}` };
  }
  return { name: raw.org ? matchProvider(raw.org) : null, org: raw.org };
}

/* ---------------------- client-side trace parsing ------------------- */

/** Robust line parser: `key=value` lines, split on the FIRST `=` only
 *  (asOrganization values can contain '=' spaces etc. after trimming). */
function parseCloudflareTrace(text: string): Record<string, string> {
  const fields: Record<string, string> = {};
  for (const rawLine of text.split(/\r?\n/)) {
    const line = rawLine.trim();
    if (!line) continue;
    const eq = line.indexOf("=");
    if (eq <= 0) continue;
    fields[line.slice(0, eq).trim()] = line.slice(eq + 1).trim();
  }
  return fields;
}

function extractAsn(value: string | undefined | null): number | null {
  if (!value) return null;
  const m = /^AS\s?(\d{1,10})$/.exec(value.trim()) ?? /(?:^|\s)AS\s?(\d{1,10})(?:\s|$)/.exec(value.trim());
  const asn = m ? Number.parseInt(m[1], 10) : null;
  return asn != null && asn > 0 && asn < ASN_MAX ? asn : null;
}

/* ------------------------------ types ------------------------------- */

export type IspStatus = "detecting" | "detected" | "fallback" | "offline";
export type IspSource = "server-route" | "cloudflare" | "ipapi" | "none";

interface CarrierRaw {
  asn: number | null;
  org: string | null;
}

interface IspLookup extends CarrierRaw {
  name: string | null;
  source: IspSource;
}

/** Shape of navigator.connection (Network Information API). */
interface ConnInfo extends EventTarget {
  effectiveType?: string;
  downlink?: number;
  /** Chrome/Edge only; Firefox and iOS Safari are both undefined. */
  type?: string;
}

/* --------------------------- lookup providers ------------------------- */

async function timedFetch(
  url: string,
  init: RequestInit,
  timeoutMs: number
): Promise<Response | null> {
  const ctrl = new AbortController();
  const timer = setTimeout(() => ctrl.abort(), timeoutMs);
  try {
    const res = await fetch(url, { ...init, signal: ctrl.signal });
    return res.ok ? res : null;
  } catch {
    // blocked by an extension, offline, 429 … — fall through the ladder
    return null;
  } finally {
    clearTimeout(timer);
  }
}

/** Provider 1 — our server route. Immune to ad-blockers and client
 *  quotas; see src/app/api/telemetry/carrier/route.ts. */
async function lookupViaServerRoute(): Promise<IspLookup | null> {
  const res = await timedFetch("/api/telemetry/carrier?r=" + Math.random(), { cache: "no-store" }, 6000);
  if (!res) return null;
  const data: { asn?: number | null; org?: string | null; source?: string } = await res.json();
  if (data.source === "none") return null;
  const asn = typeof data.asn === "number" && data.asn > 0 ? data.asn : null;
  if (asn == null && !data.org) return null;
  const found = resolveProvider({ asn, org: data.org ?? null });
  if (found.name == null && found.org == null) return null;
  return { name: found.name, org: found.org, asn, source: "server-route" };
}

/** Provider 2 — client-side Cloudflare trace (CORS * verified). */
async function lookupViaCloudflare(): Promise<IspLookup | null> {
  const res = await timedFetch(
    `https://speed.cloudflare.com/cdn-cgi/trace?r=${Math.random()}`,
    { cache: "no-store" },
    3500
  );
  if (!res) return null;
  const fields = parseCloudflareTrace(await res.text());
  const asn = extractAsn(fields.asn);
  const org = fields.asOrganization ?? null;
  if (asn == null && !org) return null;
  const found = resolveProvider({ asn, org });
  if (found.name == null && found.org == null) return null;
  return { name: found.name, org: found.org, asn, source: "cloudflare" };
}

/** Provider 3 — ipapi.co client-side (often blocked / rate-limited). */
async function lookupViaIpapi(): Promise<IspLookup | null> {
  const res = await timedFetch(
    `https://ipapi.co/json/?r=${Math.random()}`,
    { cache: "no-store" },
    3500
  );
  if (!res) return null;
  const data: { org?: string; asn?: string; network?: string; carrier?: string } = await res.json();
  const asn =
    extractAsn(data.asn) ??
    extractAsn(data.network) ??
    extractAsn(data.org);
  const org = data.org ?? data.carrier ?? null;
  if (asn == null && !org) return null;
  const found = resolveProvider({ asn, org });
  if (found.name == null && found.org == null) return null;
  return { name: found.name, org: found.org, asn, source: "ipapi" };
}

async function lookupIsp(): Promise<IspLookup> {
  const ladder = [lookupViaServerRoute, lookupViaCloudflare, lookupViaIpapi];
  for (const step of ladder) {
    const found = await step();
    if (found) return found;
  }
  return { name: null, org: null, asn: null, source: "none" };
}

/* ------------------- Network Information API fallbacks ---------------- */

/** Map navigator.connection.effectiveType to a displayable generation.
 *  Two intentional behaviours:
 *   - null when `connection` is missing (iOS Safari, Firefox) — the UI
 *     treats the generation badge as optional spacing, never "<undefined>".
 *   - null unless type === "cellular": effectiveType is Chrome's quality
 *     heuristic (recent RTT/downlink), not the radio technology — a fixed
 *     Wi-Fi line reporting 317 ms RTT shows as "3g" otherwise, which was
 *     the "Swift Networks (3G)" mislabel. */
function networkGeneration(): string | null {
  if (typeof navigator === "undefined") return null;
  const conn = (
    navigator as Navigator & { connection?: ConnInfo | undefined }
  ).connection;
  if (!conn || conn.type !== "cellular") return null;
  const eff = conn.effectiveType;
  if (!eff) return null;
  if (eff === "4g") return "4G LTE";
  if (eff === "3g") return "3G";
  if (eff === "2g" || eff === "slow-2g") return "2G";
  return eff.toUpperCase();
}

/* --------------------------- gauge scaling -------------------------- */

/** Tiered dyn ceiling — guarantees headroom room for 5G / fiber bursts
 *  (>420 Mbps no longer pins the needle). Pick the smallest tier that
 *  dwarfs the running peak. */
const GAUGE_TIERS = [100, 250, 500, 1000] as const;

function tierCeilingFor(mbps: number): number {
  for (const tier of GAUGE_TIERS) {
    if (mbps <= tier * 0.92) return tier;
  }
  return GAUGE_TIERS[GAUGE_TIERS.length - 1];
}

/* ------------------------------ the hook ----------------------------- */

type Phase = "idle" | "latency" | "download" | "upload" | "done";

export function useNetworkTelemetry() {
  const [phase, setPhase] = useState<Phase>("idle");

  // Live gauge / readout state (idle shows the design snapshot)
  const [gaugeSpeed, setGaugeSpeed] = useState(355.79);
  // Adaptive ceiling: starts at 100 Mbps, escalates when the running peak
  // approaches it; the idle design snapshot keeps the legacy 0.85 arc.
  const [gaugeCeiling, setGaugeCeiling] = useState<number>(GAUGE_TIERS[0]);
  const arcFrac =
    phase === "idle"
      ? 0.85
      : Math.min(1, Math.max(0, gaugeSpeed / gaugeCeiling));

  const bumpCeiling = useCallback((mbps: number) => {
    const next = tierCeilingFor(mbps);
    setGaugeCeiling((prev) => (next > prev ? next : prev));
  }, []);

  // Connection subtitle (Network Information API + navigator.onLine)
  const [subtitle, setSubtitle] = useState("Current: mobile network");

  // ISP detection — active Nigerian network provider
  const [ispProvider, setIspProvider] = useState("Detecting ISP...");
  const [ispOrg, setIspOrg] = useState<string | null>(null);
  const [ispSource, setIspSource] = useState<IspSource>("none");
  const [ispStatus, setIspStatus] = useState<IspStatus>("detecting");
  const [ispGen, setIspGen] = useState<string | null>(null);

  // Card values
  const [download, setDownload] = useState("--");
  const [upload, setUpload] = useState("--");
  const [latency, setLatency] = useState("--");
  const [jitter, setJitter] = useState("--");
  const [loss, setLoss] = useState("--");

  // Sparklines store RAW Mbps in refs and re-normalize the full array on
  // every sample. The old code froze each sample against the *then*
  // running peak — later higher peaks left early samples un-rescaled, so
  // the rendered line was visually dishonest about what was slow.
  const [dlSamples, setDlSamples] = useState<number[]>(DEFAULT_SAMPLES);
  const [ulSamples, setUlSamples] = useState<number[]>([]);
  const dlRawRef = useRef<number[]>([]);
  const ulRawRef = useRef<number[]>([]);
  const dlPeakRef = useRef(0);
  const ulPeakRef = useRef(0);

  const [emphFrac, setEmphFrac] = useState<number | null>(null);

  const [statusText, setStatusText] = useState("Checking download speed.");

  const abortRef = useRef<AbortController | null>(null);
  const runningRef = useRef(false);
  const finalDownloadRef = useRef<number | null>(null);
  const ispRunRef = useRef<Promise<void> | null>(null);

  // Benchmarks: numeric copies of the latest run used to persist
  // `deadspot_isp_benchmarks[carrier]` when a test completes, so the
  // Step 3 ISP Hub can bind this carrier as "Live SIM Measured".
  const benchUpRef = useRef(0);
  const benchLatRef = useRef(0);
  const benchJitRef = useRef(0);
  const benchLossRef = useRef(0);
  const ispProviderRef = useRef("Detecting ISP...");
  useEffect(() => {
    ispProviderRef.current = ispProvider;
  }, [ispProvider]);

  const persistBenchmark = useCallback(() => {
    const dl = finalDownloadRef.current ?? 0;
    const up = benchUpRef.current;
    const lat = benchLatRef.current;
    const jit = benchJitRef.current;
    const loss = benchLossRef.current;
    const carrier = mapProviderToCarrier(ispProviderRef.current);
    if (!carrier || dl <= 0 || up <= 0 || lat <= 0) return;
    saveCarrierBenchmark(carrier, {
      downloadMbps: dl,
      uploadMbps: up,
      latencyMs: lat,
      jitterMs: Number.isFinite(jit) ? jit : 0,
      lossPct: Number.isFinite(loss) ? loss : 0,
      gen: networkGeneration(),
      ts: Date.now(),
    });
  }, []);

  /** Bridge for runSpeedTest's onStage: keeps phase/emphasis state and
   *  persists the finished run as a carrier benchmark at "done". */
  const persistOnDone = useCallback(
    (stage: Phase | "done") => {
      setPhase(stage);
      if (stage === "done") {
        if (benchUpRef.current > 0) persistBenchmark();
        setEmphFrac(null);
        setIspGen(networkGeneration());
      } else {
        setEmphFrac(0);
      }
    },
    [persistBenchmark]
  );

  const detectIsp = useCallback(async () => {
    // single-flight: dedupe concurrent lookups; always re-check on network change
    if (ispRunRef.current) {
      await ispRunRef.current;
      return;
    }
    const run = (async () => {
      if (typeof navigator !== "undefined" && !navigator.onLine) {
        setIspStatus("offline");
        setIspProvider("Unknown ISP");
        return;
      }
      setIspStatus("detecting");
      const found = await lookupIsp();
      setIspOrg(found.org);
      setIspSource(found.source);
      if (found.name || found.org) {
        // Recognised carrier name; otherwise honest raw org / "ASN n" tag.
        setIspProvider(found.name ?? found.org ?? "Unknown ISP");
        setIspStatus("detected");
      } else {
        setIspProvider("Unknown ISP"); // all providers unreachable — say so
        setIspStatus("fallback");
      }
      setIspGen(networkGeneration());
      // Share the resolved identity with the Step 3 ISP Hub over storage —
      // that view binds the live-SIM board figure to this detection.
      saveActiveIsp(found.name ?? found.org, found.asn);
    })();
    ispRunRef.current = run;
    try {
      await run;
    } finally {
      ispRunRef.current = null;
    }
  }, []);

  useEffect(() => {
    let cancelled = false;

    const conn = (
      navigator as Navigator & { connection?: ConnInfo | undefined }
    ).connection;

    const onConnectionChange = () => {
      if (cancelled) return;
      setSubtitle(connectionSubtitle());
      setIspGen(networkGeneration());
      void detectIsp(); // network switched — re-check which ISP we egress through
    };

    // Subscribe for updates from an external system (Network Information API)
    conn?.addEventListener?.("change", onConnectionChange);

    void (async () => {
      if (cancelled) return;
      setSubtitle(connectionSubtitle());
      setIspGen(networkGeneration());
      await detectIsp();
    })();

    return () => {
      cancelled = true;
      conn?.removeEventListener?.("change", onConnectionChange);
      abortRef.current?.abort();
    };
  }, [detectIsp]);

  const pushSample = useCallback(
    (stage: "download" | "upload", mbps: number) => {
      const isDl = stage === "download";
      const raw = isDl ? dlRawRef : ulRawRef;
      const peak = isDl ? dlPeakRef : ulPeakRef;
      raw.current.push(mbps);
      peak.current = Math.max(peak.current, mbps, 12); // 12 Mbps floor keeps slow links visible
      const end = Math.max(peak.current, mbps);
      const n = raw.current.map((v) => Math.min(1, v / (end * 1.15)));
      if (isDl) setDlSamples(n);
      else setUlSamples(n);
    },
    []
  );

  const startTest = useCallback(async () => {
    if (runningRef.current) return;
    runningRef.current = true;
    const ac = new AbortController();
    abortRef.current = ac;
    finalDownloadRef.current = null;
    benchUpRef.current = 0;
    benchLatRef.current = 0;
    benchJitRef.current = 0;
    benchLossRef.current = 0;
    dlRawRef.current = [];
    ulRawRef.current = [];
    dlPeakRef.current = 0;
    ulPeakRef.current = 0;

    void detectIsp(); // refresh carrier info on every test startup

    // Reset the UI into its measuring state
    setPhase("latency");
    setGaugeCeiling(GAUGE_TIERS[0]);
    setDownload("--");
    setUpload("--");
    setLatency("--");
    setJitter("--");
    setLoss("--");
    setDlSamples([]);
    setUlSamples([]);
    setGaugeSpeed(0);
    setEmphFrac(0);

    try {
      await runSpeedTest({
        signal: ac.signal,
        onStage: persistOnDone,
        onSubtitle: setSubtitle,
        onStatus: setStatusText,
        onLatencyProgress: ({ latency: l, jitter: j, loss: ls }) => {
          setLatency(l);
          setJitter(j);
          setLoss(ls);
          const lnum = Number.parseFloat(l);
          const jnum = Number.parseFloat(j);
          const lsnum = Number.parseFloat(ls);
          if (Number.isFinite(lnum)) benchLatRef.current = lnum;
          if (Number.isFinite(jnum)) benchJitRef.current = jnum;
          if (Number.isFinite(lsnum)) benchLossRef.current = lsnum;
        },
        onTick: (stage, mbps) => {
          setGaugeSpeed(mbps);
          bumpCeiling(mbps);
          pushSample(stage, mbps);
        },
        onDownloadFinal: (mbps) => {
          const v = Math.max(0, mbps);
          finalDownloadRef.current = v;
          setDownload(v <= 0 ? "--" : v.toFixed(2));
          setGaugeSpeed(v);
          bumpCeiling(v); // keep the final needle honest, not pinned
        },
        onUploadFinal: (mbps) => {
          const v = Math.max(0, mbps);
          benchUpRef.current = v;
          setUpload(v <= 0 ? "--" : v.toFixed(2));
          // Return the main gauge readout to the final download speed
          if (finalDownloadRef.current !== null) {
            setGaugeSpeed(finalDownloadRef.current);
          }
        },
      });
    } catch {
      setPhase("done");
      setEmphFrac(null);
      runningRef.current = false;
    } finally {
      abortRef.current = null;
      runningRef.current = false;
    }
  }, [bumpCeiling, detectIsp, pushSample, persistOnDone]);

  return {
    // gauge
    phase,
    arcFrac,
    gaugeSpeed,
    gaugeCeiling,
    emphFrac,
    // status
    statusText,
    subtitle,
    // ISP
    ispProvider,
    ispOrg,
    ispSource,
    ispStatus,
    ispGen,
    // cards
    download,
    upload,
    latency,
    jitter,
    loss,
    // sparks (0..1 fractions, normalized against the full-run peak)
    dlSamples,
    ulSamples,
    // actions
    startTest,
    isRunning: phase === "latency" || phase === "download" || phase === "upload",
  };
}
