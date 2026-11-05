"use client";

/* ------------------------------------------------------------------ */
/*  GaugeDial — the radial tick gauge, needle and numeric readout      */
/*                                                                     */
/*  Geometry: ~70 fine ticks across a 245° arc (open 115° gap at the   */
/*  bottom), white circular plate, soft green ambient glow along the   */
/*  needle tip, split `355` + `.79` readout in the lower opening.      */
/* ------------------------------------------------------------------ */

import { useMemo } from "react";

const CX = 140;
const CY = 140;
const TICK_INNER = 116;
const TICK_OUTER = 131;
const ARC_START = 237.5; // degrees, clockwise from 12 o'clock (bottom-left end)
const ARC_SPAN = 245; // open 115° gap at the bottom
const TICK_COUNT = 70; // ~68–72 fine ticks

function round2(n: number) {
  return Math.round(n * 100) / 100;
}

function polar(r: number, degFromTop: number) {
  const rad = (degFromTop * Math.PI) / 180;
  return {
    x: round2(CX + r * Math.sin(rad)),
    y: round2(CY - r * Math.cos(rad)),
  };
}

export interface GaugeDialProps {
  /** Needle position as a 0..1 fraction of the arc (rest state: 0.85). */
  arcFrac: number;
  /** Live Mbps shown in the big split readout. */
  gaugeSpeed: number;
  /** While the test is live: which ticks are lit (0..1); null = exact rest design. */
  emphFrac: number | null;
}

export function GaugeDial({ arcFrac, gaugeSpeed, emphFrac }: GaugeDialProps) {
  const ticks = useMemo(() => {
    return Array.from({ length: TICK_COUNT }, (_, i) => {
      const t = i / (TICK_COUNT - 1); // 0 = bottom-left end … 1 = bottom-right end
      const deg = ARC_START + ARC_SPAN * t;
      const a = polar(TICK_INNER, deg);
      const b = polar(TICK_OUTER, deg);

      let color = "#10b95a";
      if (i >= TICK_COUNT - 4) {
        color = "#c5ceca"; // final ~4 ticks past the needle: muted gray
      } else if (i < 8) {
        const alpha = 0.16 + (i / 7) * 0.84; // first ~8 ticks: pale mint fade-in
        color = `rgba(16, 185, 90, ${alpha.toFixed(3)})`;
      }

      return { x1: a.x, y1: a.y, x2: b.x, y2: b.y, color };
    });
  }, []);

  // Needle rotation: arc fraction 0 → ARC_START (bottom-left), 1 → ARC_START + ARC_SPAN
  const needleRotation = ARC_START + ARC_SPAN * Math.min(1, Math.max(0, arcFrac));

  const intPart = Math.floor(gaugeSpeed);
  const decPart = Math.min(99, Math.round((gaugeSpeed - intPart) * 100))
    .toString()
    .padStart(2, "0");

  return (
    <div className="relative w-[280px] h-[280px]">
      <svg viewBox="0 0 280 280" className="w-full h-full block">
        <defs>
          <linearGradient id="plateGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#ffffff" />
            <stop offset="100%" stopColor="#f9fbf9" />
          </linearGradient>
          <linearGradient id="needleGrad" x1="0" y1="0" x2="0" y2="1">
            <stop offset="0%" stopColor="#0aae53" />
            <stop offset="100%" stopColor="#0aae53" />
          </linearGradient>
        </defs>

        {/* Outer tick arc */}
        <g>
          {ticks.map((t, i) => (
            <line
              key={i}
              x1={t.x1}
              y1={t.y1}
              x2={t.x2}
              y2={t.y2}
              stroke={t.color}
              strokeWidth={2}
              strokeLinecap="round"
              opacity={
                emphFrac === null
                  ? 1
                  : i <= Math.round(emphFrac * (TICK_COUNT - 1))
                    ? 1
                    : 0.28
              }
            />
          ))}
        </g>

        {/* Inner white circular plate with double ring + ambient shadow */}
        <circle
          cx={CX}
          cy={CY}
          r={104}
          fill="url(#plateGrad)"
          style={{
            filter: "drop-shadow(0 14px 30px rgba(60, 90, 70, 0.10)) drop-shadow(0 3px 8px rgba(60, 90, 70, 0.06))",
          }}
        />
        <circle cx={CX} cy={CY} r={104} fill="none" stroke="#eef3ee" strokeWidth={1.4} />
        <circle cx={CX} cy={CY} r={97} fill="none" stroke="#f3f6f3" strokeWidth={1.2} />

        {/* Needle group (rotates) */}
        <g
          style={{
            transform: `rotate(${needleRotation}deg)`,
            transformOrigin: `${CX}px ${CY}px`,
            transition: "transform 120ms linear",
          }}
        >
          {/* Soft green ambient glow along the needle tip's inner edge */}
          <circle
            cx={CX}
            cy={CY - 92}
            r={32}
            fill="rgba(16, 185, 90, 0.28)"
            style={{ filter: "blur(16px)" }}
          />

          {/* Counterweight tail + tapered pointer */}
          <path
            d={`M ${CX - 0.7} ${CY - 126} L ${CX + 0.7} ${CY - 126} L ${CX + 3.2} ${
              CY - 20
            } L ${CX + 3.4} ${CY + 9} L ${CX + 1.9} ${CY + 18} L ${CX - 1.9} ${CY + 18} L ${
              CX - 3.4
            } ${CY + 9} L ${CX - 3.2} ${CY - 20} Z`}
            fill="#0aae53"
            stroke="#0aae53"
            strokeWidth={1}
            strokeLinejoin="round"
          />

          {/* Pivot: green ring + white inner dot */}
          <circle cx={CX} cy={CY} r={6.8} fill="#0aae53" />
          <circle cx={CX} cy={CY} r={6.8} fill="none" stroke="#ffffff" strokeWidth={1.4} strokeOpacity={0.55} />
          <circle cx={CX} cy={CY} r={2.6} fill="#ffffff" />
        </g>
      </svg>

      {/* Numeric readout inside the lower arc opening */}
      <div className="absolute inset-x-0 top-[172px] text-center select-none">
        <div className="flex items-baseline justify-center">
          <span className="text-[44px] leading-none font-bold text-[#141715] tracking-tight tabular-nums">
            {intPart}
          </span>
          <span className="text-[24px] leading-none font-bold text-[#141715] tabular-nums">
            .{decPart}
          </span>
        </div>
        <div className="text-[13px] font-medium text-[#4a504d] mt-1.5">Mbps</div>
      </div>
    </div>
  );
}
