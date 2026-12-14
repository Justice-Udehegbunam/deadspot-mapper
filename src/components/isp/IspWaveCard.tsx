"use client";

/* ------------------------------------------------------------------ */
/*  IspWaveCard — View 3B of the ISP Intelligence Hub                  */
/*                                                                     */
/*  Interactive telemetry card for the podium-selected carrier:        */
/*    · "Live Wave"       → last 16 rolling live throughput samples     */
/*                        as the signature smooth emerald wave with    */
/*                        a live pulsing endpoint.                     */
/*    · "24h Peak Hours" → the carrier's hourly congestion curve:      */
/*                        off-peak peak (01:00–05:30) in emerald,      */
/*                        evening congestion trough (19:30–22:30)      */
/*                        in warm amber, dashed "now" marker.          */
/*  A zone cursor (from the feed below) overlays a dashed marker at    */
/*  that zone's measured throughput.                                   */
/* ------------------------------------------------------------------ */

import { useMemo } from "react";
import type { CarrierProfile } from "@/lib/isp/carriers";
import { windowStats } from "@/lib/isp/carriers";

export type WaveMode = "wave" | "peak";

/** How this carrier's figures are sourced in the hub. */
export type CarrierBinding = "live" | "measured" | "model";

export interface IspWaveCardProps {
  profile: CarrierProfile;
  binding: CarrierBinding;
  pingMs: number;
  jitterMs: number;
  /** Last 16 rolling live throughput samples, one per 5 s probe (Mbps). */
  samples: number[];
  /** 24-hour congestion curve, one Mbps figure per hour 0..23. */
  curve: number[];
  mode: WaveMode;
  onModeChange: (mode: WaveMode) => void;
  zoneCursor: { label: string; mbps: number } | null;
  nowHour: number;
}

/* ----------------------------- SVG helpers -------------------------- */

/** Catmull-Rom spline → cubic-bezier path (smooth like Step 1's wave). */
function smoothPath(pts: { x: number; y: number }[]): string {
  if (pts.length < 2) return "";
  let d = `M ${pts[0].x.toFixed(2)} ${pts[0].y.toFixed(2)}`;
  for (let i = 0; i < pts.length - 1; i++) {
    const p0 = pts[Math.max(0, i - 1)];
    const p1 = pts[i];
    const p2 = pts[i + 1];
    const p3 = pts[Math.min(pts.length - 1, i + 2)];
    d += ` C ${(p1.x + (p2.x - p0.x) / 6).toFixed(2)} ${(p1.y + (p2.y - p0.y) / 6).toFixed(2)}, ${(
      p2.x - (p3.x - p1.x) / 6
    ).toFixed(2)} ${(p2.y - (p3.y - p1.y) / 6).toFixed(2)}, ${p2.x.toFixed(2)} ${p2.y.toFixed(2)}`;
  }
  return d;
}

/** Curve limited to the x-range [from, to] hours — used to paint the amber
 *  congestion segment over the shared emerald curve. */
function waveSegment(
  values: number[],
  from: number,
  to: number,
  width: number
): string {
  if (to <= from) return "";
  const at = (h: number) => {
    const i = Math.min(values.length - 1, Math.max(0, Math.floor(h)));
    const frac = Math.min(1, Math.max(0, h - i));
    const next = Math.min(values.length - 1, i + 1);
    return values[i] + (values[next] - values[i]) * frac;
  };
  const steps = Math.max(2, Math.ceil((to - from) * 4));
  const norm: { x: number; y: number }[] = [];
  for (let s = 0; s <= steps; s++) {
    const h = from + ((to - from) * s) / steps;
    norm.push({ x: h * (width / 23), y: at(h) }); // matches the 24 plotted points
  }
  return smoothPath(norm);
}

/* ------------------------------- card ------------------------------- */

const WAVE_W = 100;
const WAVE_H = 44;
const PAD_TOP = 5;
const PAD_BOT = 3;

