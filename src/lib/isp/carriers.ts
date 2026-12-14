/* ------------------------------------------------------------------ */
/*  ISP Hub telemetry engine (Step 3)                                  */
/*                                                                     */
/*  A browser routes traffic through ONE active SIM/interface, so      */
/*  cross-carrier comparisons are modelled in three layers:            */
/*                                                                     */
/*   1 — Active SIM direct binding: the measured Step 1 result is      */
/*       bound to its carrier verbatim (localStorage benchmark).       */
/*   2 — Structural attenuation × time-of-day: an environment factor   */
/*       derived from the user's own measurement is applied to the     */
/*       regional 4G baselines of all three carriers, plus an hourly   */
/*       congestion curve (off-peak boost / evening trough).           */
/*   3 — Live micro-probe: the hub pings the same Cloudflare edge       */
/*       endpoint Step 1 uses (real ISP path) every snapshot tick and   */
/*       feeds the measured jitter into the oscillation that            */
/*       differentiates the rolling 5-minute windows.                   */
/*                                                                     */
/*  All math is deterministic per (carrier, window) seed so the board  */
/*  updates believably without fabricating a *source*: only the ACTIVE */
/*  carrier's figure comes from a direct measurement; the rest are     */
/*  explicitly labelled "Structural + Regional Model" in the UI.       */
/* ------------------------------------------------------------------ */

"use client";

/* ---------------------------- carrier set --------------------------- */

export type CarrierKey = "MTN" | "Airtel" | "Glo";

export interface CarrierProfile {
  key: CarrierKey;
  label: string; // podium display name
  short: string; // row display name, e.g. "MTN 4G"
  asn: string;
  /** Regional open-air 4G baselines (down/up Mbps, ping ms). */
  baseDown: number;
  baseUp: number;
  basePing: number;
  /** Official wordmark (public/isps). Files are the Wikimedia-hosted,
   *  PD-textlogo-tagged brand marks; initials serve as alt/fallback. */
  logo: string;
  /** Circle background behind the logo. */
  logoBg: string;
  /** True when the logo itself is a self-contained disc (fill the circle). */
  logoFill: boolean;
  /** Brand ring colours (hex) for the podium avatar. */
  ringA: string; // outer ring
  ringB: string; // inner accent
  initials: string;
  handleActive: string;
  handleCalibrated: string;
  tip: string;
}

export const CARRIER_PROFILES: Record<CarrierKey, CarrierProfile> = {
  MTN: {
    key: "MTN",
    label: "MTN Nigeria",
    short: "MTN 4G",
    asn: "AS29465",
    baseDown: 32.0,
    baseUp: 14.0,
    basePing: 36,
    logo: "/isps/mtn.jpg",
    logoBg: "#fdc02e", // MTN warm yellow — matches the disc behind the photo
    logoFill: true,
    ringA: "#f6c651", // warm gold — MTN yellow
    ringB: "#10b95a",
    initials: "MTN",
    handleActive: "@mtn_active_sector",
    handleCalibrated: "@mtn_calibrated",
    tip: "Lock to LTE Band 3/7 (*#*#4636#*#* → LTE-only) or move within 2 m of a window to prevent 3G fallback.",
  },
  Airtel: {
    key: "Airtel",
    label: "Airtel NG",
    short: "Airtel 4G",
    asn: "AS36873",
    baseDown: 26.5,
    baseUp: 12.5,
    basePing: 32,
    logo: "/isps/airtel.svg",
    logoBg: "#ffffff", // red lockup on white
    logoFill: false,
    ringA: "#ef5d5d", // coral red — Airtel accent
    ringB: "#2dd4bf",
    initials: "AIR",
    handleActive: "@airtel_active_sector",
    handleCalibrated: "@airtel_calibrated",
    tip: "Force LTE-only via *#*#4636#*#* and avoid microwave-kitchen corridors — Airtel congestion cells spike hardest after 7:30 PM.",
  },
  Glo: {
    key: "Glo",
    label: "Glo Mobile",
    short: "Glo 4G",
    asn: "AS328309",
    baseDown: 16.2,
    baseUp: 7.8,
    basePing: 48,
    logo: "/isps/glo.png",
    logoBg: "#0b8457", // the PNG is the disc itself
    logoFill: true,
    ringA: "#0b8457", // deep green — Globacom
    ringB: "#4ade80",
    initials: "GLO",
    handleActive: "@glo_active_sector",
    handleCalibrated: "@glo_calibrated",
    tip: "Prefer Glo’s 4G bearer over its wide 3G blanket — 3G fallback halves throughput; re-scan beside tall window bays.",
  },
};

