/* ------------------------------------------------------------------ */
/*  Indoor mapper — signal math, prompts, guidance, persistence        */
/*                                                                     */
/*  Everything here derives from ACTUAL recorded measurements.         */
/*  No percentage or direction is ever invented: guidance only         */
/*  reports numbers it can compute from comparable samples, and only   */
/*  claims direction when a heading is genuinely available.            */
/* ------------------------------------------------------------------ */

import {
  LANDMARK_META,
  QUALITY,
  QUALITY_COLORS,
  ROOM_LIMIT_M,
  type Landmark,
  type NetworkMeasurement,
  type Point2D,
  type PositionEstimate,
  type PromptSuggestion,
  type ScanSession,
  type ScanSource,
  type SignalQuality,
} from "./types";

export { QUALITY_COLORS };

export function qualityOf(throughputMbps: number): SignalQuality {
  if (throughputMbps > QUALITY.strong) return "strong";
  if (throughputMbps >= QUALITY.moderate) return "moderate";
  return "weak";
}

export function distanceM(a: Point2D, b: Point2D): number {
  return Math.hypot(a.x - b.x, a.y - b.y);
}

/** Minimum-distance landmark label near a point (within `maxM`). */
export function landmarkNear(
  p: Point2D,
  landmarks: Landmark[],
  maxM = 1.2
): Landmark | null {
  let best: Landmark | null = null;
  let bestD = maxM;
  for (const l of landmarks) {
    const d = distanceM(p, l);
    if (d < bestD) {
      bestD = d;
      best = l;
    }
  }
  return best;
}

/** Snap a tapped point to the nearest recorded position (measurement,
 *  trail point or landmark) within `maxM`; null when nothing is close. */
export function snapToNearest(
  p: Point2D,
  measurements: NetworkMeasurement[],
  trail: Point2D[],
  maxM = 2.5
): Point2D | null {
  const candidates: Point2D[] = [
    ...measurements.map((m) => ({ x: m.x, y: m.y })),
    ...trail,
  ];
  let best: Point2D | null = null;
  let bestD = maxM;
  for (const c of candidates) {
    const d = distanceM(p, c);
    if (d < bestD) {
      bestD = d;
      best = c;
    }
  }
  return best;
}

export interface Bounds {
  minX: number; maxX: number; minY: number; maxY: number;
}

/** World-space bounds covering all points with a margin (min span so a
 *  tiny scan still renders a readable grid). */
export function boundsOf(
  points: Point2D[],
  minSpan = 8,
  margin = 2.2
): Bounds {
  let minX = 0, maxX = 0, minY = 0, maxY = 0;
  for (const p of points) {
    minX = Math.min(minX, p.x); maxX = Math.max(maxX, p.x);
    minY = Math.min(minY, p.y); maxY = Math.max(maxY, p.y);
  }
  let spanX = maxX - minX, spanY = maxY - minY;
  if (spanX < minSpan) { const c = (minX + maxX) / 2; minX = c - minSpan / 2; maxX = c + minSpan / 2; spanX = minSpan; }
  if (spanY < minSpan) { const c = (minY + maxY) / 2; minY = c - minSpan / 2; maxY = c + minSpan / 2; spanY = minSpan; }
  return { minX: minX - margin, maxX: maxX + margin, minY: minY - margin, maxY: maxY + margin };
}

/* ------------------------------------------------------------------ */
/*  Smart measurement prompts                                          */
/* ------------------------------------------------------------------ */

/**
 * Compare the newest measurement against everything recorded so far.
 * Only fires with ≥3 measurements, at most once every 2 measurements,
 * and only for meaningful, data-backed deltas.
 */
export function detectPrompt(
  measurements: NetworkMeasurement[],
  lastPromptIdx: number
): PromptSuggestion | null {
  const n = measurements.length;
  if (n < 3 || n - 1 - lastPromptIdx < 2) return null;

  const cur = measurements[n - 1];
  const prev = measurements[n - 2];
  const prior = measurements.slice(0, n - 1);
  const prevBest = Math.max(...prior.map((m) => m.throughputMbps));
  const prevWorst = Math.min(...prior.map((m) => m.throughputMbps));
  const at = { x: cur.x, y: cur.y };

  // Peak: a genuinely stronger-than-everything-before strong reading.
  if (
    cur.throughputMbps > QUALITY.strong &&
    prevBest < QUALITY.strong &&
    cur.throughputMbps >= prevBest * 1.35
  ) {
    return {
      id: `peak-${cur.id}`, kind: "peak", x: at.x, y: at.y,
      measurementId: cur.id,
      headline: "Peak Signal Detected",
      detail: `${cur.throughputMbps.toFixed(1)} Mbps at this spot`,
    };
  }

  // Dead zone: a clearly weaker-than-everything-before weak reading.
  if (
    cur.throughputMbps < QUALITY.moderate &&
    prevWorst >= QUALITY.moderate &&
    cur.throughputMbps <= prevWorst * 0.65
  ) {
    return {
      id: `weak-${cur.id}`, kind: "weak", x: at.x, y: at.y,
      measurementId: cur.id,
      headline: "Weak Signal Detected",
      detail: `Only ${cur.throughputMbps.toFixed(1)} Mbps — possible dead zone`,
    };
  }

  // Sharp change between consecutive comparable measurements.
  if (
    prev &&
    Math.abs(cur.throughputMbps - prev.throughputMbps) /
      Math.max(prev.throughputMbps, 1) >=
      0.5
  ) {
    const dir = cur.throughputMbps > prev.throughputMbps ? "jumped" : "dropped";
    return {
      id: `change-${cur.id}`, kind: "change", x: at.x, y: at.y,
      measurementId: cur.id,
      headline: "Signal Changed Sharply",
      detail: `${dir} from ${prev.throughputMbps.toFixed(1)} to ${cur.throughputMbps.toFixed(1)} Mbps`,
    };
  }

  return null;
}

