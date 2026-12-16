"use client";

/* ------------------------------------------------------------------ */
/*  ScanResults — Stage 8: final summary (light mode floorplan)        */
/*                                                                     */
/*  Every number shown is computed from the recorded measurements.     */
/*  The floorplan heatmap is deliberately coarse: one translucent blob */
/*  per measured point (sparse + honest), not interpolated fantasy.    */
/* ------------------------------------------------------------------ */

import { useEffect, useState } from "react";
import { ChevronLeft, Download, MapPin, TriangleAlert, TrendingDown, TrendingUp } from "lucide-react";
import { MappingCanvas } from "./MappingCanvas";
import {
  coordRangeText,
  landmarkNear,
  qualityOf,
  QUALITY_COLORS,
} from "@/lib/indoor/signal";
import { QUALITY } from "@/lib/indoor/types";
import type {
  Landmark,
  NetworkMeasurement,
  Point2D,
  ScanSource,
} from "@/lib/indoor/types";

export function ScanResults({
  session,
  measurements,
  landmarks,
  trail,
  onBackToMap,
  onNewScan,
  onSave,
  review = false,
  onBackToSetup,
}: {
  session: { id: string; source: ScanSource };
  measurements: NetworkMeasurement[];
  landmarks: Landmark[];
  trail: Point2D[];
  onBackToMap: () => void;
  onNewScan: () => void;
  onSave: () => boolean;
  /** Read-only snapshot opened from Saved Scans. */
  review?: boolean;
  onBackToSetup?: () => void;
}) {
  const goBack = () => (review ? onBackToSetup?.() : onBackToMap());
  const [toast, setToast] = useState<null | { ok: boolean; text: string }>(null);
  useEffect(() => {
    if (!toast) return;
    const t = window.setTimeout(() => setToast(null), 2600);
    return () => window.clearTimeout(t);
  }, [toast]);

  if (measurements.length === 0) {
    return (
      <div className="flex-1 min-h-0 flex flex-col items-center justify-center bg-[#f4f7f5] text-[#141715] gap-3 px-8 text-center">
        <TriangleAlert className="text-[#f59e0b]" size={28} />
        <p className="text-[14px] font-bold">Not enough data</p>
        <p className="text-[12px] text-[#787f7b]">No measurements were recorded in this scan.</p>
        <button
          onClick={goBack}
          className="mt-2 rounded-full bg-[#bef264] px-5 py-2.5 text-[12.5px] font-bold text-[#14210f]"
        >
          {review ? "Back to Saved Scans" : "Return to map"}
        </button>
      </div>
    );
  }

  const best = measurements.reduce((a, b) => (b.throughputMbps > a.throughputMbps ? b : a));
  const worst = measurements.reduce((a, b) => (b.throughputMbps < a.throughputMbps ? b : a));
  const avgLatency = measurements.reduce((s, m) => s + m.latencyMs, 0) / measurements.length;
  const bestLabel = landmarkNear(best, landmarks)?.label ?? `point (${best.x.toFixed(1)}, ${best.y.toFixed(1)})`;
  const worstLabel = landmarkNear(worst, landmarks)?.label ?? `point (${worst.x.toFixed(1)}, ${worst.y.toFixed(1)})`;
  const range = coordRangeText(measurements);
  const counts = {
    strong: measurements.filter((m) => qualityOf(m.throughputMbps) === "strong").length,
    moderate: measurements.filter((m) => qualityOf(m.throughputMbps) === "moderate").length,
    weak: measurements.filter((m) => qualityOf(m.throughputMbps) === "weak").length,
  };

  const handleSave = () => {
    const ok = onSave();
    setToast(
      ok
        ? { ok: true, text: "Map saved to your device profile ✓" }
        : { ok: false, text: "Could not save — storage unavailable" }
    );
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-[#f4f7f5] text-[#141715]">
      {/* Header */}
      <div className="flex items-center justify-between px-5 pt-4">
        <button
          aria-label={review ? "Back to saved scans" : "Return to live map"}
          onClick={goBack}
          className="w-9 h-9 rounded-full bg-white border border-[#dfe7e2] grid place-items-center text-[#3d4340] shadow-sm hover:bg-[#f3f6f3] transition"
        >
          <ChevronLeft size={17} strokeWidth={2.2} />
        </button>
        <div className="text-right pr-16">
          <p className="text-[15px] font-bold leading-tight">
            {review ? "Saved Scan" : "Scan Results"}
          </p>
          <p className="text-[10.5px] text-[#787f7b]">
            {review ? "Saved snapshot · read-only" : "Your indoor network map is ready."}
          </p>
        </div>
      </div>

      <div className="flex-1 min-h-0 overflow-y-auto px-5 mt-3 pb-2">
        {/* Floorplan heatmap card */}
        <div className="rounded-2xl bg-white shadow-sm border border-[#eef2ef] overflow-hidden">
          <div className="relative h-56">
            <MappingCanvas
              theme="light"
              showHeatmap
              position={{ x: trail.length ? trail[trail.length - 1].x : 0, y: trail.length ? trail[trail.length - 1].y : 0, headingRad: null, uncertaintyM: 0, ts: 0 }}
              trail={trail}
              measurements={measurements}
              landmarks={landmarks}
            />
          </div>
          {/* Legend */}
          <div className="flex items-center justify-between px-3.5 py-2.5 border-t border-[#eef2ef]">
            <div className="flex items-center gap-3">
              {(["strong", "moderate", "weak"] as const).map((q) => (
                <span key={q} className="flex items-center gap-1.5 text-[10px] font-medium text-[#4b524e]">
                  <span className="h-2 w-2 rounded-full" style={{ backgroundColor: QUALITY_COLORS[q] }} />
                  {q === "strong" ? "Strong" : q === "moderate" ? "Moderate" : "Weak"}
                </span>
              ))}
            </div>
            <span className="text-[9.5px] text-[#8e9591]">
              {measurements.length} points{session.source === "simulated" ? " · simulated" : ""}
            </span>
          </div>
        </div>

        {/* Counts + range */}
        <p className="mt-2 text-[10px] text-[#8e9591] px-1">
          {range ?? ""}
        </p>

        {/* Best / weakest cards */}
        <div className="grid grid-cols-2 gap-3 mt-3">
          <div className="rounded-2xl bg-white p-3.5 shadow-sm border border-[#eef2ef]">
            <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-[#0fb859]">
              <TrendingUp size={12} /> Best Location
            </div>
            <p className="mt-1.5 flex items-center gap-1.5 text-[13.5px] font-bold text-[#141715] truncate">
              <MapPin size={13} className="text-[#0fb859] shrink-0" />
              {bestLabel}
            </p>
            <p className="mt-1 text-[22px] font-bold text-[#0fb859] leading-none tabular-nums">
              {best.throughputMbps.toFixed(1)}
              <span className="text-[11px] font-semibold"> Mbps</span>
            </p>
            <p className="mt-1 text-[9.5px] text-[#8e9591]">
              {Math.round(best.latencyMs)} ms latency · {counts.strong} strong points
            </p>
          </div>
          <div className="rounded-2xl bg-white p-3.5 shadow-sm border border-[#eef2ef]">
            <div className="flex items-center gap-1.5 text-[10px] font-bold uppercase tracking-wider text-[#ef4444]">
              <TrendingDown size={12} /> Weakest Spot
            </div>
            <p className="mt-1.5 flex items-center gap-1.5 text-[13.5px] font-bold text-[#141715] truncate">
              <MapPin size={13} className="text-[#ef4444] shrink-0" />
              {worstLabel}
            </p>
            <p className="mt-1 text-[22px] font-bold text-[#ef4444] leading-none tabular-nums">
              {worst.throughputMbps.toFixed(1)}
              <span className="text-[11px] font-semibold"> Mbps</span>
            </p>
            <p className="mt-1 text-[9.5px] text-[#8e9591]">
              {counts.weak} weak point{counts.weak === 1 ? "" : "s"} in range &lt;{QUALITY.moderate} Mbps
            </p>
          </div>
        </div>

        {/* Scan meta */}
        <div className="mt-3 rounded-2xl bg-white p-3.5 shadow-sm border border-[#eef2ef] flex items-center justify-between">
          <div>
            <p className="text-[10px] font-bold uppercase tracking-wider text-[#8e9591]">Avg latency</p>
            <p className="text-[14px] font-bold text-[#141715] tabular-nums">{Math.round(avgLatency)} ms</p>
          </div>
          <div>
            <p className="text-[10px] font-bold uppercase tracking-wider text-[#8e9591]">Landmarks</p>
            <p className="text-[14px] font-bold text-[#141715] tabular-nums">{landmarks.length}</p>
          </div>
          <div>
            <p className="text-[10px] font-bold uppercase tracking-wider text-[#8e9591]">Source</p>
            <p
              className={`text-[10px] font-bold uppercase tracking-wider ${
                session.source === "sensors" ? "text-[#0fb859]" : "text-[#f59e0b]"
              }`}
            >
              {session.source === "sensors" ? "Live sensors" : "Simulated"}
            </p>
          </div>
        </div>

        <p className="mt-2 px-1 text-[9.5px] leading-relaxed text-[#a3aaa5]">
          Heatmap blobs are drawn only where you actually measured — one soft marker per point, not
          interpolated between rooms. Wi-Fi RSSI and packet loss are not measurable from a browser
          and are omitted.
        </p>
      </div>

      {/* Save CTA / review exit */}
      <div className="px-5 pt-2 pb-6 relative">
        {review ? (
          <button
            onClick={goBack}
            className="w-full flex items-center justify-center gap-2 rounded-full bg-[#10b95a] text-white text-[14px] font-bold py-3.5 shadow-[0_8px_24px_rgba(16,185,90,0.3)] hover:brightness-105 active:scale-[0.99] transition"
          >
            <ChevronLeft size={16} strokeWidth={2.4} />
            Back to Saved Scans
          </button>
        ) : (
          <>
            {toast && (
              <div
                role="status"
                className={`absolute -top-2 left-1/2 -translate-x-1/2 -translate-y-full z-30 rounded-full px-4 py-2 text-[11px] font-semibold shadow-lg animate-[np-enter-up_300ms_cubic-bezier(.2,.7,.3,1)_both] ${
                  toast.ok ? "bg-[#14210f] text-[#bef264]" : "bg-[#ef4444] text-white"
                }`}
              >
                {toast.text}
              </div>
            )}
            <button
              onClick={handleSave}
              className="w-full flex items-center justify-center gap-2 rounded-full bg-[#10b95a] text-white text-[14px] font-bold py-3.5 shadow-[0_8px_24px_rgba(16,185,90,0.3)] hover:brightness-105 active:scale-[0.99] transition"
            >
              <Download size={16} strokeWidth={2.4} />
              Save Map
            </button>
            <div className="mt-2.5 flex items-center justify-center gap-4">
              <button onClick={onBackToMap} className="text-[11.5px] font-semibold text-[#787f7b] hover:text-[#141715] transition">
                Return to map
              </button>
              <button onClick={onNewScan} className="text-[11.5px] font-semibold text-[#0fb859] hover:brightness-110 transition">
                Start new scan
              </button>
            </div>
          </>
        )}
      </div>
    </div>
  );
}