export const CARRIER_ORDER: CarrierKey[] = ["MTN", "Airtel", "Glo"];

/* ---------------------- device-tailored band tips ------------------- */

/** Band-lock guidance tailored to the handset the user is actually
 *  holding. Derived from the Android user-agent's brand/model tokens —
 *  the honest extent of what a browser can know (never claim a chipset
 *  it did not report). */
export interface DeviceHint {
  /** Human label of the detected device class, e.g. "Tecno KF6j". */
  device: string;
  /** The service-mode instruction relevant to that device class. */
  hint: string;
}

export function deviceHintFromUA(ua: string): DeviceHint {
  const s = ua ?? "";
  // iPhone/iPad: no dialer codes exist at all on iOS.
  if (/iphone|ipad|ipod/i.test(s)) {
    return {
      device: "iPhone / iPad",
      hint: "iOS offers no engineering dialer codes and no band locking — skip the service-mode step and let the positioning advice do the work.",
    };
  }
  // Tecno / Infinix / itel / Gionee / Umidigi are MediaTek almost always —
  // the dominant Android families in Nigeria, so keep them first.
  if (/tecno|infinix|itel|gionee|umidigi/i.test(s)) {
    return {
      device: "Tecno/Infinix-family handset",
      hint: "MediaTek engineering mode: dial *#*#3646633#*#* → BandMode and tick only Band 3 / Band 7 to stop the phone wandering off your carrier's fast bands.",
    };
  }
  // Samsung presents as "SM-####" (or SAMSUNG) in the model token.
  if (/SM-|samsung/i.test(s)) {
    return {
      device: "Samsung Galaxy",
      hint: "Dial *#2263# for band selection (Band 3/7) — on newer models where that code no longer opens, use *#*#4636#*#* and set the network mode to LTE-only.",
    };
  }
  // Xiaomi family (Redmi / POCO / Xiaomi MI) — chip varies by model.
  if (/redmi|poco|xiaomi|\bmi[ -]?[a-z]?\d/i.test(s)) {
    return {
      device: "Xiaomi/Redmi handset",
      hint: "If this model runs MediaTek, dial *#*#3646633#*#* → BandMode (Band 3/7); Snapdragon units have no built-in band lock — use *#*#4636#*#* → LTE-only instead.",
    };
  }
  if (/huawei|honor/i.test(s)) {
    return {
      device: "Huawei/Honor handset",
      hint: "Dial *#*#2846579#*#* → ProjectMenu for limited radio control — most of these chipsets can't lock individual bands, so lean on positioning.",
    };
  }
  // Some Android handset, brand not exposed — give the safe generic path.
  if (/android/i.test(s)) {
    return {
      device: "Android handset",
      hint: "Start with *#*#4636#*#* → set Preferred network type to LTE-only. For band locking, the code depends on your brand: MediaTek-class handsets (Tecno/Infinix/itel) use *#*#3646633#*#* → BandMode, Samsung uses *#2263#.",
    };
  }
  // Desktop/dev-machine viewing — the codes only apply on the phone itself.
  return {
    device: "desktop browser",
    hint: "Band-lock dialer codes only work on Android handsets — open the hub on the SIM's phone. There: *#*#4636#*#* → LTE-only; MediaTek BandMode *#*#3646633#*#*; Samsung *#2263#.",
  };
}

