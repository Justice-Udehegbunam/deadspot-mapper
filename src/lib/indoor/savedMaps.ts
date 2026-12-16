/* ------------------------------------------------------------------ */
/*  Saved indoor maps — localStorage read/delete helpers               */
/*                                                                     */
/*  Kept in its own module so UI screens import a stable, fresh module  */
/*  boundary (Fast Refresh can otherwise serve a stale copy of a       */
/*  module whose named exports were added mid-session).                */
/* ------------------------------------------------------------------ */

import type { Landmark, NetworkMeasurement, Point2D, ScanSource } from "./types";

/** A saved scan snapshot. `trail` is additive — the ISP hub readers in
 *  `lib/isp/carriers.ts` only consume id/source/summary. */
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

/** Robust read of a JSON array from localStorage (never throws). */
export function readStoredArray(key: string): unknown[] {
  try {
    const raw = window.localStorage.getItem(key);
    const parsed: unknown = raw ? JSON.parse(raw) : [];
    return Array.isArray(parsed) ? parsed : [];
  } catch {
    return [];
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
