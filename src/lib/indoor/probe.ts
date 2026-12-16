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

/** 1 MB burst — 200 KB often completes before the radio link stabilises. */
const CF_DOWNLOAD_BYTES = 1_000_000;
const PROBE_TIMEOUT_MS = 12_000;

/** One real measurement across the actual internet path. */
export async function takeRealMeasurement(): Promise<LiveProbe> {
  const ac = new AbortController();
  const timer = setTimeout(() => ac.abort(), PROBE_TIMEOUT_MS);

  // --- latency ---
  let latencyMs: number | null = null;
  try {
    const t0 = performance.now();
    const res = await fetch(CF_LATENCY_URL(Date.now()), { cache: "no-store", signal: ac.signal });
    await res.arrayBuffer();
    if (res.ok) latencyMs = performance.now() - t0;
  } catch {
    latencyMs = null;
  }

  // --- download throughput ---
  let throughputMbps: number | null = null;
  try {
    const t1 = performance.now();
    const res = await fetch(
      `https://speed.cloudflare.com/__down?bytes=${CF_DOWNLOAD_BYTES}&cb=${Date.now().toString(36)}`,
      { cache: "no-store", signal: ac.signal }
    );
    const buf = await res.arrayBuffer();
    if (res.ok && buf.byteLength > 0) {
      const secs = (performance.now() - t1) / 1000;
      if (secs > 0.001) throughputMbps = (buf.byteLength * 8) / secs / 1e6;
    }
  } catch {
    throughputMbps = null;
  } finally {
    clearTimeout(timer);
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
