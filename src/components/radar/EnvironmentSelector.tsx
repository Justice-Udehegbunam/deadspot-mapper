"use client";

/* ------------------------------------------------------------------ */
/*  EnvironmentSelector — Step 2B mode picker                          */
/*                                                                     */
/*  Two large selection cards: Indoor scanning vs Outdoor GPS          */
/*  dead-spot mapping. `← Back` returns to the onboarding story.       */
/* ------------------------------------------------------------------ */

import {
  ChevronLeft,
  Home,
  MapPinned,
  Waves,
  LocateFixed,
} from "lucide-react";

export type RadarMode = "indoor" | "outdoor";

export interface EnvironmentSelectorProps {
  selected: RadarMode | null;
  onSelect: (mode: RadarMode) => void;
  onBack: () => void;
}

export function EnvironmentSelector({
  selected,
  onSelect,
  onBack,
}: EnvironmentSelectorProps) {
  return (
    <div className="flex-1 flex flex-col px-5 pb-6">
      {/* Back to the story screen */}
      <button
        onClick={onBack}
        className="absolute top-4 left-5 z-20 inline-flex items-center gap-1.5 rounded-full py-1 pl-1 pr-2.5 text-[13px] font-medium text-[#3f4642] hover:bg-black/5 hover:text-[#141715] active:scale-[0.98] transition"
      >
        <ChevronLeft size={18} strokeWidth={2.2} />
        Back
      </button>

      {/* Header */}
      <div className="pt-16 text-center px-3">
        <h1 className="text-xl font-bold text-[#141715] tracking-tight">
          Choose Your Mapping Environment
        </h1>
        <p className="text-[13px] text-[#787f7b] mt-1.5 leading-relaxed">
          Select how you want to scan for optimal network zones.
        </p>
      </div>

      {/* Mode cards */}
      <div className="mt-6 flex flex-col gap-3.5">
        {/* Indoor environment mode */}
        <button
          onClick={() => onSelect("indoor")}
          className={`bg-[#f7f9f8] hover:bg-[#eaf4ee] border rounded-[22px] p-5 transition text-left shadow-sm text-[#141715] ${
            selected === "indoor"
              ? "border-[#10b95a]/40 bg-[#eaf4ee]"
              : "border-transparent hover:border-[#10b95a]/40"
          }`}
        >
          <span className="flex items-start gap-3.5">
            <span className="grid place-items-center w-11 h-11 rounded-2xl bg-[#e3f4ea] text-[#0fb859] shrink-0">
              <Home size={20} strokeWidth={2.1} />
            </span>
            <span className="flex-1 min-w-0">
              <span className="block text-[15px] font-bold text-[#141715] tracking-tight">
                Scan Indoor Environment
              </span>
              <span className="block text-[12.5px] leading-relaxed text-[#787f7b] mt-1">
                Walk around your room, office, or home corners to find the sweet spot for your
                router or mobile hotspot.
              </span>
              <span className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-[#e3f4ea] px-2.5 py-1 text-[10.5px] font-medium text-[#0fb859]">
                <Waves size={12} strokeWidth={2.2} />
                Room Grid &amp; Signal Oscillator
              </span>
            </span>
          </span>
        </button>

        {/* Outdoor coverage mode */}
        <button
          onClick={() => onSelect("outdoor")}
          className={`bg-[#f7f9f8] hover:bg-[#eaf4ee] border rounded-[22px] p-5 transition text-left shadow-sm text-[#141715] ${
            selected === "outdoor"
              ? "border-[#10b95a]/40 bg-[#eaf4ee]"
              : "border-transparent hover:border-[#10b95a]/40"
          }`}
        >
          <span className="flex items-start gap-3.5">
            <span className="grid place-items-center w-11 h-11 rounded-2xl bg-[#fff7ed] text-[#ea580c] shrink-0">
              <MapPinned size={20} strokeWidth={2.1} />
            </span>
            <span className="flex-1 min-w-0">
              <span className="block text-[15px] font-bold text-[#141715] tracking-tight">
                Explore Outdoor Zones
              </span>
              <span className="block text-[12.5px] leading-relaxed text-[#787f7b] mt-1">
                Use live HTML5 GPS coordinates to map street-level dead zones and strong cell
                tower sectors around you.
              </span>
              <span className="mt-3 inline-flex items-center gap-1.5 rounded-full bg-[#fff7ed] px-2.5 py-1 text-[10.5px] font-medium text-[#ea580c]">
                <LocateFixed size={12} strokeWidth={2.2} />
                Live GPS &amp; Dead-Spot Logger
              </span>
            </span>
          </span>
        </button>
      </div>
    </div>
  );
}