export function IspWaveCard({
  profile,
  binding,
  pingMs,
  jitterMs,
  samples,
  curve,
  mode,
  onModeChange,
  zoneCursor,
  nowHour,
}: IspWaveCardProps) {
  const isLive = mode === "wave";

  const stats = useMemo(() => windowStats(curve), [curve]);

  /* Auto-zoom domain: the wave pins tightly around the data range
   * (floor(min×0.72) … ceil(max×1.15)) so even a narrow speed band draws
   * dramatic peaks & valleys like Step 1's sparkline. The 24h curve keeps
   * its absolute 0-anchored scale for honest hour-over-hour comparison. */
  const { values, yMin, yMax } = useMemo(() => {
    if (isLive) {
      const lo = Math.min(...samples, zoneCursor?.mbps ?? Infinity);
      const hi = Math.max(...samples, zoneCursor?.mbps ?? 0);
      const lo0 = Math.floor(lo * 0.72);
      const hi0 = Math.ceil(hi * 1.15);
      return { values: samples, yMin: lo0, yMax: Math.max(hi0, lo0 + 1) };
    }
    return { values: curve, yMin: 0, yMax: Math.max(1, ...curve) * 1.08 };
  }, [isLive, samples, curve, zoneCursor]);

  /** Mbps → pixel y inside the zoomed domain (top = fast). */
  const yToPx = (mbps: number) =>
    WAVE_H - PAD_BOT - Math.max(0, Math.min(1, (mbps - yMin) / (yMax - yMin))) * (WAVE_H - PAD_TOP - PAD_BOT);

  // Normalise Mbps values into padded pixel space (top = fast).
  const nPts = useMemo(
    () => values.map((mbps, i) => ({ x: (i * WAVE_W) / Math.max(1, values.length - 1), y: yToPx(mbps) })),
    // eslint-disable-next-line react-hooks/exhaustive-deps -- yToPx is a pure function of the memo domain
    [values, yMin, yMax]
  );

  const linePath = smoothPath(nPts);
  const areaPath =
    linePath && nPts.length > 0
      ? `${linePath} L ${nPts[nPts.length - 1].x.toFixed(2)} ${WAVE_H} L ${nPts[0].x.toFixed(2)} ${WAVE_H} Z`
      : "";

  const amberSegment = useMemo(
    () => (isLive ? "" : waveSegment(curve.map(yToPx), 19.5, 22.5, WAVE_W)),
    // eslint-disable-next-line react-hooks/exhaustive-deps
    [isLive, curve, yMin, yMax]
  );

  const emeraldZoneX = (h: number) => h * (WAVE_W / 23); // matches the 24 plotted points
  const nowX = nowHour * (WAVE_W / 23);
  const endpoint = nPts[nPts.length - 1];

  // Optional zone-cursor conversion: Mbps → pixel y (works in both modes;
  // in 24h mode the cursor is drawn against the curve's scale).
  const cursorY = zoneCursor != null ? yToPx(zoneCursor.mbps) : null;

  /* Axis + chip instrumentation. */
  const fmtMbps = (v: number) => (yMax >= 12 ? v.toFixed(0) : v.toFixed(1));
  const gridMbps = (gy: number) =>
    yMin + ((WAVE_H - gy - PAD_BOT) / (WAVE_H - PAD_TOP - PAD_BOT)) * (yMax - yMin);
  const lastSample = samples.length > 0 ? samples[samples.length - 1] : 0;
  const prevSample = samples.length > 1 ? samples[samples.length - 2] : 0;
  const winDelta =
    samples.length > 1 && prevSample > 0 ? ((lastSample / prevSample) - 1) * 100 : 0;
  const curveAtH = (h: number): number => {
    const i = Math.min(curve.length - 1, Math.max(0, Math.floor(h)));
    const f = Math.min(1, Math.max(0, h - i));
    const next = Math.min(curve.length - 1, i + 1);
    return curve[i] + (curve[next] - curve[i]) * f;
  };
  const chipMbps = isLive ? lastSample : curveAtH(nowHour);
  const chipDeltaTone =
    winDelta >= 2 ? "text-[#0b7a43]" : winDelta <= -2 ? "text-[#b45309]" : "text-[#6d7a71]";

  return (
    <section
      aria-label={`${profile.label} wave telemetry`}
      className="bg-[#f7f9f8] rounded-[24px] p-4 border border-white shadow-[0_2px_14px_rgba(16,185,90,0.07)]"
    >
      {/* Header + mode switcher */}
      <header className="flex items-start justify-between gap-2">
        <div className="min-w-0">
          <div className="flex items-center gap-1.5">
            <h3 className="truncate text-[14.5px] font-bold tracking-tight text-[#141715]">
              {profile.label}
            </h3>
          </div>
          <div className="mt-1 flex items-center gap-2">
            <span
              className={`shrink-0 rounded-full px-2 py-0.5 text-[9px] font-bold tracking-wide ${
                binding === "live"
                  ? "bg-[#10b95a] text-white"
                  : binding === "measured"
                    ? "bg-[#d1fae5] text-[#065f46]"
                    : "bg-[#e0f0f4] text-[#0f5c6b]"
              }`}
            >
              {binding === "live" ? "LIVE SIM MEASURED" : binding === "measured" ? "MEASURED (STEP 1)" : "STRUCTURAL MODEL"}
            </span>
            <span className="shrink-0 text-[11px] font-semibold text-[#5d6a62]">{profile.asn}</span>
          </div>
          <p
            className="mt-0.5 truncate whitespace-nowrap text-[11.5px] tabular-nums text-[#6d7a71]"
            title={mode === "wave" ? `${pingMs}ms ping • ${jitterMs}ms jitter` : undefined}
          >
            {mode === "wave"
              ? `${pingMs.toFixed(0)}ms ping • ${jitterMs.toFixed(1)}ms jitter`
              : `now: ${Math.floor(nowHour).toString().padStart(2, "0")}:${Math.round((nowHour % 1) * 60).toString().padStart(2, "0")}`}
          </p>
        </div>

        <div className="shrink-0 flex items-center gap-0.5 rounded-full bg-[#e8efe9] p-0.5">
          <button
            onClick={() => onModeChange("wave")}
            className={`rounded-full px-2.5 py-1 text-[10px] font-semibold transition ${
              isLive ? "bg-[#141715] text-white shadow-sm" : "text-[#4c5a52] hover:text-[#141715]"
            }`}
          >
            Live Wave
          </button>
          <button
            onClick={() => onModeChange("peak")}
            className={`rounded-full px-2.5 py-1 text-[10px] font-semibold transition ${
              !isLive ? "bg-[#141715] text-white shadow-sm" : "text-[#4c5a52] hover:text-[#141715]"
            }`}
          >
            24h Peak Hours
          </button>
        </div>
      </header>

      {/* Wave graph */}
      <div className="relative mt-3 overflow-hidden rounded-2xl bg-white px-2 pt-1 pb-0 ring-1 ring-[#eef2ee]">
        <div className="relative">
        <svg
          viewBox={`0 0 ${WAVE_W} ${WAVE_H}`}
          className="block w-full h-[120px]"
          preserveAspectRatio="none"
          aria-hidden
        >
          <defs>
            <linearGradient id="ispWaveFill" x1="0" y1="0" x2="0" y2="1">
              <stop offset="0%" stopColor="rgba(16,185,90,0.28)" />
              <stop offset="100%" stopColor="rgba(16,185,90,0)" />
            </linearGradient>
          </defs>

          {/* 4 horizontal grid lines */}
          {[6, 17, 28, 39].map((y) => (
            <line key={y} x1="0" y1={y} x2={WAVE_W} y2={y} stroke="#ebeeec" strokeWidth="0.6" />
          ))}

          {/* 24h mode: zone band highlight rects */}
          {!isLive && (
            <>
              <rect
                x={emeraldZoneX(1)}
                y="1"
                width={emeraldZoneX(4.5) - emeraldZoneX(1)}
                height={WAVE_H - 2}
                fill="rgba(16,185,90,0.10)"
                rx="1.2"
              />
              <rect
                x={emeraldZoneX(19.5)}
                y="1"
    width={(22.5 - 19.5) * (WAVE_W / 23)}
                height={WAVE_H - 2}
                fill="rgba(247,168,60,0.14)"
                rx="1.2"
              />
            </>
          )}

          {/* Soft gradient area under the curve */}
          {areaPath && <path d={areaPath} fill="url(#ispWaveFill)" stroke="none" />}

          {/* Emerald wave */}
          {linePath && (
            <path
              d={linePath}
              fill="none"
              stroke="#12b85c"
              strokeWidth="1.6"
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          )}

          {/* Amber congestion segment (24h mode) */}
          {!isLive && amberSegment && (
            <path
              d={amberSegment}
              fill="none"
              stroke="#f7a83c"
              strokeWidth="2"
              strokeLinejoin="round"
              strokeLinecap="round"
            />
          )}

          {/* Now-marker (24h mode) */}
          {!isLive && (
            <line
              x1={nowX}
              y1="3"
              x2={nowX}
              y2={WAVE_H - 3}
              stroke="#141715"
              strokeOpacity="0.35"
              strokeWidth="0.5"
              strokeDasharray="1.4 1.4"
            />
          )}

          {/* Live pulsing endpoint (5m mode) */}
          {isLive && endpoint && (
            <g>
              <circle
                cx={endpoint.x}
                cy={endpoint.y}
                r="3"
                fill="rgba(16,185,90,0.35)"
                className="animate-ping"
                style={{ transformBox: "fill-box", transformOrigin: "center" }}
              />
              <circle cx={endpoint.x} cy={endpoint.y} r="1.5" fill="#12b85c" stroke="#fff" strokeWidth="0.5" />
            </g>
          )}

          {/* Zone cursor from the feed below */}
          {cursorY != null && zoneCursor && (
            <g>
              <line
                x1="0"
                y1={cursorY}
                x2={WAVE_W}
                y2={cursorY}
                stroke="#f7a83c"
                strokeWidth="0.7"
                strokeDasharray="1.6 1.6"
              />
              <circle cx={WAVE_W - 2} cy={cursorY} r="1.4" fill="#f7a83c" />
            </g>
          )}
        </svg>

          {/* Mbps axis labels aligned with the 4 grid lines */}
          <div aria-hidden className="pointer-events-none absolute inset-y-0 left-0 w-full">
            {[6, 17, 28, 39].map((gy) => (
              <span
                key={gy}
                className="absolute left-0.5 -translate-y-1/2 rounded bg-white/85 px-0.5 text-[7.5px] font-medium leading-none text-[#aab4ad] tabular-nums"
                style={{ top: `${((gy / WAVE_H) * 100).toFixed(2)}%` }}
              >
                {fmtMbps(gridMbps(gy))}
              </span>
            ))}
          </div>

          {/* Current-value chip: measured (5m) or hour-interpolated (24h) */}
          <div
            className="absolute right-1 top-1 flex items-center gap-1 rounded-full bg-white/90 px-1.5 py-[2px] text-[8.5px] font-bold text-[#141715] ring-1 ring-[#e2eae4] tabular-nums"
            aria-live="polite"
          >
            <span className="h-1.5 w-1.5 rounded-full bg-[#12b85c]" />
            {isLive ? (
              `${chipMbps.toFixed(1)} Mbps`
            ) : (
              <>
                <span className="font-medium text-[#6d7a71]">est. now</span>
                {chipMbps.toFixed(1)} Mbps
              </>
            )}
            {isLive && (
              <span className={`text-[8px] ${chipDeltaTone}`}>
                {winDelta >= 0 ? "+" : ""}
                {winDelta.toFixed(1)}%
              </span>
            )}
          </div>
        </div>

        {/* X axis: rolling live sample times (wave mode) or clock hours
            (24h), with the zone cursor caption inlined on the right. */}
        <div className="mt-0.5 flex items-center justify-between gap-2 px-0.5 pb-1.5">
          {isLive ? (
            <div className="flex flex-1 justify-between text-[7.5px] font-medium text-[#9aa39d]">
              <span>-75 s</span>
              <span>-40 s</span>
              <span className="text-[#141715]/70">now · 5 s samples</span>
            </div>
          ) : (
            <div className="flex flex-1 justify-between text-[8px] font-medium text-[#9aa39d]">
              {["00", "06", "12", "18", "23"].map((t) => (
                <span key={t}>{t}:00</span>
              ))}
            </div>
          )}
          {zoneCursor && (
            <div className="inline-flex shrink-0 items-center gap-1 rounded-full bg-[#141715]/85 px-2 py-0.5 text-[9px] font-semibold text-white">
              <span className="h-1.5 w-1.5 rounded-full bg-[#f7a83c]" />
              {zoneCursor.label} • {zoneCursor.mbps.toFixed(1)} Mbps
            </div>
          )}
        </div>
      </div>

      {/* Split peak/off-peak callout pills */}
      <div className="grid grid-cols-2 gap-2.5 mt-3">
        <div className="bg-[#e6f6ec] p-2.5 rounded-xl">
          <p className="text-[10.5px] font-bold text-[#14532d]">
            ⚡ Best Window: {stats.best.from} – {stats.best.to}
          </p>
          <p className="mt-0.5 text-[10px] text-[#2f6b4f]">
            Avg {stats.best.avg.toFixed(1)} Mbps{" "}
            <span className={stats.best.vsPeakPct >= 0 ? "text-[#16a34a]" : "text-[#92400e]"}>
              (+{stats.best.vsPeakPct.toFixed(0)}% vs evening)
            </span>
          </p>
        </div>
        <div className="bg-[#fff7ed] p-2.5 rounded-xl">
          <p className="text-[10.5px] font-bold text-[#7c2d12]">
            ⚠️ Peak Load: {stats.worst.from} – {stats.worst.to}
          </p>
          <p className="mt-0.5 text-[10px] text-[#9a5b21]">
            Avg {stats.worst.avg.toFixed(1)} Mbps{" "}
            <span className="text-[#ef4444]">(-{stats.worst.vsBestPct.toFixed(0)}% drop)</span>
          </p>
        </div>
      </div>

      {/* Carrier optimization tip + device-tailored band-lock guidance */}
      <div className="mt-2.5 flex items-start gap-2 rounded-xl bg-[#142018] px-3 py-2">
        <span
          aria-hidden
          className="mt-0.5 grid h-4 w-4 shrink-0 place-items-center rounded-full bg-[#10b95a]/25 text-[9px] text-[#7ee2a8]"
        >
          💡
        </span>
        <p className="min-w-0 text-[10.5px] leading-relaxed text-[#d9efe2]">
          <span className="font-bold">Engineering tip:</span> {profile.tip}
        </p>
      </div>
    </section>
  );
}
