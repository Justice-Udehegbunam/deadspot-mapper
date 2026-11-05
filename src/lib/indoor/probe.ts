/* ------------------------------------------------------------------ */
/*  Indoor mapper — network measurement pipeline                       */
/*                                                                     */
/*  Real measurements reuse the existing /api/probe contract:          */
/*    GET ?ping=1   → round-trip latency                               */
/*    GET ?bytes=N  → download throughput                              */
/*  Packet loss and Wi-Fi RSSI are NOT measurable from a browser here  */
/*  (RSSI is reserved as null and documented as a limitation).          */
/*  Simulated samples are generated separately and always labelled.    */
/* ------------------------------------------------------------------ */

import type { SimBias } from "./simulator";

export interface LiveProbe {
  throughputMbps: number | null;
  latencyMs: number | null;
}

const PROBE_BYTES = 200_000; // 200 KB — fast enough for walk-cadence probes

/** One real measurement against the existing probe endpoint. */
export async function takeRealMeasurement(): Promise<LiveProbe> {
  // --- latency ---
  let latencyMs: number | null = null;
  try {
    const t0 = performance.now();
    const res = await fetch("/api/probe?ping=1", { cache: "no-store" });
    await res.arrayBuffer();
    if (res.ok) latencyMs = performance.now() - t0;
  } catch {
    latencyMs = null;
  }

  // --- download throughput ---
  let throughputMbps: number | null = null;
  try {
    const t1 = performance.now();
    const res = await fetch(`/api/probe?bytes=${PROBE_BYTES}`, { cache: "no-store" });
    const buf = await res.arrayBuffer();
    if (res.ok && buf.byteLength > 0) {
      const secs = (performance.now() - t1) / 1000;
      if (secs > 0.001) throughputMbps = (buf.byteLength * 8) / secs / 1e6;
    }
  } catch {
    throughputMbps = null;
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
