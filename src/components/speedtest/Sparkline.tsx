"use client";

/* ------------------------------------------------------------------ */
/*  Sparkline — mini jagged green line + gradient area over 4 grid     */
/*  lines. Samples are 0..1 fractions drawn over the left ~30% track.  */
/* ------------------------------------------------------------------ */

import { useMemo } from "react";
import { buildSpark } from "@/lib/sparkline";

export interface SparklineProps {
  samples: number[];
  /** Unique gradient id so multiple sparklines don't collide. */
  gradientId: string;
}

export function Sparkline({ samples, gradientId }: SparklineProps) {
  const { area, line } = useMemo(() => buildSpark(samples), [samples]);

  return (
    <svg viewBox="0 0 140 48" className="w-full h-12 block" preserveAspectRatio="none">
      <line x1="0" y1="6" x2="140" y2="6" stroke="#ebeeec" strokeWidth="1" />
      <line x1="0" y1="19" x2="140" y2="19" stroke="#ebeeec" strokeWidth="1" />
      <line x1="0" y1="32" x2="140" y2="32" stroke="#ebeeec" strokeWidth="1" />
      <line x1="0" y1="45" x2="140" y2="45" stroke="#ebeeec" strokeWidth="1" />
      <defs>
        <linearGradient id={gradientId} x1="0" y1="0" x2="0" y2="1">
          <stop offset="0%" stopColor="rgba(18, 184, 92, 0.25)" />
          <stop offset="100%" stopColor="rgba(18, 184, 92, 0.0)" />
        </linearGradient>
      </defs>
      {area && <path d={area} fill={`url(#${gradientId})`} stroke="none" />}
      {line && (
        <path
          d={line}
          fill="none"
          stroke="#12b85c"
          strokeWidth="1.8"
          strokeLinejoin="round"
          strokeLinecap="round"
        />
      )}
    </svg>
  );
}
