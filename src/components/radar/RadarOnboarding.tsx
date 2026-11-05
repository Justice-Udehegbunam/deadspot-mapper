"use client";

/* ------------------------------------------------------------------ */
/*  RadarOnboarding — Step 2A story screen                             */
/*                                                                     */
/*  Full-bleed split-section architecture: upper stage is a            */
/*  photographic backdrop (sunlit workspace) with the glassmorphic     */
/*  signal-radar card floating over it like AR signal mapping; the     */
/*  lower section is an elevated bottom sheet (rounded top, handle     */
/*  pill) holding eyebrow, cycling headline, subtitle and the CTA.     */
/* ------------------------------------------------------------------ */

import { useEffect, useState } from "react";
import { Wifi, MapPin, Signal, ChevronRight, ChevronsRight } from "lucide-react";

const FOCAL_WORDS = ["Spots", "Zones", "Signals"];
const WORD_INTERVAL_MS = 2200;

const HERO_PHOTO =
  "https://images.unsplash.com/photo-1600585154340-be6161a56a0c?auto=format&fit=crop&w=900&q=85";

type NodeAccent = {
  icon: typeof Wifi;
  pos: string; // edge anchor classes (upper/side edges only)
  delay: number;
  bg: string;
  ring: string;
  glow: string;
};

const NODES: NodeAccent[] = [
  // Green Wifi circle — top-left edge
  {
    icon: Wifi,
    pos: "-top-4 left-4",
    delay: 300,
    bg: "bg-[#10b95a]",
    ring: "ring-[#10b95a]/20",
    glow: "shadow-[0_0_18px_rgba(16,185,90,0.45)]",
  },
  // Orange MapPin circle — middle-right edge
  {
    icon: MapPin,
    pos: "top-[30%] -right-4",
    delay: 400,
    bg: "bg-[#f97316]",
    ring: "ring-[#f97316]/20",
    glow: "shadow-[0_0_18px_rgba(249,115,22,0.45)]",
  },
  // Blue Signal circle — bottom-left/middle-left (never below the card)
  {
    icon: Signal,
    pos: "bottom-12 -left-4",
    delay: 500,
    bg: "bg-[#0ea5e9]",
    ring: "ring-[#0ea5e9]/20",
    glow: "shadow-[0_0_18px_rgba(14,165,233,0.45)]",
  },
];

/* Curved dashed connectors radiating outward behind the card, in the
   card's 272×235 coordinate space (card is the anchor). */
const CONNECTORS = [
  "M 34 2 Q 40 10, 58 18", // wifi node → card top edge
  "M 270 88 Q 262 92, 248 96", // map-pin node → card right edge
  "M 2 169 Q 10 172, 22 176", // signal node → card left edge
];

/* Concentric pulsing rings radiating from the Window Sweet Spot. */
const RINGS = [10, 20, 30];

