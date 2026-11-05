"use client";

/* ------------------------------------------------------------------ */
/*  GuidanceOverlay — Screen G: directional guidance toward the        */
/*  strongest RECORDED location.                                       */
/*                                                                     */
/*  The dial only renders when the device heading is genuinely known;  */
/*  otherwise the card degrades to the non-directional wording.        */
/*  Improvement % is computed from the compared measurements and the   */
/*  metric is always named.                                            */
/* ------------------------------------------------------------------ */

import { X } from "lucide-react";
import { bearingText, headingText, type GuidanceInfo } from "@/lib/indoor/signal";

export function GuidanceOverlay({
  guidance,
  onClose,
  onSeeResults,
  canSeeResults,
}: {
  guidance: GuidanceInfo;
  onClose: () => void;
  onSeeResults: () => void;
  canSeeResults: boolean;
}) {
  const dialDeg = guidance.turnDeg != null ? Math.abs(guidance.turnDeg) : null;
  const dir = guidance.turnDeg != null && guidance.turnDeg < 0 ? "left" : "right";
  // Dial arrow rotation: 0° = straight up (ahead).
  const needleRotation = dialDeg != null ? (dir === "right" ? dialDeg : -dialDeg) : 0;

  return (
    <div className="absolute inset-0 z-50 flex items-center justify-center px-6 bg-[#0d141c]/70 backdrop-blur-sm animate-[np-fade_250ms_ease-out_both]">
      <div className="w-full max-w-[320px] bg-[#111a24] border border-[#26364a] rounded-[28px] p-6 text-center shadow-[0_24px_60px_rgba(0,0,0,0.5)] animate-[np-enter-up_380ms_cubic-bezier(.2,.7,.3,1)_both]">
        <div className="flex justify-end -mb-2">
          <button
            aria-label="Close guidance"
            onClick={onClose}
            className="w-8 h-8 rounded-full grid place-items-center text-[#8fa0b3] hover:bg-white/10 transition"
          >
            <X size={17} />
          </button>
        </div>

        {/* Compass dial with directional arrow */}
        <div className="relative mx-auto my-3 w-40 h-40">
          <svg viewBox="0 0 160 160" className="w-full h-full">
            <circle cx="80" cy="80" r="74" fill="none" stroke="#1e293b" strokeWidth="2" />
            <circle cx="80" cy="80" r="58" fill="none" stroke="#1a2531" strokeWidth="1.5" />
            {Array.from({ length: 36 }).map((_, i) => {
              const a = (i * 10 * Math.PI) / 180;
              const major = i % 9 === 0;
              const r1 = major ? 62 : 68;
              return (
                <line
                  key={i}
                  x1={80 + Math.sin(a) * r1}
                  y1={80 - Math.cos(a) * r1}
                  x2={80 + Math.sin(a) * 72}
                  y2={80 - Math.cos(a) * 72}
                  stroke={major ? "#33475e" : "#1e293b"}
                  strokeWidth={major ? 2 : 1}
                />
              );
            })}
            {/* glowing arrow rotated to the suggested turn */}
            <g
              transform={`rotate(${needleRotation} 80 80)`}
              className="animate-[np-float_4s_ease-in-out_infinite]"
              style={{ transformOrigin: "80px 80px" }}
            >
              <path d="M 80 28 L 96 84 L 80 74 L 64 84 Z" fill="#22c55e" opacity={0.9} />
              <path d="M 80 28 L 96 84 L 80 74 L 64 84 Z" fill="none" stroke="#bef264" strokeWidth="1.5" opacity={0.7} />
            </g>
            <circle cx="80" cy="80" r="5" fill="#bef264" />
          </svg>
        </div>

        {dialDeg != null && (
          <div className="text-[26px] font-bold text-white tabular-nums">{dialDeg}°</div>
        )}

        <h2 className="mt-1.5 text-[17px] font-bold text-white leading-snug tracking-tight">
          {headingText(guidance)}
        </h2>
        <p className="text-[12px] text-[#8fa0b3] mt-1">{bearingText(guidance)}</p>

        {/* Comparison card — computed from comparable measurements */}
        <div className="mt-4 rounded-2xl bg-[#16202c] border border-[#26364a] px-4 py-3 text-left">
          <div className="flex items-center justify-between">
            <span className="text-[11px] font-medium text-[#8fa0b3]">
              {guidance.improvementPct != null ? "Expected improvement" : "Signal at target"}
            </span>
            <span className="text-[11px] font-medium text-[#8fa0b3]">{guidance.metricLabel}</span>
          </div>
          <div className="mt-1 flex items-end justify-between gap-3">
            <span className="text-[24px] font-bold text-[#bef264] leading-none tabular-nums">
              {guidance.improvementPct != null
                ? `+${guidance.improvementPct.toFixed(0)}%`
                : `${guidance.targetMbps.toFixed(1)}`}
            </span>
            <span className="flex items-center gap-1.5">
              {/* mini signal bars */}
              <span className="flex items-end gap-[2px]" aria-hidden>
                {[5, 8, 11, 14].map((h, i) => (
                  <span
                    key={i}
                    className="w-[3px] rounded-sm"
                    style={{
                      height: h,
                      backgroundColor:
                        guidance.targetMbps > 15 ? "#22c55e" : guidance.targetMbps >= 5 ? "#eab308" : "#ef4444",
                      opacity: 0.55 + i * 0.15,
                    }}
                  />
                ))}
              </span>
              <span className="text-[14px] font-bold text-white tabular-nums">
                {guidance.targetMbps.toFixed(1)} Mbps
              </span>
            </span>
          </div>
          {guidance.currentMbps != null && (
            <p className="mt-1.5 text-[10.5px] text-[#5d6f82]">
              vs {guidance.currentMbps.toFixed(1)} Mbps where you are · distance {guidance.distanceM.toFixed(1)} m
              {guidance.turnDeg == null && " (direction unavailable — heading unknown)"}
            </p>
          )}
        </div>

        <p className="mt-2.5 text-[10px] leading-relaxed text-[#5d6f82]">
          Based on your recorded measurements. Actual signal may vary as conditions change.
        </p>

        <button
          onClick={onClose}
          className="mt-4 w-full rounded-full bg-[#bef264] text-[#14210f] text-[13.5px] font-bold py-3 shadow-[0_0_18px_rgba(190,242,100,0.25)] hover:brightness-105 active:scale-[0.99] transition"
        >
          Got it
        </button>
        {canSeeResults && (
          <button
            onClick={onSeeResults}
            className="mt-2 text-[12px] font-semibold text-[#8fa0b3] hover:text-white transition"
          >
            View scan results →
          </button>
        )}
      </div>
    </div>
  );
}
