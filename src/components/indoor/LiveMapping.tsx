"use client";

/* ------------------------------------------------------------------ */
/*  LiveMapping — Stage 3: live walk-mapping radar (Screens 3–7)       */
/*                                                                     */
/*  Composition root for the dark radar stage: canvas + HUD + FABs +   */
/*  landmark sheet + prompt callout + guidance overlay + dev sim bar.  */
/* ------------------------------------------------------------------ */

import { useState } from "react";
import {
  ArrowLeft,
  ArrowLeftRight,
  Compass,
  Crosshair,
  Flag,
  MapPin,
  Pause,
  Play,
  Signal as SignalIcon,
  Footprints,
} from "lucide-react";
import { MappingCanvas } from "./MappingCanvas";
import { LandmarkSheet } from "./LandmarkSheet";
import { GuidanceOverlay } from "./GuidanceOverlay";
import { SimToolbar } from "./SimToolbar";
import type { IndoorScan } from "@/hooks/useIndoorScan";
import { compassPoint } from "@/lib/indoor/sensors";
import { LANDMARK_META, QUALITY, QUALITY_COLORS, type LandmarkCategory, type Landmark, type Point2D, type ScanSource } from "@/lib/indoor/types";

const IS_DEV = process.env.NODE_ENV !== "production";