export function RadarOnboarding({ onStarted }: { onStarted: () => void }) {
  /* Single-word rendering: only the active word ever exists in the DOM
     (key remount + slide-up). Two words can never overlap. */
  const [wordIndex, setWordIndex] = useState(0);

  useEffect(() => {
    const t = setInterval(
      () => setWordIndex((i) => (i + 1) % FOCAL_WORDS.length),
      WORD_INTERVAL_MS
    );
    return () => clearInterval(t);
  }, []);

  return (
    <div className="h-svh sm:h-[820px] w-full flex flex-col justify-between overflow-hidden">
      {/* ================= Hero: full-bleed photographic stage (EXPANDS) ================= */}
      <div className="relative flex-[1.35] overflow-hidden">
        {/* Sunlit workspace backdrop */}
        <div
          className="absolute inset-0 bg-cover bg-center animate-[np-fade_900ms_ease-out_both]"
          style={{ backgroundImage: `url('${HERO_PHOTO}')` }}
          aria-hidden
        />
        {/* Soft gradient melt into the bottom sheet */}
        <div className="absolute inset-0 bg-gradient-to-b from-black/10 via-transparent to-[#f7f9f8]" />

        {/* Glassmorphic brand badge (hamburger stays top-right via MenuDrawer) */}
        <div className="absolute top-4 left-5 z-30 inline-flex items-center gap-2 bg-white/80 backdrop-blur-md px-3 py-1.5 rounded-full shadow-sm">
          <span className="h-2 w-2 rounded-full bg-[#10b95a]" />
          <span className="text-[11px] font-semibold text-[#141715] tracking-tight">
            NetPulse
          </span>
        </div>

        {/* AR signal-mapping composition over the photo */}
        <div className="absolute inset-0 flex items-center justify-center">
          <div className="relative z-10 w-[86%] max-w-[310px] aspect-[1.15/1] animate-[np-enter-up_700ms_cubic-bezier(.2,.7,.3,1)_both]">
            {/* Dashed connectors radiating outward (behind the card) */}
            <svg
              className="absolute inset-0 w-full h-full overflow-visible"
              viewBox="0 0 272 235"
              fill="none"
              preserveAspectRatio="none"
            >
              {CONNECTORS.map((d, i) => (
                <path
                  key={i}
                  d={d}
                  stroke="#94a3b8"
                  strokeDasharray="4 4"
                  strokeWidth={1.5}
                  strokeLinecap="round"
                  opacity={0.8}
                  className="animate-[np-fade_900ms_ease-out_both]"
                  style={{ animationDelay: `${420 + i * 90}ms` }}
                />
              ))}
            </svg>

            {/* ---- Glassmorphic radar & window sweet-spot card (fills the anchor box) ---- */}
            <div className="w-full h-full bg-white/90 backdrop-blur-md border border-white/80 shadow-[0_16px_40px_rgba(0,0,0,0.14)] rounded-[26px] p-3.5 relative flex flex-col justify-between animate-[np-float_8s_ease-in-out_1.4s_infinite]">
              <svg viewBox="0 0 222 148" className="w-full h-auto block rounded-2xl">
                <defs>
                  <radialGradient id="npRadarEmerald" cx="50%" cy="50%" r="50%">
                    <stop offset="0%" stopColor="rgba(16,185,90,0.4)" />
                    <stop offset="100%" stopColor="rgba(16,185,90,0)" />
                  </radialGradient>
                  <radialGradient id="npRadarAmber" cx="50%" cy="50%" r="50%">
                    <stop offset="0%" stopColor="rgba(249,115,22,0.35)" />
                    <stop offset="100%" stopColor="rgba(249,115,22,0)" />
                  </radialGradient>
                </defs>
                {/* warm cream room/street base */}
                <rect x="0" y="0" width="222" height="148" rx="16" fill="#f4f1ea" />
                {/* slate street grid */}
                <path
                  d="M 0 100 L 222 100"
                  stroke="#dcdfe4"
                  strokeWidth="4"
                  strokeLinecap="round"
                />
                <path
                  d="M 44 0 L 44 148"
                  stroke="#dcdfe4"
                  strokeWidth="3.5"
                  strokeLinecap="round"
                />
                <path d="M 0 46 L 222 46" stroke="#dcdfe4" strokeWidth="3" strokeLinecap="round" />
                <path
                  d="M 112 100 L 112 148"
                  stroke="#dcdfe4"
                  strokeWidth="3"
                  strokeLinecap="round"
                />
                {/* dark slate building footprints */}
                <rect x="8" y="10" width="22" height="14" rx="2" fill="#64748b" />
                <rect x="58" y="12" width="26" height="16" rx="2" fill="#475569" />
                <rect x="10" y="58" width="18" height="12" rx="2" fill="#94a3b8" />
                <rect x="128" y="112" width="26" height="14" rx="2" fill="#475569" />
                <rect x="170" y="112" width="20" height="12" rx="2" fill="#64748b" />
                {/* window corner (top-right) — the sweet spot origin */}
                <rect
                  x="146"
                  y="12"
                  width="52"
                  height="44"
                  rx="6"
                  fill="#e0f2fe"
                  stroke="#334155"
                  strokeWidth="2"
                />
                <path d="M 172 12 L 172 56" stroke="#334155" strokeWidth="2" />
                {/* warm amber dead-zone indicator (opposite corner) */}
                <ellipse
                  cx="28"
                  cy="122"
                  rx="26"
                  ry="18"
                  fill="url(#npRadarAmber)"
                  className="animate-[np-heat_3.5s_ease-in-out_infinite]"
                  style={{ transformBox: "fill-box", transformOrigin: "center" }}
                />
                <circle cx="28" cy="122" r="3.5" fill="#f97316" />
                {/* emerald sweet-spot glow + concentric pulsing rings */}
                <ellipse cx="172" cy="56" rx="32" ry="24" fill="url(#npRadarEmerald)" />
                {RINGS.map((r, i) => (
                  <circle
                    key={r}
                    cx="172"
                    cy="56"
                    r={r}
                    fill="none"
                    stroke="#10b95a"
                    strokeWidth="2"
                    strokeLinecap="round"
                    opacity={0.55 - i * 0.13}
                    className="animate-[np-ring_2.6s_ease-out_infinite]"
                    style={{
                      transformBox: "fill-box",
                      transformOrigin: "center",
                      animationDelay: `${i * 0.55}s`,
                    }}
                  />
                ))}
                <circle cx="172" cy="56" r="4" fill="#10b95a" stroke="#ffffff" strokeWidth="2" />
                {/* scan route from dead zone to sweet spot */}
                <path
                  d="M 28 122 Q 90 118 160 70"
                  stroke="#475569"
                  strokeWidth="1.8"
                  strokeDasharray="4 3"
                  strokeLinecap="round"
                  fill="none"
                />
              </svg>

              {/* dark-slate telemetry bar — fully unobstructed */}
              <div className="bg-[#181b19] text-white text-[11px] font-medium px-3 py-1.5 rounded-xl flex items-center justify-between">
                <span className="flex items-center gap-1">
                  <span aria-hidden>📍</span>
                  Window Corner
                </span>
                <span className="text-[#4ade80] font-semibold">98% Optimal</span>
              </div>
            </div>

            {/* ---- Waving telemetry pills (side edges, clear of the bar) ---- */}
            <span className="absolute -top-3.5 right-3 z-20 animate-[np-float_7s_ease-in-out_2s_infinite]">
              <span className="px-3 py-1.5 rounded-full bg-white/95 border border-white/80 flex items-center gap-1.5 text-[11px] font-semibold text-slate-800 shadow-md whitespace-nowrap backdrop-blur-md">
                <span aria-hidden>🗺️</span>
                6.52° N, Lagos
              </span>
            </span>

            <span className="absolute -left-4 top-[42%] z-20 animate-[np-float_7s_ease-in-out_2.6s_infinite]">
              <span className="px-3 py-1.5 rounded-full bg-[#181b19] text-white flex items-center gap-1.5 text-[11px] font-semibold shadow-lg whitespace-nowrap">
                <span className="text-[#10b95a] font-bold">+48%</span>
                4G/5G Boost
              </span>
            </span>

            {/* ---- Three orbiting icon badges (upper/side edges ONLY) ---- */}
            {NODES.map(({ icon: Icon, pos, delay, bg, ring, glow }) => (
              <span
                key={delay}
                style={{ animationDelay: `${delay}ms` }}
                className={`absolute z-20 ${pos} grid place-items-center w-9 h-9 rounded-full text-white ring-4 ${bg} ${ring} ${glow} animate-[np-float_6s_ease-in-out_1.2s_infinite]`}
              >
                <Icon size={15} strokeWidth={2.2} />
              </span>
            ))}
          </div>
        </div>
      </div>

      {/* ================= Elevated bottom sheet (LOCKED 40%–44%) ================= */}
      <div className="h-[42%] min-h-[295px] max-h-[390px] shrink-0 -mt-6 rounded-t-[32px] bg-gradient-to-b from-[#ffffff] via-[#f7f9f8] to-[#eef3ef] px-6 pt-5 pb-6 flex flex-col justify-between relative z-20 shadow-[0_-10px_30px_rgba(0,0,0,0.06)]">
        <div>
          {/* decorative sheet handle */}
          <div className="w-10 h-1 rounded-full bg-neutral-200 mx-auto mb-4" />

          <div className="space-y-2.5 flex flex-col items-center">
            {/* Eyebrow pill */}
            <div className="inline-flex items-center px-3.5 py-1 rounded-full bg-[#eef3ef] text-[#4a504d] border border-[#dce5df] text-[11px] font-medium shadow-sm">
              Scan • Locate • Optimize
            </div>

            {/* Line 1: main focal line with inline animated word */}
            <h1 className="text-[24px] leading-tight font-bold tracking-tight text-[#141715] flex items-center justify-center gap-2">
              <span>Find best</span>
              <span className="inline-flex items-center justify-center min-w-[104px] h-[34px] px-2 rounded-xl bg-[#dff3e7] text-[#0b9e4b] overflow-hidden">
                <span
                  key={wordIndex}
                  className="inline-block animate-[fadeSlideUp_0.32s_ease-out]"
                >
                  {FOCAL_WORDS[wordIndex]}
                </span>
              </span>
            </h1>

            {/* Line 2: smaller supporting headline text */}
            <p className="text-[18px] leading-snug font-semibold text-[#373d3a] text-center">
              for your particular network
            </p>

            {/* Compact subtitle paragraph */}
            <p className="text-[12px] leading-relaxed text-[#787f7b] max-w-[265px] mx-auto text-center">
              Pinpoint the strongest signal corners indoors or map outdoor coverage dead zones in
              real time.
            </p>
          </div>
        </div>

        {/* CTA anchored at the base of the sheet */}
        <button
          onClick={onStarted}
          className="w-full p-2 rounded-full bg-gradient-to-r from-[#e2f2e8] via-[#edf5f0] to-[#e4efe8] hover:brightness-98 active:scale-[0.99] transition flex items-center justify-between shadow-sm mt-5"
        >
          <span className="w-11 h-11 rounded-full bg-[#10b95a] text-white flex items-center justify-center shadow-md">
            <ChevronRight size={20} strokeWidth={2.4} />
          </span>
          <span className="text-[15px] font-semibold text-[#181b19]">Let&apos;s get started</span>
          <ChevronsRight className="w-4 h-4 text-[#4a504d] mr-3" />
        </button>
      </div>
    </div>
  );
}