/** Map a detected provider name (e.g. "MTN Nigeria") to a hub carrier. */
export function mapProviderToCarrier(name: string | null): CarrierKey | null {
  if (!name) return null;
  if (/mtn/i.test(name)) return "MTN";
  if (/airtel/i.test(name)) return "Airtel";
  if (/\bglo\b|globacom/i.test(name)) return "Glo";
  return null;
}

/* ----------------------------- storage ------------------------------ */

export interface CarrierBenchmark {
  downloadMbps: number;
  uploadMbps: number;
  latencyMs: number;
  jitterMs: number;
  lossPct: number;
  gen?: string | null;
  ts: number;
}

type BenchmarkMap = Partial<Record<CarrierKey, CarrierBenchmark>>;

const BENCH_KEY = "deadspot_isp_benchmarks";
const ACTIVE_KEY = "deadspot_active_isp";

export function loadBenchmarks(): BenchmarkMap {
  if (typeof window === "undefined") return {};
  try {
    const raw = window.localStorage.getItem(BENCH_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : {};
    if (parsed && typeof parsed === "object") return parsed as BenchmarkMap;
  } catch {
    /* corrupted storage — treat as empty */
  }
  return {};
}

export function saveCarrierBenchmark(key: CarrierKey, bench: CarrierBenchmark): void {
  if (typeof window === "undefined") return;
  try {
    const all = loadBenchmarks();
    all[key] = bench;
    window.localStorage.setItem(BENCH_KEY, JSON.stringify(all));
  } catch {
    /* storage full / private mode */
  }
}

export interface ActiveIspMark {
  name: string | null;
  asn: number | null;
  ts: number;
}

/** How long a Step 1 benchmark may stand in as the verbatim figure for its
 *  carrier. Beyond this the context is too likely changed (different
 *  room/town, cell re-selection, congestion pattern) for it to honestly
 *  outweigh the model — the hub falls back and asks for a re-test. */
export const FRESH_BENCH_MS = 24 * 60 * 60 * 1000;

export function isFreshBenchmark(
  bench: CarrierBenchmark | undefined | null
): bench is CarrierBenchmark {
  return (
    bench != null &&
    typeof bench.ts === "number" &&
    bench.ts > 0 &&
    Date.now() - bench.ts <= FRESH_BENCH_MS
  );
}

export function loadActiveIsp(): ActiveIspMark | null {
  if (typeof window === "undefined") return null;
  try {
    const raw = window.localStorage.getItem(ACTIVE_KEY);
    const parsed: unknown = raw ? JSON.parse(raw) : null;
    if (parsed && typeof parsed === "object") {
      const rec = parsed as ActiveIspMark;
      return { name: rec.name ?? null, asn: rec.asn ?? null, ts: rec.ts ?? 0 };
    }
  } catch {
    /* ignore */
  }
  return null;
}

export function saveActiveIsp(name: string | null, asn: number | null): void {
  if (typeof window === "undefined") return;
  try {
    const mark: ActiveIspMark = { name, asn, ts: Date.now() };
    window.localStorage.setItem(ACTIVE_KEY, JSON.stringify(mark));
  } catch {
    /* ignore */
  }
}

/* --------------------- Part 2 — model parameters --------------------- */

/** Structural attenuation from the user's own Step 1 download vs the
 *  ACTIVE carrier's regional baseline. 1 = an open-air-equivalent site;
 *  0.6 ≈ a typical mildly-attenuating indoor position.
 *
 *  If the measurement's timestamp is provided, the time-of-day speed
 *  multiplier in effect at benchmark time is divided OUT: a 16 Mbps
 *  evening reading on a 32 Mbps baseline is a 0.96 structural factor,
 *  NOT 0.50 — otherwise estimateCarrier would apply the congestion
 *  curve twice (once in the raw ratio, again in the model). */
export function attenuationFactor(
  measuredDownMbps: number | null,
  activeCarrier: CarrierKey | null,
  measuredAtMs?: number
): number {
  if (measuredDownMbps == null || activeCarrier == null) return 0.78;
  const base = CARRIER_PROFILES[activeCarrier].baseDown;
  if (!Number.isFinite(measuredDownMbps) || measuredDownMbps <= 0) return 0.78;
  let factor = measuredDownMbps / base;
  if (measuredAtMs) {
    const benchBand = bandForHour(new Date(measuredAtMs).getHours());
    if (benchBand.speedMul > 0) factor /= benchBand.speedMul;
  }
  return Math.min(1.35, Math.max(0.25, factor));
}

export type DayBand = "night" | "day" | "peak";

export interface BandInfo {
  band: DayBand;
  speedMul: number;
  latMul: number;
  label: string;
}

/** Time-of-day congestion multiplier from the wall clock. */
export function bandForHour(hour: number): BandInfo {
  if (hour <= 6) return { band: "night", speedMul: 1.18, latMul: 0.85, label: "Off-peak night" };
  if (hour < 18) return { band: "day", speedMul: 0.86, latMul: 1.1, label: "Daytime work" };
  return { band: "peak", speedMul: 0.52, latMul: 1.45, label: "Evening peak" };
}

/** Deterministic pseudo-noise in [-1, 1] for a (seed, salt) pair — gives
 *  the rolling windows organic but stable movement. */
export function noise(seed: number, salt: number): number {
  let h = (seed ^ (salt * 0x9e3779b9)) >>> 0;
  h = (Math.imul(h ^ (h >>> 16), 0x21f0aaad) >>> 0) >>> 0;
  h = (Math.imul(h ^ (h >>> 15), 0x735a2d97) >>> 0) >>> 0;
  const r = ((h ^ (h >>> 13)) >>> 0) / 0xffffffff; // 0..1
  return r * 2 - 1;
}

export interface LiveEstimate {
  down: number;
  up: number;
  pingMs: number;
  jitterMs: number;
}

/** Layer 2 + 3 estimate for ANY carrier at a given window tick.
 *  `oscillAmp` is the measured live jitter (a fraction, e.g. 0.1 = ±10%). */
export function estimateCarrier(
  key: CarrierKey,
  attenuation: number,
  band: BandInfo,
  windowIndex: number,
  oscillAmp: number
): LiveEstimate {
  const p = CARRIER_PROFILES[key];
  const base = p.baseDown * attenuation * band.speedMul;
  const baseUp = p.baseUp * Math.min(1.3, attenuation) * band.speedMul;
  // Rolling oscillation: a slow drift (stable carrier fingerprint) plus a
  // per-WINDOW noise — one estimate per 5-minute interval, so consecutive
  // windows differ believably while the in-progress interval holds steady.
  const drift = noise(key.length * 7919 + windowIndex >> 2, key.charCodeAt(0));
  const micro = noise(windowIndex, key.charCodeAt(1) * 31);
  const downOsc = 1 + oscillAmp * (0.55 * drift + 0.45 * micro);
  const upOsc = 1 + oscillAmp * 0.7 * micro;
  const pingJitter = Math.abs(micro) * band.latMul * 9 + 1.2;
  return {
    down: Math.max(0.3, base * downOsc),
    up: Math.max(0.2, baseUp * upOsc),
    pingMs: Math.max(8, p.basePing * band.latMul * (1 + micro * 0.12)),
    jitterMs: pingJitter,
  };
}

/** Smooth hourly congestion curve (0..23) for the 24h analyzer: the three
 *  band anchors (night boost, daytime dip, evening trough) are blended
 *  with a smoothstep so the rendered wave feels organic. */
export function hourlySpeedCurve(key: CarrierKey, attenuation: number): number[] {
  const anchors: { h: number; mul: number }[] = [
    { h: 3, mul: 1.18 }, // night peak
    { h: 12, mul: 0.86 }, // daytime work
    { h: 20.5, mul: 0.52 }, // evening trough
    { h: 27, mul: 1.18 }, // wrap to next night
  ];
  const out: number[] = [];
  for (let h = 0; h < 24; h++) {
    const scaledH = h < 3 ? h + 24 : h; // wrap early-morning hours past 27
    let a = anchors[0];
    let b = anchors[anchors.length - 1];
    for (let i = 0; i < anchors.length - 1; i++) {
      if (scaledH >= anchors[i].h && scaledH <= anchors[i + 1].h) {
        a = anchors[i];
        b = anchors[i + 1];
        break;
      }
    }
    const t = (scaledH - a.h) / Math.max(0.001, b.h - a.h);
    const smooth = t * t * (3 - 2 * t);
    const mul = a.mul + (b.mul - a.mul) * smooth;
    out.push(Math.max(0.2, CARRIER_PROFILES[key].baseDown * attenuation * mul));
  }
  return out;
}

/** Averages over absolute-hour ranges (fractional hours allowed). */
function avgCurveRange(curve: number[], fromH: number, toH: number): number {
  let sum = 0;
  let n = 0;
  for (let h = fromH; h < toH; h += 0.5) {
    const i = Math.min(23, Math.max(0, Math.floor(h)));
    const frac = h - i;
    const next = Math.min(23, i + 1);
    sum += curve[i] + (curve[next] - curve[i]) * frac;
    n += 1;
  }
  return n > 0 ? sum / n : 0;
}

export interface WindowStats {
  best: { from: string; to: string; avg: number; vsPeakPct: number };
  worst: { from: string; to: string; avg: number; vsBestPct: number };
}

/** Peak/off-peak callout statistics derived from the curve itself. */
export function windowStats(curve: number[]): WindowStats {
  const bestAvg = avgCurveRange(curve, 0, 6); // 12:00 AM – 6:00 AM night boost
  const worstAvg = avgCurveRange(curve, 19.5, 22.5); // 7:30 PM – 10:30 PM trough
  const vsPeakPct = worstAvg > 0 ? (bestAvg / worstAvg - 1) * 100 : 0;
  const vsBestPct = bestAvg > 0 ? (1 - worstAvg / bestAvg) * 100 : 0;
  return {
    best: { from: "12 AM", to: "6 AM", avg: bestAvg, vsPeakPct },
    worst: { from: "7:30 PM", to: "10:30 PM", avg: worstAvg, vsBestPct },
  };
}

/* -------------------- storage-backed zone feeds ---------------------- */

export interface IndoorMapRecord {
  id: string;
  savedTs: number;
  source: string;
  summary?: { points: number; best: number | null; worst: number | null };
}

export function loadIndoorMaps(): IndoorMapRecord[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem("siwes_indoor_maps");
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? (parsed as IndoorMapRecord[]).slice(-20).reverse() : [];
  } catch {
    return [];
  }
}

