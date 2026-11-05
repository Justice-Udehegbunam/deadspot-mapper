"use client";

/* ------------------------------------------------------------------ */
/*  SimToolbar — development-only simulation controls                  */
/*                                                                     */
/*  Rendered only when NODE_ENV !== "production". Controls the         */
/*  SimWalk engine through the shared hook; never touches real probes. */
/* ------------------------------------------------------------------ */

import { useState } from "react";
import { Pause, Play, RotateCcw, Footprints, Zap, ChevronDown, ChevronUp } from "lucide-react";
import type { SimBias } from "@/lib/indoor/simulator";
import { QUALITY } from "@/lib/indoor/types";

export interface SimToolbarProps {
  paused: boolean;
  bias: SimBias;
  speed: number;
  onTogglePause: () => void;
  onReset: () => void;
  onStep: () => void;
  onBias: (b: SimBias) => void;
  onSpeed: (v: number) => void;
  onSudden: () => void;
}

const SPEEDS = [
  { label: "0.5×", v: 0.55 },
  { label: "1×", v: 1.1 },
  { label: "2×", v: 2.2 },
];

export function SimToolbar({
  paused, bias, speed, onTogglePause, onReset, onStep, onBias, onSpeed, onSudden,
}: SimToolbarProps) {
  const [open, setOpen] = useState(false);

  const chip = (active: boolean) =>
    `rounded-full px-2.5 py-1 text-[10.5px] font-semibold transition border ${
      active
        ? "bg-[#22c55e] text-[#0d141c] border-transparent"
        : "bg-[#16202c] text-[#aab8c7] border-[#26364a] hover:bg-[#1d2836]"
    }`;

  return (
    <div className="px-3 pb-1.5">
      <div className="rounded-2xl bg-[#111a24]/95 border border-[#f59e0b]/25 backdrop-blur-md overflow-hidden">
        <button
          onClick={() => setOpen((o) => !o)}
          className="w-full flex items-center justify-between px-3.5 py-2"
          aria-expanded={open}
        >
          <span className="flex items-center gap-2">
            <Zap size={13} className="text-[#f59e0b]" />
            <span className="text-[10.5px] font-bold uppercase tracking-wider text-[#f59e0b]">
              Simulation mode
            </span>
            <span className="text-[10px] text-[#8fa0b3]">dev only · click/drag grid to steer</span>
          </span>
          {open ? <ChevronDown size={14} className="text-[#8fa0b3]" /> : <ChevronUp size={14} className="text-[#8fa0b3]" />}
        </button>

        {open && (
          <div className="px-3 pb-2.5 flex flex-wrap items-center gap-1.5">
            <button onClick={onTogglePause} className={chip(paused)} aria-pressed={paused}>
              <span className="inline-flex items-center gap-1">
                {paused ? <Play size={10} /> : <Pause size={10} />}
                {paused ? "Resume" : "Pause"}
              </span>
            </button>
            <button onClick={onStep} className={chip(false)}>
              <span className="inline-flex items-center gap-1">
                <Footprints size={10} /> +1 Step
              </span>
            </button>
            <button onClick={onReset} className={chip(false)}>
              <span className="inline-flex items-center gap-1">
                <RotateCcw size={10} /> Reset
              </span>
            </button>

            <span className="mx-1 h-4 w-px bg-[#26364a]" aria-hidden />

            <button onClick={() => onBias("neutral")} className={chip(bias === "neutral")} aria-pressed={bias === "neutral"}>
              Normal
            </button>
            <button onClick={() => onBias("strong")} className={chip(bias === "strong")} aria-pressed={bias === "strong"}>
              Strong &gt;{QUALITY.strong}
            </button>
            <button onClick={() => onBias("weak")} className={chip(bias === "weak")} aria-pressed={bias === "weak"}>
              Weak &lt;{QUALITY.moderate}
            </button>
            <button onClick={onSudden} className={chip(false)}>
              Sudden change
            </button>

            <span className="mx-1 h-4 w-px bg-[#26364a]" aria-hidden />

            {SPEEDS.map((s) => (
              <button key={s.label} onClick={() => onSpeed(s.v)} className={chip(speed === s.v)} aria-pressed={speed === s.v}>
                {s.label}
              </button>
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
