"use client";

/* ------------------------------------------------------------------ */
/*  MenuDrawer — hamburger trigger (top-right) + slide-over navigation */
/*  drawer listing the app's three views. Self-contained open/close    */
/*  state; the active view is controlled by the parent via props.      */
/* ------------------------------------------------------------------ */

import { useEffect, useState } from "react";
import {
  Menu,
  X,
  Gauge,
  Radar,
  Building2,
  ChevronRight,
} from "lucide-react";

export type AppView = "speedometer" | "radar" | "isp";

const VIEWS: { id: AppView; icon: typeof Gauge; label: string; desc: string }[] = [
  {
    id: "speedometer",
    icon: Gauge,
    label: "Live Speedometer",
    desc: "Real-time download & upload needle",
  },
  {
    id: "radar",
    icon: Radar,
    label: "Gamified Sweet-Spot Radar",
    desc: "Find your router's strongest zone",
  },
  {
    id: "isp",
    icon: Building2,
    label: "ISP Intelligence Hub",
    desc: "MTN / Airtel / Glo comparisons",
  },
];

export interface MenuDrawerProps {
  /** Which view is currently active (highlighted in the drawer). */
  activeView: AppView;
  /** Fired when the user picks a view; the parent swaps the screen. */
  onSelect: (view: AppView) => void;
}

export function MenuDrawer({ activeView, onSelect }: MenuDrawerProps) {
  const [menuOpen, setMenuOpen] = useState(false);

  useEffect(() => {
    if (!menuOpen) return;
    const onKey = (e: KeyboardEvent) => e.key === "Escape" && setMenuOpen(false);
    window.addEventListener("keydown", onKey);
    return () => window.removeEventListener("keydown", onKey);
  }, [menuOpen]);

  return (
    <>
      {/* Hamburger */}
      <button
        aria-label="Open menu"
        onClick={() => setMenuOpen(true)}
        className="absolute top-4 right-5 z-[70] w-9 h-9 rounded-full bg-white/85 backdrop-blur-md shadow-sm flex items-center justify-center text-[#181b19] hover:bg-white active:bg-white/90 transition"
      >
        <Menu size={20} strokeWidth={2.2} />
      </button>

      {/* Slide-over drawer */}
      <div
        className={`absolute inset-0 z-[80] transition-opacity duration-300 ${
          menuOpen ? "opacity-100" : "opacity-0 pointer-events-none"
        }`}
      >
        <div
          className="absolute inset-0 bg-[#20251f]/25 backdrop-blur-[2px]"
          onClick={() => setMenuOpen(false)}
        />
        <div
          className={`absolute top-0 right-0 h-full w-[78%] max-w-[290px] bg-white/95 backdrop-blur-xl shadow-[-12px_0_40px_rgba(0,0,0,0.12)] rounded-l-[28px] flex flex-col transition-transform duration-300 ease-out ${
            menuOpen ? "translate-x-0" : "translate-x-full"
          }`}
        >
          <div className="flex items-center justify-between px-6 pt-6 pb-4">
            <span className="text-[15px] font-semibold text-[#181b19] tracking-tight">
              Speed Test
            </span>
            <button
              aria-label="Close menu"
              onClick={() => setMenuOpen(false)}
              className="p-1.5 -m-1.5 rounded-full text-[#6b736e] hover:bg-black/5 transition-colors"
            >
              <X size={20} strokeWidth={2.2} />
            </button>
          </div>

          <nav className="px-3.5 flex flex-col gap-1.5">
            {VIEWS.map(({ id, icon: Icon, label, desc }) => {
              const current = id === activeView;
              return (
                <button
                  key={id}
                  onClick={() => {
                    onSelect(id);
                    setMenuOpen(false);
                  }}
                  className={`flex items-center gap-3.5 text-left rounded-2xl px-3.5 py-3.5 transition-colors ${
                    current ? "bg-[#eaf2ec]" : "hover:bg-[#f3f6f3] active:bg-[#eef2ef]"
                  }`}
                >
                  <span
                    className={`grid place-items-center w-10 h-10 rounded-full shrink-0 ${
                      current
                        ? "bg-[#10b95a] text-white"
                        : "bg-[#eef1ee] text-[#3d4340]"
                    }`}
                  >
                    <Icon size={19} strokeWidth={2} />
                  </span>
                  <span className="flex-1 min-w-0">
                    <span className="text-[14.5px] font-semibold text-[#181b19] tracking-tight leading-tight">
                      {label}
                    </span>
                    <span className="block text-[12px] text-[#8e9591] mt-0.5 leading-snug">
                      {desc}
                    </span>
                  </span>
                  <ChevronRight size={16} className="text-[#b4bcb7] shrink-0" />
                </button>
              );
            })}
          </nav>

          <div className="mt-auto px-6 pb-7 text-[11.5px] text-[#a3aaa5] leading-relaxed">
            Network diagnostics refresh automatically while the app is open.
          </div>
        </div>
      </div>
    </>
  );
}