/** Loose union of the two dead-spot entry shapes written by the app
 *  (speed-test ledger rows and indoor weak-zone events). */
export interface DeadspotEntry {
  ts: number;
  speedMbps: number;
  latencyMs?: number;
  status?: string;
  kind?: string;
  simulated?: boolean;
  x?: number;
  y?: number;
}

export function loadDeadspotLedger(): DeadspotEntry[] {
  if (typeof window === "undefined") return [];
  try {
    const raw = window.localStorage.getItem("deadspot_logs");
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    if (!Array.isArray(parsed)) return [];
    return (parsed as unknown[])
      .map((raw) => {
        const rec = raw as Partial<DeadspotEntry> & {
          id?: string;
          timestamp?: number;
          throughputMbps?: number;
        };
        return {
          ts: typeof rec.ts === "number" ? rec.ts : (rec.timestamp ?? 0),
          speedMbps: typeof rec.speedMbps === "number" ? rec.speedMbps : (rec.throughputMbps ?? 0),
          latencyMs: rec.latencyMs,
          status: rec.status,
          kind: rec.kind ?? "speedtest",
          simulated: rec.simulated,
          x: rec.x,
          y: rec.y,
        };
      })
      .slice(-200)
      .reverse();
  } catch {
    return [];
  }
}