export function LiveMapping({ scan }: { scan: IndoorScan }) {
  const {
    scanStatus, source, position, trail, measurements, landmarks,
    prompt, guidance, guidanceOpen, guidancePrompt, simTarget, simBias, simSpeed, measError,
    pauseScan, resumeScan, finishScan, canFinish, exitToSetup,
    simTargetTo, teleportTo, simStep, simSetBias, simSetSpeed, simSudden,
    addLandmark, updateLandmark, removeLandmark,
    dismissPrompt, tagFromPrompt, openGuidance, closeGuidance, dismissGuidancePrompt,
    recalibrateOrigin, switchSource, movementIdle, roomEdgeHit, sampleHere, sampling,
    steps, headingDeg,
  } = scan;

  const [showHeatmap, setShowHeatmap] = useState(false);
  // Idle hint dismissal is keyed to the source it was dismissed in, so
  // switching back to real sensors re-arms the hint without an effect.
  const [idleDismissedIn, setIdleDismissedIn] = useState<ScanSource | null>(null);
  const [editor, setEditor] = useState<
    | null
    | { kind: "create"; x: number; y: number; hint?: string | null }
    | { kind: "edit"; landmark: Landmark }
    | { kind: "pick" }
  >(null);

  const paused = scanStatus === "paused";
  const latest = measurements.length > 0 ? measurements[measurements.length - 1] : null;
  const distanceWalked = trailLengthM(trail);

  const [pickHint, setPickHint] = useState<string | null>(null);

  /** Enter/leave pick mode with a clean hint state — a stale "no point
   *  near there" message must never greet the next pick attempt. */
  const enterPick = () => {
    setPickHint(null);
    setEditor({ kind: "pick" });
  };
  const closePick = () => {
    setPickHint(null);
    setEditor(null);
  };

  /* ---- canvas interactions (single handler; behavior follows mode) ---- */
  const handleCanvasTarget = (p: Point2D) => {
    if (editor?.kind === "pick") {
      // Snap to the nearest recorded point; require one to exist.
      const snapped = snapNearest(p, measurements, trail);
      if (snapped) {
        setPickHint(null);
        setEditor({ kind: "create", x: snapped.x, y: snapped.y, hint: null });
      }
      else setPickHint("No recorded point near there — walk closer or tag your current position.");
      return;
    }
    if (source === "sensors") return; // real walks are sensor-driven; taps don't teleport
    if (paused) {
      // Paused + tap = fine-tune placement in simulated scans.
      teleportTo(p);
      return;
    }
    simTargetTo(p);
  };

  const submitLandmark = (category: LandmarkCategory, label: string) => {
    if (editor?.kind === "create") addLandmark({ x: editor.x, y: editor.y }, category, label);
    if (editor?.kind === "edit") updateLandmark(editor.landmark.id, { category, label: label || LANDMARK_META[category].label });
    setEditor(null);
  };

  return (
    <div className="flex-1 min-h-0 flex flex-col bg-gradient-to-b from-[#0d141c] to-[#111a24]">
      {/* ---- Header ---- */}
      <div className="flex items-center justify-between px-4 pr-16 pt-4 pb-2">
        <div className="flex items-center gap-3">
          <button
            aria-label="Back to setup"
            onClick={exitToSetup}
            className="w-9 h-9 rounded-full bg-[#16202c] border border-[#26364a] grid place-items-center text-[#cdd8e3] hover:bg-[#1d2836] transition"
          >
            <ArrowLeft size={17} />
          </button>
          <div>
            <p className="text-[14px] font-bold text-white leading-tight">Indoor Scan</p>
            <p className="flex items-center gap-1.5 text-[10.5px] font-medium">
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  paused ? "bg-[#eab308]" : "bg-[#22c55e] animate-[np-pulse-dot_1.4s_ease-in-out_infinite]"
                }`}
              />
              <span className={paused ? "text-[#eab308]" : "text-[#22c55e]"}>
                {paused ? "Paused" : "Scanning…"}
              </span>
              <button
                onClick={() => switchSource(source === "sensors" ? "simulated" : "sensors")}
                title={
                  source === "sensors"
                    ? "Switch to a simulated walk"
                    : "Switch back to live device sensors"
                }
                aria-label={
                  source === "sensors"
                    ? "Switch to simulated scan"
                    : "Switch to live sensors scan"
                }
                className={`ml-1 inline-flex items-center gap-1 rounded-full border px-1.5 py-px text-[9px] font-bold uppercase tracking-wider transition ${
                  source === "sensors"
                    ? "bg-[#22c55e]/15 border-[#22c55e]/40 text-[#4ade80] hover:bg-[#22c55e]/25"
                    : "bg-[#f59e0b]/15 border-[#f59e0b]/40 text-[#fbbf24] hover:bg-[#f59e0b]/25"
                }`}
              >
                <ArrowLeftRight size={9} strokeWidth={2.4} />
                {source === "sensors" ? "Live sensors" : "Simulated"}
              </button>
            </p>
          </div>
        </div>
        {position.uncertaintyM > 0.8 && (
          <button
            onClick={recalibrateOrigin}
            className="rounded-full bg-[#16202c] border border-[#26364a] px-2.5 py-1.5 text-[10px] font-semibold text-[#eab308] hover:bg-[#1d2836] transition"
            title="Drift detected — re-zero the origin here"
          >
            ±{position.uncertaintyM.toFixed(1)} m · Recalibrate
          </button>
        )}
      </div>

      {/* Dev-only simulation toolbar */}
      {IS_DEV && source === "simulated" && (
        <SimToolbar
          paused={paused}
          bias={simBias}
          speed={simSpeed}
          onTogglePause={paused ? resumeScan : pauseScan}
          onReset={() => { exitToSetup(); }}
          onStep={simStep}
          onBias={simSetBias}
          onSpeed={simSetSpeed}
          onSudden={simSudden}
        />
      )}

      {/* ---- Radar canvas ---- */}
      <div className="relative flex-1 min-h-0 mx-3 rounded-2xl overflow-hidden ring-1 ring-[#1e293b]">
        {/* Pick mode allows taps even on a live-sensor walk; tap-to-walk
            itself stays disabled for real sensors (handleCanvasTarget). */}
        <MappingCanvas
          position={position}
          trail={trail}
          measurements={measurements}
          landmarks={landmarks}
          showHeatmap={showHeatmap}
          interactive={source === "simulated" || editor?.kind === "pick"}
          paused={paused}
          theme="dark"
          onTarget={handleCanvasTarget}
          onLandmarkClick={
            editor?.kind === "pick" ? undefined : (l) => setEditor({ kind: "edit", landmark: l })
          }
          target={simTarget}
        />

        {/* Legend + heatmap toggle (top-left) */}
        <div className="absolute left-2.5 top-2.5 rounded-xl bg-[#111a24]/90 backdrop-blur-md border border-[#26364a] px-2.5 py-2 shadow-md">
          <p className="text-[9px] font-bold uppercase tracking-wider text-[#8fa0b3]">Signal Quality</p>
          <div className="mt-1 space-y-0.5">
            {(["strong", "moderate", "weak"] as const).map((q) => (
              <p key={q} className="flex items-center gap-1.5 text-[10px] text-[#cdd8e3]">
                <span className="h-2 w-2 rounded-full" style={{ backgroundColor: QUALITY_COLORS[q] }} />
                {q === "strong" ? "Strong" : q === "moderate" ? "Moderate" : "Weak"}
                <span className="text-[8.5px] text-[#5d6f82]">
                  {q === "strong" ? `>${QUALITY.strong}` : q === "moderate" ? `${QUALITY.moderate}–${QUALITY.strong}` : `<${QUALITY.moderate}`} Mbps
                </span>
              </p>
            ))}
          </div>
          <button
            onClick={() => setShowHeatmap((v) => !v)}
            aria-pressed={showHeatmap}
            className={`mt-1.5 w-full rounded-full px-2 py-0.5 text-[9.5px] font-semibold transition ${
              showHeatmap ? "bg-[#22c55e]/20 text-[#4ade80] border border-[#22c55e]/40" : "bg-[#16202c] text-[#8fa0b3] border border-[#26364a]"
            }`}
          >
            {showHeatmap ? "Heatmap on" : "Heatmap off"}
          </button>
        </div>

        {/* Prompt callout (peak/weak/change) */}
        {prompt && !editor && (
          <div className="absolute left-1/2 top-3 -translate-x-1/2 z-30 animate-[np-enter-up_350ms_cubic-bezier(.2,.7,.3,1)_both]">
            <div className="rounded-2xl bg-[#111a24]/95 backdrop-blur-md border border-[#26364a] shadow-[0_14px_34px_rgba(0,0,0,0.45)] px-4 py-3 text-center">
              <p className="text-[12.5px] font-bold text-white">{prompt.headline}</p>
              <p className="text-[10.5px] text-[#8fa0b3] mt-0.5">{prompt.detail}</p>
              <div className="mt-2 flex items-center justify-center gap-2">
                <button
                  onClick={() => {
                    const p = tagFromPrompt();
                    if (p) setEditor({ kind: "create", x: p.x, y: p.y });
                  }}
                  className="rounded-full bg-[#bef264] px-3 py-1.5 text-[10.5px] font-bold text-[#14210f] hover:brightness-105 transition"
                >
                  Tag this location
                </button>
                <button
                  onClick={dismissPrompt}
                  className="rounded-full bg-[#16202c] border border-[#26364a] px-3 py-1.5 text-[10.5px] font-semibold text-[#aab8c7] hover:bg-[#1d2836] transition"
                >
                  Dismiss
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Non-blocking guidance offer — never interrupts a mid-walk probe */}
        {guidancePrompt && !guidanceOpen && !editor && !prompt && (
          <div className="absolute left-1/2 top-3 -translate-x-1/2 z-30 animate-[np-enter-up_350ms_cubic-bezier(.2,.7,.3,1)_both]">
            <div className="flex items-center gap-2 rounded-full bg-[#111a24]/95 border border-[#bef264]/40 px-3 py-2 shadow-[0_14px_34px_rgba(0,0,0,0.45)]">
              <Compass size={13} className="text-[#bef264] shrink-0" />
              <span className="whitespace-nowrap text-[10.5px] font-semibold text-white">
                Stronger spot found
              </span>
              <button
                onClick={openGuidance}
                className="whitespace-nowrap rounded-full bg-[#bef264] px-2.5 py-1 text-[10px] font-bold text-[#14210f] hover:brightness-105 transition"
              >
                Tap for directions
              </button>
              <button
                aria-label="Dismiss guidance offer"
                onClick={dismissGuidancePrompt}
                className="grid w-5 h-5 shrink-0 place-items-center rounded-full text-[#8fa0b3] hover:bg-white/10 transition"
              >
                ×
              </button>
            </div>
          </div>
        )}

        {/* Sensor-idle hint: real-sensor scan with no detected movement for 10 s */}
        {source === "sensors" && movementIdle && !paused && !prompt && !guidancePrompt && !editor && !guidanceOpen && idleDismissedIn !== source && (
          <div className="absolute left-1/2 top-3 -translate-x-1/2 z-30 w-[86%] max-w-[300px] animate-[np-enter-up_350ms_cubic-bezier(.2,.7,.3,1)_both]">
            <div className="rounded-2xl bg-[#111a24]/95 backdrop-blur-md border border-[#26364a] shadow-[0_14px_34px_rgba(0,0,0,0.45)] px-4 py-3 text-center">
              <p className="flex items-center justify-center gap-2 text-[12.5px] font-bold text-white">
                <Footprints size={14} className="text-[#fbbf24]" />
                No movement detected
              </p>
              <p className="text-[10.5px] text-[#8fa0b3] mt-0.5 leading-relaxed">
                Carry the device with you — each detected step advances the map. Turn the phone to
                face each new direction; stepping backward while it faces forward still moves forward.
                At a desk? Tap the header mode pill to switch to the labelled simulated walk.
              </p>
              <div className="mt-2 flex items-center justify-center gap-2">
                <button
                  onClick={() => switchSource("simulated")}
                  className="rounded-full bg-[#bef264] px-3 py-1.5 text-[10.5px] font-bold text-[#14210f] hover:brightness-105 transition"
                >
                  Switch to simulated
                </button>
                <button
                  onClick={() => setIdleDismissedIn(source)}
                  className="rounded-full bg-[#16202c] border border-[#26364a] px-3 py-1.5 text-[10.5px] font-semibold text-[#aab8c7] hover:bg-[#1d2836] transition"
                >
                  Keep waiting
                </button>
              </div>
            </div>
          </div>
        )}

        {/* Pick-point hint bar */}
        {editor?.kind === "pick" && (
          <div className="absolute left-1/2 top-3 z-30 w-max max-w-[90%] -translate-x-1/2 rounded-2xl bg-[#111a24]/95 border border-[#f59e0b]/40 px-3.5 py-1.5 text-center text-[10.5px] font-semibold text-[#fbbf24]">
            {pickHint ?? "Tap a recorded point on the map to tag it"}
          </div>
        )}

        {/* Bottom dock: FABs are anchored to the HUD's own top edge, so the
            taller Sample Here row (and any error row) can never overlap them. */}
        <div className="absolute inset-x-2.5 bottom-2.5 z-30">
          <div className="absolute right-0 bottom-full mb-2 flex flex-col gap-2">
            <button
              aria-label="Tag landmark"
              onClick={() => {
                setPickHint(null);
                setEditor({ kind: "create", x: position.x, y: position.y });
              }}
              className="w-10 h-10 rounded-full bg-[#16202c]/95 border border-[#26364a] grid place-items-center text-[#cdd8e3] shadow-lg hover:bg-[#1d2836] transition"
            >
              <MapPin size={16} />
            </button>
            <button
              aria-label="Directional guidance"
              onClick={openGuidance}
              disabled={measurements.length < 4}
              className="w-10 h-10 rounded-full bg-[#16202c]/95 border border-[#26364a] grid place-items-center text-[#cdd8e3] shadow-lg hover:bg-[#1d2836] transition disabled:opacity-40"
            >
              <Compass size={16} />
            </button>
            <button
              aria-label="Finish scan"
              onClick={finishScan}
              disabled={!canFinish}
              className="w-10 h-10 rounded-full bg-[#22c55e] grid place-items-center text-[#0d141c] shadow-[0_0_16px_rgba(34,197,94,0.4)] transition hover:brightness-105 disabled:opacity-40 disabled:shadow-none"
            >
              <Flag size={16} />
            </button>
          </div>

        {/* Live telemetry HUD (bottom glass card) */}
        <div className="rounded-2xl bg-[#111a24]/90 backdrop-blur-md border border-[#26364a] px-3.5 py-3 shadow-lg">
          <div className="flex items-center justify-between gap-3">
            <div className="flex items-center gap-2.5 min-w-0">
              <span className="grid place-items-center w-8 h-8 rounded-lg bg-[#16202c] shrink-0">
                <SignalIcon
                  size={15}
                  className={
                    latest
                      ? latest.throughputMbps > QUALITY.strong
                        ? "text-[#22c55e]"
                        : latest.throughputMbps >= QUALITY.moderate
                          ? "text-[#eab308]"
                          : "text-[#ef4444]"
                      : "text-[#5d6f82]"
                  }
                />
              </span>
              <div className="min-w-0">
                <p className="text-[9px] font-bold uppercase tracking-wider text-[#8fa0b3]">Current Signal</p>
                {latest ? (
                  <p className="text-[14px] font-bold text-white leading-tight tabular-nums">
                    {latest.throughputMbps.toFixed(1)} Mbps
                    <span className="ml-1.5 text-[10.5px] font-medium text-[#8fa0b3]">{Math.round(latest.latencyMs)} ms</span>
                  </p>
                ) : (
                  <p className="text-[12px] text-[#5d6f82]">Sampling origin…</p>
                )}
                {latest?.source === "simulated" && (
                  <span className="text-[8.5px] font-bold uppercase tracking-wider text-[#fbbf24]">simulated sample</span>
                )}
              </div>
            </div>
            <div className="flex gap-4 shrink-0">
              <div className="text-right">
                <p className="text-[9px] font-bold uppercase tracking-wider text-[#8fa0b3]">Points Mapped</p>
                <p className="text-[14px] font-bold text-white tabular-nums">{measurements.length}</p>
              </div>
              <div className="text-right">
                <p className="text-[9px] font-bold uppercase tracking-wider text-[#8fa0b3]">Distance</p>
                <p className="text-[14px] font-bold text-white tabular-nums">{distanceWalked.toFixed(1)} m</p>
              </div>
            </div>
          </div>
          {/* Live sensor feedback — confirms steps/heading are registering
              from the very first seconds of the walk. */}
          {source === "sensors" && (
            <div className="mt-2 flex items-center gap-1.5 text-[9.5px] font-medium text-[#8fa0b3] tabular-nums">
              <span
                className={`h-1.5 w-1.5 rounded-full ${
                  headingDeg != null ? "bg-[#22c55e]" : "bg-[#eab308] animate-pulse"
                }`}
              />
              {headingDeg == null
                ? "Waiting for compass…"
                : steps > 0
                  ? `${steps} steps · Facing ${headingDeg}° ${compassPoint(headingDeg)}`
                  : `Facing ${headingDeg}° ${compassPoint(headingDeg)} · waiting for steps…`}
            </div>
          )}
          {source === "sensors" && roomEdgeHit && (
            <p className="mt-1 text-[9px] font-semibold leading-snug text-[#fbbf24]">
              Mapping edge reached — walk back toward the origin or tap Recalibrate to re-zero.
            </p>
          )}
          {/* Manual probe: standing still still deserves a fresh reading. */}
          <div className="mt-2.5 flex items-center justify-between gap-2 border-t border-[#26364a] pt-2">
            <button
              onClick={sampleHere}
              disabled={sampling}
              title="Take an immediate reading at your current position"
              className="flex items-center gap-1.5 rounded-full bg-[#22c55e]/15 border border-[#22c55e]/40 px-3 py-1.5 text-[10.5px] font-semibold text-[#4ade80] hover:bg-[#22c55e]/25 transition disabled:opacity-50"
            >
              <Crosshair size={12} />
              {sampling ? "Sampling…" : "Sample Here"}
            </button>
            {source === "sensors" && (
              <span className="text-[9px] font-bold uppercase tracking-wider text-[#8fa0b3]">
                Cloudflare edge · real path
              </span>
            )}
          </div>
          {measError && (
            <p className="mt-2 rounded-lg bg-[#ef4444]/10 border border-[#ef4444]/30 px-2.5 py-1.5 text-[10px] text-[#f87171]">
              {measError}
            </p>
          )}
        </div>
      </div>

        {/* Landmark sheet */}
        {editor && editor.kind !== "pick" && (
          <LandmarkSheet
            key={editor.kind === "edit" ? editor.landmark.id : `${editor.x},${editor.y}`}
            mode={editor}
            onSubmit={submitLandmark}
            onRemove={removeLandmark}
            onClose={closePick}
            onPickOnMap={editor.kind === "create" ? enterPick : undefined}
          />
        )}
        {editor?.kind === "pick" && (
          <div className="absolute inset-x-0 bottom-0 z-40 flex gap-2 p-4">
            <button
              onClick={() => {
                setPickHint(null);
                setEditor({ kind: "create", x: position.x, y: position.y });
              }}
              className="flex-1 rounded-full bg-[#16202c] border border-[#26364a] px-4 py-2.5 text-[12px] font-semibold text-[#cdd8e3] hover:bg-[#1d2836] transition"
            >
              Tag current position instead
            </button>
            <button
              onClick={closePick}
              className="rounded-full bg-[#16202c] border border-[#26364a] px-4 py-2.5 text-[12px] font-semibold text-[#cdd8e3] hover:bg-[#1d2836] transition"
            >
              Cancel
            </button>
          </div>
        )}

        {/* Guidance overlay */}
        {guidanceOpen && guidance && (
          <GuidanceOverlay
            guidance={guidance}
            onClose={closeGuidance}
            canSeeResults={canFinish}
            onSeeResults={() => { closeGuidance(); finishScan(); }}
          />
        )}
      </div>

      {/* ---- Bottom controls ---- */}
      <div className="flex items-center gap-2.5 px-4 pt-2.5 pb-4">
        <button
          aria-label={paused ? "Resume scan" : "Pause scan"}
          onClick={paused ? resumeScan : pauseScan}
          className="flex items-center justify-center gap-2 rounded-full bg-[#16202c] border border-[#26364a] px-4 py-3 text-[12.5px] font-semibold text-white hover:bg-[#1d2836] transition"
        >
          {paused ? <Play size={14} /> : <Pause size={14} />}
          {paused ? "Resume" : "Pause"}
        </button>
        <button
          onClick={finishScan}
          disabled={!canFinish}
          className="flex-1 rounded-full bg-[#bef264] px-4 py-3 text-[13px] font-bold text-[#14210f] shadow-[0_0_18px_rgba(190,242,100,0.25)] hover:brightness-105 active:scale-[0.99] transition disabled:opacity-40 disabled:shadow-none"
        >
          {canFinish ? "Finish & View Results" : `Map ${4 - measurements.length} more points to finish`}
        </button>
      </div>
    </div>
  );
}

/* helpers */
function trailLengthM(trail: Point2D[]): number {
  let d = 0;
  for (let i = 1; i < trail.length; i++) d += Math.hypot(trail[i].x - trail[i - 1].x, trail[i].y - trail[i - 1].y);
  return d;
}

function snapNearest(
  p: Point2D,
  measurements: { x: number; y: number }[],
  trail: Point2D[]
): Point2D | null {
  let best: Point2D | null = null;
  let bestD = 2.5;
  for (const c of [...measurements.map((m) => ({ x: m.x, y: m.y })), ...trail]) {
    const d = Math.hypot(p.x - c.x, p.y - c.y);
    if (d < bestD) { bestD = d; best = c; }
  }
  return best;
}
