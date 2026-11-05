"use client";

/* ------------------------------------------------------------------ */
/*  IndoorSetup — Stage 1: indoor scan setup (light mode)              */
/* ------------------------------------------------------------------ */

import { ArrowRight, ChevronLeft, Compass, MapPin, Wifi } from "lucide-react";

export function IndoorSetup({
  onStart,
  onBack,
}: {
  onStart: () => void;
  onBack: () => void;
}) {
  const cards = [
    {
      icon: Wifi,
      title: "Live Walk-Mapping",
      desc: "Walk around your space and collect real network measurements.",
    },
    {
      icon: MapPin,
      title: "Tag Landmarks",
      desc: "Mark windows, desks, doors and other key locations.",
    },
    {
      icon: Compass,
      title: "Get Recommendations",
      desc: "Find the best spots for stronger, faster connections.",
    },
  ];

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-[#f4f7f5] text-[#141715]">
      {/* Header */}
      <div className="flex items-center justify-between px-5 pt-4">
        <button
          aria-label="Back to environment selection"
          onClick={onBack}
          className="w-9 h-9 rounded-full bg-white border border-[#dfe7e2] grid place-items-center text-[#3d4340] shadow-sm hover:bg-[#f3f6f3] transition"
        >
          <ChevronLeft size={17} strokeWidth={2.2} />
        </button>
        <span className="text-[12px] font-semibold text-[#8e9591]">Help</span>
      </div>

      <div className="px-6 mt-4">
        <h1 className="text-[26px] font-bold tracking-tight leading-[1.15]">
          Indoor
          <br />
          Environment
        </h1>
        <p className="mt-2 text-[13px] leading-relaxed text-[#787f7b] max-w-[270px]">
          Map your space and find the best network spots.
        </p>
      </div>

      {/* Feature cards */}
      <div className="px-5 mt-5 space-y-3">
        {cards.map(({ icon: Icon, title, desc }) => (
          <div
            key={title}
            className="bg-white rounded-2xl p-4 shadow-sm flex items-start gap-3.5 border border-[#eef2ef]"
          >
            <span className="grid place-items-center w-10 h-10 rounded-xl bg-[#eaf2ec] text-[#0fb859] shrink-0">
              <Icon size={18} strokeWidth={2.1} />
            </span>
            <span className="min-w-0">
              <span className="block text-[13.5px] font-bold text-[#141715] tracking-tight">{title}</span>
              <span className="block text-[11.5px] leading-relaxed text-[#787f7b] mt-0.5">{desc}</span>
            </span>
          </div>
        ))}
      </div>

      {/* CTA */}
      <div className="mt-auto px-5 pb-7">
        <button
          onClick={onStart}
          className="w-full rounded-full bg-[#bef264] text-[#14210f] text-[14px] font-bold py-3.5 shadow-[0_8px_24px_rgba(190,242,100,0.35)] hover:brightness-105 active:scale-[0.99] transition flex items-center justify-center gap-2"
        >
          Start Indoor Scan
          <ArrowRight size={16} strokeWidth={2.4} />
        </button>
        <p className="mt-2.5 text-center text-[10.5px] text-[#a3aaa5]">
          You&apos;ll calibrate your device sensors before mapping begins.
        </p>
      </div>
    </div>
  );
}