/* ------------------------------------------------------------------ */
/*  Directional guidance                                               */
/* ------------------------------------------------------------------ */

export interface GuidanceInfo {
  targetId: string;
  targetX: number;
  targetY: number;
  /** Landmark label near the target, else a coordinate descriptor. */
  label: string;
  distanceM: number;
  /** Bearing to target (radians clockwise from north) — only when the
   *  device heading is genuinely known. */
  bearingRad: number | null;
  /** Signed turn in degrees (positive = right). Only when precise. */
  turnDeg: number | null;
  /** Computed from the compared measurements; null when not meaningful. */
  improvementPct: number | null;
  metricLabel: "Download";
  /** Best measured throughput at the target. */
  targetMbps: number;
  currentMbps: number | null;
  /** True only when direction & distance are supported by position data. */
  precise: boolean;
}

function normalizeRad(r: number): number {
  return Math.atan2(Math.sin(r), Math.cos(r));
}

/**
 * Guidance toward the strongest RECORDED location, compared against the
 * measurement nearest the user's current position. Requires ≥4 points.
 */
export function computeGuidance(
  measurements: NetworkMeasurement[],
  position: PositionEstimate,
  landmarks: Landmark[]
): GuidanceInfo | null {
  if (measurements.length < 4) return null;

  let best = measurements[0];
  for (const m of measurements) if (m.throughputMbps > best.throughputMbps) best = m;

  // "Current" = the recorded measurement closest to the current position.
  let cur: NetworkMeasurement | null = null;
  let curD = 3;
  for (const m of measurements) {
    const d = distanceM(position, m);
    if (d < curD) { curD = d; cur = m; }
  }
  if (!cur) cur = measurements[measurements.length - 1];

  const dist = distanceM(position, best);
  // Already standing on the best spot → nothing to advise.
  if (best.id === cur.id || dist < 0.8) return null;

  const lm = landmarkNear(best, landmarks);
  const targetBearing = Math.atan2(best.x - position.x, best.y - position.y);
  const precise = position.headingRad != null;
  const turnDeg = precise
    ? Math.round((normalizeRad(targetBearing - position.headingRad!) * 180) / Math.PI)
    : null;

  const improvementPct =
    cur.throughputMbps > 0.5
      ? ((best.throughputMbps - cur.throughputMbps) / cur.throughputMbps) * 100
      : null;

  return {
    targetId: best.id,
    targetX: best.x,
    targetY: best.y,
    label: lm ? lm.label : `point (${best.x.toFixed(1)}, ${best.y.toFixed(1)})`,
    distanceM: dist,
    bearingRad: precise ? targetBearing : null,
    turnDeg,
    improvementPct: improvementPct != null && improvementPct >= 15 ? improvementPct : null,
    metricLabel: "Download",
    targetMbps: best.throughputMbps,
    currentMbps: cur.throughputMbps,
    precise,
  };
}

/* ------------------------------------------------------------------ */
/*  Formatting helpers                                                 */
/* ------------------------------------------------------------------ */

export function headingText(guidance: GuidanceInfo): string {
  if (guidance.turnDeg == null) {
    return `Return to the stronger measured location`;
  }
  const deg = Math.abs(guidance.turnDeg);
  if (deg < 12) return `Walk ${guidance.distanceM.toFixed(1)} m ahead`;
  const dir = guidance.turnDeg > 0 ? "Right" : "Left";
  return `Turn ${deg}° ${dir} & walk ${guidance.distanceM.toFixed(1)} m`;
}

export function bearingText(guidance: GuidanceInfo): string {
  if (guidance.turnDeg == null) {
    return `towards ${guidance.label} for better signal.`;
  }
  const deg = Math.abs(guidance.turnDeg) < 12 ? 0 : Math.abs(guidance.turnDeg);
  return deg === 0
    ? `towards ${guidance.label} for better signal.`
    : `${deg}° towards ${guidance.label} for better signal.`;
}

