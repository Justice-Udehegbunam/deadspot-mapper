"use client";

/* ------------------------------------------------------------------ */
/*  IndoorSetup — Stage 1: indoor scan setup (light mode)              */
/*  Includes the Saved Scans drawer: open a saved snapshot read-only,   */
/*  or delete it (map + its weak-zone ledger events).                  */
/* ------------------------------------------------------------------ */

import { useEffect, useState } from "react";
import {
  ArrowRight,
  ChevronDown,
  ChevronLeft,
  CircleHelp,
  Compass,
  Crosshair,
  Footprints,
  LockKeyhole,
  MapPin,
  Trash2,
  Wifi,
  X,
} from "lucide-react";
import {
  deleteSavedIndoorMap,
  loadSavedIndoorMaps,
  type SavedIndoorMap,
} from "@/lib/indoor/savedMaps";

export function IndoorSetup({
  onStart,
  onBack,
  onOpenSaved,
}: {
  onStart: () => void;
  onBack: () => void;
  onOpenSaved: (id: string) => void;
}) {
  const [saved, setSaved] = useState<SavedIndoorMap[]>([]);
  const [drawerOpen, setDrawerOpen] = useState(true);
  const [helpOpen, setHelpOpen] = useState(false);

  // Storage is external — read it after mount from a microtask so the
  // first render stays deterministic (same pattern as the other stages).
  useEffect(() => {
    let alive = true;
    void Promise.resolve().then(() => {
      if (alive) setSaved(loadSavedIndoorMaps());
    });
    return () => {
      alive = false;
    };
  }, []);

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
    <div className="relative flex-1 min-h-0 flex flex-col bg-[#f4f7f5] text-[#141715]">
      {/* Header */}
      <div className="flex items-center justify-between px-5 pr-16 pt-4">
        <button
          aria-label="Back to environment selection"
          onClick={onBack}
          className="w-9 h-9 rounded-full bg-white border border-[#dfe7e2] grid place-items-center text-[#3d4340] shadow-sm hover:bg-[#f3f6f3] transition"
        >
          <ChevronLeft size={17} strokeWidth={2.2} />
        </button>
        <button
          onClick={() => setHelpOpen(true)}
          className="flex items-center gap-1.5 rounded-full bg-white border border-[#dfe7e2] px-2.5 py-1.5 text-[12px] font-semibold text-[#3d4340] shadow-sm hover:bg-[#f3f6f3] transition"
        >
          <CircleHelp size={13} strokeWidth={2.2} />
          Help
        </button>
      </div>

      {/* Scrollable body: the CTA below stays pinned on compact screens. */}
      <div className="flex-1 min-h-0 overflow-y-auto pb-2">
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

      {/* Saved Scans drawer */}
      {saved.length > 0 && (
        <div className="px-5 mt-5">
          <button
            onClick={() => setDrawerOpen((v) => !v)}
            className="flex w-full items-center justify-between px-1.5 pb-1.5"
          >
            <span className="text-[12.5px] font-bold text-[#141715]">
              Saved Scans <span className="text-[#8e9591]">({saved.length})</span>
            </span>
            <ChevronDown
              size={14}
              className={`text-[#8e9591] transition ${drawerOpen ? "" : "-rotate-90"}`}
            />
          </button>
          {drawerOpen && (
            <ul className="max-h-40 overflow-y-auto space-y-1.5 rounded-2xl border border-[#eef2ef] bg-white/70 p-1.5">
              {saved.map((m) => (
                <li
                  key={m.id}
                  className="flex items-center gap-1.5 rounded-xl bg-white border border-[#eef2ef] px-2.5 py-2"
                >
                  <button
                    onClick={() => onOpenSaved(m.id)}
                    className="min-w-0 flex-1 text-left"
                    title="Open this saved scan (read-only)"
                  >
                    <span className="flex items-center gap-1.5">
                      <span className="text-[11.5px] font-bold text-[#141715]">
                        {new Date(m.savedTs).toLocaleString(undefined, {
                          day: "2-digit",
                          month: "short",
                          hour: "2-digit",
                          minute: "2-digit",
                        })}
                      </span>
                      <span
                        className={`shrink-0 rounded-full px-1.5 py-[1px] text-[8px] font-bold uppercase tracking-wide ${
                          m.source === "sensors"
                            ? "bg-[#d1fae5] text-[#065f46]"
                            : "bg-[#fef3c7] text-[#92400e]"
                        }`}
                      >
                        {m.source === "sensors" ? "Live sensors" : "Simulated"}
                      </span>
                    </span>
                    <span className="mt-0.5 block truncate text-[10px] text-[#787f7b] tabular-nums">
                      {m.summary.points} points · best {m.summary.best?.toFixed(1) ?? "--"} Mbps · worst{" "}
                      {m.summary.worst?.toFixed(1) ?? "--"} Mbps
                    </span>
                  </button>
                  <button
                    aria-label="Delete saved scan"
                    title="Delete this saved scan"
                    onClick={() => {
                      deleteSavedIndoorMap(m.id);
                      setSaved((list) => list.filter((item) => item.id !== m.id));
                    }}
                    className="grid h-7 w-7 shrink-0 place-items-center rounded-full text-[#a3aaa5] hover:bg-[#fee2e2] hover:text-[#dc2626] transition"
                  >
                    <Trash2 size={13} />
                  </button>
                </li>
              ))}
            </ul>
          )}
        </div>
      )}
      </div>

      {/* CTA — always visible at the bottom */}
      <div className="px-5 pb-7">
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

      {/* Interactive Help guide sheet */}
      {helpOpen && (
        <div className="absolute inset-0 z-40">
          <button
            aria-label="Close help"
            onClick={() => setHelpOpen(false)}
            className="absolute inset-0 bg-[#0d141c]/40 backdrop-blur-[2px]"
          />
          <div className="absolute inset-x-0 bottom-0 z-50 rounded-t-[24px] bg-white px-5 pt-4 pb-7 shadow-[0_-12px_30px_rgba(0,0,0,0.18)] animate-[np-enter-up_300ms_cubic-bezier(.2,.7,.3,1)_both]">
            <div className="flex items-start justify-between gap-3">
              <div>
                <h3 className="text-[15px] font-bold tracking-tight text-[#141715]">
                  How this scan works
                </h3>
                <p className="mt-0.5 text-[10.5px] text-[#787f7b]">
                  Five things worth knowing before you walk.
                </p>
              </div>
              <button
                aria-label="Close help sheet"
                onClick={() => setHelpOpen(false)}
                className="grid h-8 w-8 shrink-0 place-items-center rounded-full text-[#8e9591] hover:bg-[#eef2ef] transition"
              >
                <X size={16} />
              </button>
            </div>

            <ul className="mt-3 space-y-2.5">
              {[
                {
                  icon: Compass,
                  title: "Hold the phone steady and level",
                  body: "The compass needle follows the device heading — keep the phone flat and still until it settles. Turn the phone to face the way you walk; stepping backward while it faces forward still advances forward.",
                },
                {
                  icon: Footprints,
                  title: "Steps estimate your position",
                  body: "Each detected step advances you about 0.72 m (no GPS indoors). Drift grows as you walk — tap the ±X.X m Recalibrate chip to re-zero the origin.",
                },
                {
                  icon: Crosshair,
                  title: "Standing still? Use Sample Here",
                  body: "The HUD's Sample Here button takes a fresh reading at a desk or window corner without waiting another stride.",
                },
                {
                  icon: LockKeyhole,
                  title: "HTTPS is required on mobile",
                  body: "Browsers expose motion, compass and network probes only on secure origins — open this app over https:// on your phone.",
                },
                {
                  icon: Wifi,
                  title: "Mbps and ms, not Wi-Fi dBm",
                  body: "Browser probes report real download throughput (Mbps) and latency (ms). Wi-Fi RSSI (dBm) and packet loss aren't exposed to web pages, so they're omitted rather than guessed.",
                },
              ].map(({ icon: Icon, title, body }) => (
                <li key={title} className="flex items-start gap-2.5">
                  <span className="grid h-7 w-7 shrink-0 place-items-center rounded-lg bg-[#eaf2ec] text-[#0fb859]">
                    <Icon size={14} strokeWidth={2.1} />
                  </span>
                  <p className="min-w-0 text-[11px] leading-relaxed text-[#787f7b]">
                    <span className="block font-bold text-[#141715]">{title}</span>
                    {body}
                  </p>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}
