"use client";

/* ------------------------------------------------------------------ */
/*  LandmarkSheet — Screen E: tag / edit / remove landmarks            */
/*                                                                     */
/*  Categories are USER-SELECTED; the app never claims to have         */
/*  recognized a physical object. Coordinates stay in meters.          */
/* ------------------------------------------------------------------ */

import { useState } from "react";
import { Crosshair, X } from "lucide-react";
import {
  LANDMARK_META,
  LANDMARK_ORDER,
  type Landmark,
  type LandmarkCategory,
} from "@/lib/indoor/types";

export interface LandmarkSheetProps {
  mode:
    | { kind: "create"; x: number; y: number; hint?: string | null }
    | { kind: "edit"; landmark: Landmark };
  onSubmit: (category: LandmarkCategory, label: string) => void;
  onRemove?: (id: string) => void;
  onClose: () => void;
  /** Switch to the map-picking flow (snap to an older recorded dot). */
  onPickOnMap?: () => void;
}

export function LandmarkSheet({ mode, onSubmit, onRemove, onClose, onPickOnMap }: LandmarkSheetProps) {
  // Parent remounts this component with a `key` per target, so the initial
  // state below already reflects the current mode.
  const initial = mode.kind === "edit" ? mode.landmark : null;
  const [category, setCategory] = useState<LandmarkCategory>(initial?.category ?? "window");
  const [label, setLabel] = useState(initial?.label ?? "");

  const pt = mode.kind === "create" ? { x: mode.x, y: mode.y } : { x: mode.landmark.x, y: mode.landmark.y };

  return (
    <div className="absolute inset-x-0 bottom-0 z-40">
      <div className="bg-[#111a24]/95 backdrop-blur-md border-t border-[#26364a] rounded-t-[24px] px-5 pt-4 pb-6 shadow-[0_-12px_30px_rgba(0,0,0,0.35)] animate-[np-enter-up_320ms_cubic-bezier(.2,.7,.3,1)_both]">
        <div className="flex items-center justify-between">
          <div>
            <h3 className="text-[15px] font-bold text-white tracking-tight">
              {mode.kind === "edit" ? "Edit landmark" : "Tag this location"}
            </h3>
            <p className="text-[11.5px] text-[#8fa0b3] mt-0.5">
              {mode.kind === "edit" ? "Update or remove this landmark." : "What is at this spot?"}
            </p>
          </div>
          <button
            aria-label="Close landmark editor"
            onClick={onClose}
            className="w-8 h-8 rounded-full grid place-items-center text-[#8fa0b3] hover:bg-white/10 transition"
          >
            <X size={17} />
          </button>
        </div>

        <div className="mt-2 flex items-center gap-2">
          <div className="inline-flex items-center gap-1.5 rounded-full bg-[#16202c] px-2.5 py-1">
            <span className="h-1.5 w-1.5 rounded-full bg-[#22c55e]" />
            <span className="text-[10.5px] font-medium text-[#aab8c7] tabular-nums">
              {pt.x.toFixed(1)} m, {pt.y.toFixed(1)} m
            </span>
          </div>
          {mode.kind === "create" && onPickOnMap && (
            <button
              onClick={onPickOnMap}
              className="inline-flex items-center gap-1 rounded-full border border-[#26364a] bg-[#1d2836] px-2.5 py-1 text-[10.5px] font-semibold text-[#cdd8e3] hover:border-[#22c55e]/50 hover:text-white transition"
            >
              <Crosshair size={11} />
              Pick on map
            </button>
          )}
        </div>

        {mode.kind === "create" && mode.hint && (
          <p className="mt-2 text-[11px] text-[#eab308]">{mode.hint}</p>
        )}

        {/* Category chips */}
        <div className="mt-3 grid grid-cols-3 gap-2">
          {LANDMARK_ORDER.map((c) => {
            const meta = LANDMARK_META[c];
            const active = category === c;
            return (
              <button
                key={c}
                onClick={() => setCategory(c)}
                aria-pressed={active}
                className={`flex items-center gap-1.5 rounded-xl px-2.5 py-2 text-[11.5px] font-medium transition ${
                  active
                    ? "bg-[#22c55e] text-[#0d141c] shadow-[0_0_14px_rgba(34,197,94,0.35)]"
                    : "bg-[#16202c] text-[#cdd8e3] hover:bg-[#1d2836] border border-[#26364a]"
                }`}
              >
                <span aria-hidden>{meta.emoji}</span>
                {meta.label}
              </button>
            );
          })}
        </div>

        {/* Optional custom label */}
        <input
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          maxLength={24}
          placeholder={`Custom label (optional) — e.g. “${LANDMARK_META[category].label}”`}
          aria-label="Custom landmark label"
          className="mt-2.5 w-full rounded-xl bg-[#16202c] border border-[#26364a] px-3 py-2.5 text-[12.5px] text-white placeholder:text-[#5d6f82] focus:outline-none focus:border-[#22c55e]/60"
        />

        <div className="mt-3.5 flex gap-2.5">
          {mode.kind === "edit" && onRemove && (
            <button
              onClick={() => onRemove(mode.landmark.id)}
              className="rounded-full px-4 py-2.5 text-[12.5px] font-semibold text-[#f87171] bg-[#ef4444]/10 border border-[#ef4444]/30 hover:bg-[#ef4444]/20 transition"
            >
              Remove
            </button>
          )}
          <button
            onClick={() => onSubmit(category, label)}
            className="flex-1 rounded-full bg-[#bef264] text-[#14210f] text-[13px] font-bold py-2.5 shadow-[0_0_18px_rgba(190,242,100,0.25)] hover:brightness-105 active:scale-[0.99] transition"
          >
            {mode.kind === "edit" ? "Save changes" : "Drop landmark pin"}
          </button>
        </div>
      </div>
    </div>
  );
}