export function coordRangeText(measurements: NetworkMeasurement[]): string | null {
  if (measurements.length === 0) return null;
  const xs = measurements.map((m) => m.x);
  const ys = measurements.map((m) => m.y);
  const w = Math.max(...xs) - Math.min(...xs);
  const h = Math.max(...ys) - Math.min(...ys);
  return `x ${Math.min(...xs).toFixed(1)} … ${Math.max(...xs).toFixed(1)} m · y ${Math.min(...ys).toFixed(1)} … ${Math.max(...ys).toFixed(1)} m (${(w * h).toFixed(1)} m² area)`;
}

/* ------------------------------------------------------------------ */
/*  Persistence (Save Map)                                             */
/* ------------------------------------------------------------------ */

/** A saved scan snapshot. `trail` is additive — the ISP hub readers in
 *  `lib/isp/carriers.ts` only consume id/source/summary, so this stays
 *  compatible with their exact expected shape. */
export interface SavedIndoorMap {
  id: string;
  savedTs: number;
  source: ScanSource;
  startedTs: number;
  finishedTs: number;
  summary: { points: number; best: number | null; worst: number | null };
  measurements: NetworkMeasurement[];
  landmarks: Landmark[];
  trail?: Point2D[];
}

function readStoredArray(key: string): unknown[] {
  try {
    const raw = window.localStorage.getItem(key);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
  }
}

/** Save (or replace) a finished scan. Upsert by session.id: saving twice
 *  never duplicates the map or its weak-zone ledger events. */
export function saveIndoorMap(
  session: ScanSession,
  measurements: NetworkMeasurement[],
  landmarks: Landmark[],
  trail: Point2D[] = []
): { saved: boolean } {
  if (typeof window === "undefined") return { saved: false };
  try {
    const summary = {
      points: measurements.length,
      best: measurements.length
        ? measurements.reduce((a, b) => (b.throughputMbps > a.throughputMbps ? b : a)).throughputMbps
        : null,
      worst: measurements.length
        ? measurements.reduce((a, b) => (b.throughputMbps < a.throughputMbps ? b : a)).throughputMbps
        : null,
    };

    const map: SavedIndoorMap = {
      id: session.id,
      savedTs: Date.now(),
      source: session.source,
      startedTs: session.startedTs,
      finishedTs: session.finishedTs ?? Date.now(),
      summary,
      measurements,
      landmarks,
      trail,
    };
    const maps = readStoredArray("siwes_indoor_maps").filter(
      (m) => (m as { id?: unknown })?.id !== session.id
    );
    maps.push(map);
    window.localStorage.setItem("siwes_indoor_maps", JSON.stringify(maps.slice(-20)));

    // Dead-spot ledger: only genuinely weak measurements become events.
    // Drop any prior events for this session before appending the new set.
    const deadZones = measurements
      .filter((m) => qualityOf(m.throughputMbps) === "weak")
      .map((m) => ({
        ts: m.ts,
        kind: "indoor-weak-zone",
        throughputMbps: m.throughputMbps,
        latencyMs: m.latencyMs,
        x: m.x,
        y: m.y,
        sessionId: session.id,
        simulated: m.source === "simulated",
      }));
    const logs = readStoredArray("deadspot_logs").filter(
      (l) => (l as { sessionId?: unknown })?.sessionId !== session.id
    );
    window.localStorage.setItem(
      "deadspot_logs",
      JSON.stringify([...logs, ...deadZones].slice(-200))
    );
    return { saved: true };
  } catch {
    return { saved: false };
  }
}

/** Saved scans, newest first (read-only snapshots for the setup viewer). */
export function loadSavedIndoorMaps(): SavedIndoorMap[] {
  if (typeof window === "undefined") return [];
  return readStoredArray("siwes_indoor_maps")
    .filter((m): m is SavedIndoorMap => {
      const r = m as Partial<SavedIndoorMap>;
      return typeof r?.id === "string" && Array.isArray(r.measurements) && Array.isArray(r.landmarks);
    })
    .sort((a, b) => b.savedTs - a.savedTs);
}

/** Remove one saved scan and all of its weak-zone ledger events. */
export function deleteSavedIndoorMap(id: string): boolean {
  if (typeof window === "undefined") return false;
  try {
    const maps = readStoredArray("siwes_indoor_maps").filter((m) => (m as { id?: unknown })?.id !== id);
    const logs = readStoredArray("deadspot_logs").filter((l) => (l as { sessionId?: unknown })?.sessionId !== id);
    window.localStorage.setItem("siwes_indoor_maps", JSON.stringify(maps));
    window.localStorage.setItem("deadspot_logs", JSON.stringify(logs));
    return true;
  } catch {
    return false;
  }
}

export function clampRoom(p: Point2D): Point2D {
  return {
    x: Math.max(-ROOM_LIMIT_M, Math.min(ROOM_LIMIT_M, p.x)),
    y: Math.max(-ROOM_LIMIT_M, Math.min(ROOM_LIMIT_M, p.y)),
  };
}

export function categoryMeta(category: keyof typeof LANDMARK_META) {
  return LANDMARK_META[category];
}
