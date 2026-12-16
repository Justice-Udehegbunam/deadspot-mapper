"use client";

/* ------------------------------------------------------------------ */
/*  useIndoorScan — shared movement + measurement pipeline             */
/*                                                                     */
/*  Simulated events and real sensor events both flow through          */
/*  applyMovement() → the exact same position/trail/measurement        */
/*  pipeline. All animation frames, listeners and probes are cleaned   */
/*  up on unmount / stage change.                                      */
/* ------------------------------------------------------------------ */

import { useCallback, useEffect, useRef, useState } from "react";
import {
  MIN_POINTS_FOR_RESULTS,
  type Landmark,
  type LandmarkCategory,
  type NetworkMeasurement,
  type Point2D,
  type PositionEstimate,
  type PromptSuggestion,
  type ScanSession,
  type ScanSource,
  type ScanStage,
  type ScanStatus,
} from "@/lib/indoor/types";
import { clampRoom, computeGuidance, detectPrompt, saveIndoorMap, type GuidanceInfo } from "@/lib/indoor/signal";
import { simulateMeasurement, takeRealMeasurement } from "@/lib/indoor/probe";
import { SensorTracker, detectSensors, type SensorAvailability } from "@/lib/indoor/sensors";
import { SimWalk, type SimBias } from "@/lib/indoor/simulator";

const ORIGIN: PositionEstimate = { x: 0, y: 0, headingRad: null, uncertaintyM: 0.25, ts: 0 };
const MEASURE_DIST_M = 1.1; // probe roughly every stride-and-a-bit
const MEASURE_MAX_GAP_MS = 7000; // …or at least every 7 s while moving
const TRAIL_MIN_M = 0.35;

let uid = 0;
const nextId = (prefix: string) => `${prefix}-${Date.now().toString(36)}-${(uid++).toString(36)}`;

export interface PendingPromptState {
  prompt: PromptSuggestion;
}

export function useIndoorScan() {
  const [stage, setStage] = useState<ScanStage>("setup");
  const [scanStatus, setScanStatus] = useState<ScanStatus>("scanning");
  const [source, setSource] = useState<ScanSource>("simulated");
  const [session, setSession] = useState<ScanSession>(() => ({
    id: nextId("scan"),
    startedTs: Date.now(),
    finishedTs: null,
    source: "simulated",
  }));
  const [position, setPosition] = useState<PositionEstimate>(ORIGIN);
  const [trail, setTrail] = useState<Point2D[]>([{ x: 0, y: 0 }]);
  const [measurements, setMeasurements] = useState<NetworkMeasurement[]>([]);
  const [landmarks, setLandmarks] = useState<Landmark[]>([]);
  const [prompt, setPrompt] = useState<PromptSuggestion | null>(null);
  const [guidance, setGuidance] = useState<GuidanceInfo | null>(null);
  const [guidanceOpen, setGuidanceOpen] = useState(false);
  /** Non-blocking "Stronger spot found" banner — replaces the old modal
   *  that interrupted a walk with a stale, probe-delayed bearing. */
  const [guidancePrompt, setGuidancePrompt] = useState(false);
  const [simTarget, setSimTargetState] = useState<Point2D | null>(null);
  const [simBias, setSimBiasState] = useState<SimBias>("neutral");
  const [simSpeed, setSimSpeedState] = useState(1.1);
  const [measError, setMeasError] = useState<string | null>(null);
  const [savedOk, setSavedOk] = useState<boolean | null>(null);
  const [movementIdle, setMovementIdle] = useState(false);
  /** True after a walk reaches ROOM_LIMIT_M — surfaced instead of silently
   *  freezing at the clamp boundary. */
  const [roomEdgeHit, setRoomEdgeHit] = useState(false);
  const [sampling, setSampling] = useState(false);
  /** Sensor readout for the HUD, refreshed from the rAF loop (~4 Hz). */
  const [sensorLive, setSensorLive] = useState<{ steps: number; headingDeg: number | null }>({
    steps: 0,
    headingDeg: null,
  });
  const [sensors] = useState<SensorAvailability>(() => detectSensors());

  /* ---------------- refs (loop-safe mirrors) ---------------- */
  const posRef = useRef<PositionEstimate>(ORIGIN);
  const statusRef = useRef<ScanStatus>("scanning");
  const sourceRef = useRef<ScanSource>("simulated");
  const sessionRef = useRef<ScanSession>(session);
  const measRef = useRef<NetworkMeasurement[]>([]);
  const simRef = useRef<SimWalk | null>(null);
  const sensorRef = useRef<SensorTracker | null>(null);
  const rafRef = useRef<number | null>(null);
  const distSinceRef = useRef(0);
  const lastMeasTsRef = useRef(0);
  const measBusyRef = useRef(false);
  const failStreakRef = useRef(0);
  const lastPromptIdxRef = useRef(-3);
  const autoGuidedRef = useRef(false);
  const trailLastRef = useRef<Point2D>({ x: 0, y: 0 });
  const flushAccRef = useRef({ dx: 0, dy: 0 });
  const frameMovedRef = useRef(false);
  const lastMoveTsRef = useRef(0); // last *applied* movement (any source)
  const idleCheckTsRef = useRef(0);
  const roomEdgeRef = useRef(false);
  const statsCheckTsRef = useRef(0);
  /** Loop-safe mirror: applyMovement reads this instead of the simTarget
   *  state, so setting/reaching a target never restarts the rAF loop. */
  const simTargetRef = useRef<Point2D | null>(null);
  /** Probe epoch: bumped on every reset/source switch. A probe that
   *  resolves after a bump is stale and must never commit or clear the
   *  busy flag of a newer probe. */
  const scanGenRef = useRef(0);
  const probeAbortRef = useRef<AbortController | null>(null);

  /** Cancel an in-flight probe and invalidate its result. */
  const cancelInFlightProbe = useCallback(() => {
    scanGenRef.current += 1;
    probeAbortRef.current?.abort();
    probeAbortRef.current = null;
    measBusyRef.current = false;
    setSampling(false);
  }, []);

  useEffect(() => { statusRef.current = scanStatus; }, [scanStatus]);
  useEffect(() => { sourceRef.current = source; }, [source]);
  useEffect(() => { sessionRef.current = session; }, [session]);

  /* ---------------- measurement commit + prompt detection ---------------- */
  const commitMeasurement = useCallback((m: NetworkMeasurement) => {
    measRef.current = [...measRef.current, m];
    setMeasurements(measRef.current);
    const p = detectPrompt(measRef.current, lastPromptIdxRef.current);
    if (p) setPrompt(p);
  }, []);

  /** `force` allows the HUD's "Sample Here" button to take a reading even
   *  while paused (e.g. standing still at a desk or window corner). */
  const takeMeasurement = useCallback(async (force = false) => {
    if ((statusRef.current !== "scanning" && !force) || measBusyRef.current) return;
    const gen = scanGenRef.current;
    const src = sourceRef.current;
    const sessionId = sessionRef.current.id;

    if (src === "sensors") {
      measBusyRef.current = true;
      setSampling(true);
      const ac = new AbortController();
      probeAbortRef.current = ac;
      try {
        const live = await takeRealMeasurement(ac.signal);
        // Session reset / source switch while the probe ran — discard it.
        if (gen !== scanGenRef.current) return;
        // A failed probe is NOT a measured 0 Mbps reading — never fabricate
        // one. Surface the failure immediately and record nothing.
        if (live.throughputMbps == null) {
          failStreakRef.current++;
          setMeasError(
            failStreakRef.current >= 2
              ? "Live probe failed repeatedly — no sample recorded. Check your connection."
              : "Live probe failed — no sample recorded. Check your connection."
          );
          return;
        }
        failStreakRef.current = 0;
        setMeasError(null);
        // A real probe runs for up to ~3 s — where the user *started* the
        // probe can be 3-4 m behind them. Stamp the position at completion.
        const at = posRef.current;
        commitMeasurement({
          id: nextId("m"),
          ts: Date.now(),
          x: at.x, y: at.y,
          throughputMbps: live.throughputMbps,
          latencyMs: live.latencyMs ?? 0,
          packetLossPct: null, // browsers cannot measure packet loss here
          wifiRssiDbm: null,   // browsers cannot expose Wi-Fi RSSI
          source: "real",
        });
      } finally {
        // A stale probe must not clear the busy flag/controller of the
        // newer scan that superseded it.
        if (gen === scanGenRef.current) {
          measBusyRef.current = false;
          setSampling(false);
          if (probeAbortRef.current === ac) probeAbortRef.current = null;
        }
      }
      return;
    }

    // Simulated scan — clearly labelled simulated samples.
    const bias = simRef.current?.effectiveBias() ?? "neutral";
    const s = simulateMeasurement(bias);
    const at = posRef.current;
    commitMeasurement({
      id: nextId("m"),
      ts: Date.now(),
      x: at.x, y: at.y,
      throughputMbps: s.throughputMbps,
      latencyMs: s.latencyMs,
      packetLossPct: s.packetLossPct,
      wifiRssiDbm: null,
      source: "simulated",
    });
    void sessionId;
  }, [commitMeasurement]);

  /* ---------------- movement application (shared pipeline) ---------------- */
  const lastPosSyncRef = useRef(0);
  const applyMovement = useCallback(
    (dx: number, dy: number) => {
      if (dx === 0 && dy === 0) return;
      const p = posRef.current;
      const desired = { x: p.x + dx, y: p.y + dy };
      const next = clampRoom(desired);
      const hitEdge =
        Math.abs(desired.x - next.x) > 1e-4 || Math.abs(desired.y - next.y) > 1e-4;
      if (hitEdge && !roomEdgeRef.current) {
        roomEdgeRef.current = true;
        setRoomEdgeHit(true); // surfaced in the HUD: walk back or re-zero
      }
      const moved = Math.hypot(next.x - p.x, next.y - p.y);
      if (moved < 1e-4) return;

      // In sensors mode the compass owns facing direction — a step must
      // not overwrite it with the movement bearing (e.g. walking backwards).
      // Simulated walks have no compass, so derive heading from movement.
      const heading =
        sourceRef.current === "sensors"
          ? p.headingRad
          : moved > 0.02
            ? Math.atan2(dx, dy) // bearing clockwise from north (y = north)
            : p.headingRad;
      posRef.current = { ...next, headingRad: heading, uncertaintyM: p.uncertaintyM, ts: Date.now() };
      distSinceRef.current += moved;
      frameMovedRef.current = true; // REAL applied movement (may be wall-blocked upstream)
      lastMoveTsRef.current = Date.now();

      // Reached the tap target? (ref: no dependency → no rAF restart)
      const target = simTargetRef.current;
      if (target && Math.hypot(next.x - target.x, next.y - target.y) < 0.3) {
        simTargetRef.current = null;
        setSimTargetState(null);
      }

      if (Math.hypot(next.x - trailLastRef.current.x, next.y - trailLastRef.current.y) >= TRAIL_MIN_M) {
        trailLastRef.current = { x: next.x, y: next.y };
        setTrail((t) => [...t, { x: next.x, y: next.y }]);
      }

      // Sync the rendered position (~20 fps; always at least on stop/pause).
      const now = performance.now();
      if (now - lastPosSyncRef.current > 50) {
        lastPosSyncRef.current = now;
        setPosition(posRef.current);
      }
    },
    []
  );

  /* Buffered flush: sim produces ~60 events/s; commit at ~15 fps. */
  const flushBuffer = useCallback(() => {
    const { dx, dy } = flushAccRef.current;
    if (dx !== 0 || dy !== 0) {
      flushAccRef.current = { dx: 0, dy: 0 };
      applyMovement(dx, dy);
    }
  }, [applyMovement]);

  const bufferMovement = useCallback(
    (dx: number, dy: number) => {
      flushAccRef.current.dx += dx;
      flushAccRef.current.dy += dy;
    },
    []
  );

  /** Push the sensor compass into the rendered position even with zero
   *  movement — standing still and turning must rotate the map cone. */
  const syncHeadingFromSensor = useCallback(() => {
    const s = sensorRef.current;
    if (!s || s.headingRad == null) return;
    const h = s.headingRad;
    const cur = posRef.current.headingRad;
    const turnDeg =
      cur == null
        ? 360
        : Math.abs(Math.atan2(Math.sin(h - cur), Math.cos(h - cur))) * (180 / Math.PI);
    if (turnDeg >= 2) {
      posRef.current = { ...posRef.current, headingRad: h };
      setPosition(posRef.current); // updates cone + compass badge immediately
    }
  }, []);

  /* ---------------- main scan loop ---------------- */
  useEffect(() => {
    if (stage !== "scan" || scanStatus !== "scanning") return;
    let alive = true;
    let last = performance.now();
    let uncertaintyAcc = 0;

    const tick = (t: number) => {
      if (!alive) return;
      const dt = Math.min(0.06, (t - last) / 1000);
      last = t;

      const src = sourceRef.current;
      if (src === "sensors" && sensorRef.current) {
        const s = sensorRef.current;
        // d may be 0 (standing still) — heading still needs to track turns.
        syncHeadingFromSensor();
        const d = s.consumeStepDistance();
        if (d > 0) {
          const unit = s.headingUnit();
          if (unit) bufferMovement(unit.x * d, unit.y * d);
        }
        uncertaintyAcc += dt;
        if (uncertaintyAcc > 0.5) {
          uncertaintyAcc = 0;
          posRef.current = { ...posRef.current, uncertaintyM: s.uncertaintyM };
        }
        // Live step/heading readout so the first seconds of a walk give
        // immediate feedback (no need to wait for the 10 s idle hint).
        const nowMs = Date.now();
        if (nowMs - statsCheckTsRef.current > 250) {
          statsCheckTsRef.current = nowMs;
          const headingDeg =
            s.headingRad != null ? Math.round((s.headingRad * 180) / Math.PI) % 360 : null;
          setSensorLive((prev) =>
            prev.steps === s.steps && prev.headingDeg === headingDeg
              ? prev
              : { steps: s.steps, headingDeg }
          );
        }
        // Idle-hint check (~1 Hz, state flips only on change): if no step has
        // been applied for 10 s the user is probably sitting at a desk.
        if (nowMs - idleCheckTsRef.current > 1000) {
          idleCheckTsRef.current = nowMs;
          const idle = nowMs - lastMoveTsRef.current > 10000;
          setMovementIdle((prev) => (prev === idle ? prev : idle));
        }
      } else if (src === "simulated" && simRef.current) {
        const ev = simRef.current.update(dt, posRef.current);
        if (ev) bufferMovement(ev.dx, ev.dy);
      }

      flushBuffer();

      // Probe cadence: distance-based, time-floored while still moving.
      const now = Date.now();
      if (
        distSinceRef.current >= MEASURE_DIST_M ||
        (frameMovedRef.current && now - lastMeasTsRef.current >= MEASURE_MAX_GAP_MS)
      ) {
        distSinceRef.current = 0;
        lastMeasTsRef.current = now;
        frameMovedRef.current = false;
        void takeMeasurement();
      } else {
        frameMovedRef.current = false;
      }

      rafRef.current = requestAnimationFrame(tick);
    };

    rafRef.current = requestAnimationFrame(tick);
    return () => {
      alive = false;
      if (rafRef.current != null) cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    };
  }, [stage, scanStatus, bufferMovement, flushBuffer, takeMeasurement, syncHeadingFromSensor]);

  /* Once enough data exists, offer a NON-BLOCKING banner. The user opens
   * directions when convenient — no modal interruption with a bearing that
   * was already stale by the time the probe resolved. */
  useEffect(() => {
    if (stage === "scan" && measurements.length >= 5 && !autoGuidedRef.current) {
      autoGuidedRef.current = true;
      setGuidancePrompt(true);
    }
  }, [measurements.length, stage]);

  /* While the guidance card is open, keep turn/distance in step with the
   * live compass + position: turning the phone rotates the arrow to 0°,
   * walking back shrinks distanceM. */
  useEffect(() => {
    if (!guidanceOpen) return;
    let alive = true;
    void Promise.resolve().then(() => {
      if (!alive) return;
      const fresh = computeGuidance(measRef.current, posRef.current, landmarks);
      if (fresh) setGuidance(fresh);
      else setGuidanceOpen(false); // already on the strongest measured spot
    });
    return () => {
      alive = false;
    };
  }, [guidanceOpen, position, measurements.length, landmarks]);

  /* ---------------- lifecycle ---------------- */
  useEffect(() => {
    return () => {
      if (rafRef.current != null) cancelAnimationFrame(rafRef.current);
      sensorRef.current?.stop();
      // Leaving the flow (menu drawer / navigation) cancels any Cloudflare
      // probe still streaming and invalidates its eventual result.
      scanGenRef.current += 1;
      probeAbortRef.current?.abort();
      probeAbortRef.current = null;
      measBusyRef.current = false;
    };
  }, []);

  const resetSessionData = useCallback(() => {
    // Exit / Start New Scan / Start Scan all funnel here: invalidate any
    // probe still in flight before clearing the session's data.
    cancelInFlightProbe();
    posRef.current = ORIGIN;
    trailLastRef.current = { x: 0, y: 0 };
    measRef.current = [];
    distSinceRef.current = 0;
    lastMeasTsRef.current = Date.now();
    failStreakRef.current = 0;
    lastPromptIdxRef.current = -3;
    autoGuidedRef.current = false;
    flushAccRef.current = { dx: 0, dy: 0 };
    lastMoveTsRef.current = Date.now();
    idleCheckTsRef.current = 0;
    statsCheckTsRef.current = 0;
    setSensorLive({ steps: 0, headingDeg: null });
    setMovementIdle(false);
    roomEdgeRef.current = false;
    setRoomEdgeHit(false);
    setPosition(ORIGIN);
    setTrail([{ x: 0, y: 0 }]);
    setMeasurements([]);
    setLandmarks([]);
    setPrompt(null);
    setGuidance(null);
    setGuidanceOpen(false);
    setGuidancePrompt(false);
    simTargetRef.current = null;
    setSimTargetState(null);
    setMeasError(null);
    setSavedOk(null);
  }, [cancelInFlightProbe]);

  const startScan = useCallback(
    (src: ScanSource) => {
      simRef.current = new SimWalk();
      sensorRef.current?.stop();
      sensorRef.current = src === "sensors" ? new SensorTracker() : null;
      if (sensorRef.current) sensorRef.current.start();
      resetSessionData();
      lastMeasTsRef.current = Date.now();
      const s: ScanSession = { id: nextId("scan"), startedTs: Date.now(), finishedTs: null, source: src };
      sessionRef.current = s;
      setSession(s);
      // Mirror synchronously: the origin sample must use the NEW source and
      // status now, not after the state-sync effects run.
      sourceRef.current = src;
      statusRef.current = "scanning";
      setSource(src);
      setScanStatus("scanning");
      setStage("scan");
      // Sample the starting spot immediately — otherwise (0, 0) stays
      // unsampled until the user walks 1.1 m away from it.
      void takeMeasurement();
    },
    [resetSessionData, takeMeasurement]
  );

  const pauseScan = useCallback(() => {
    lastPosSyncRef.current = 0;
    setPosition(posRef.current);
    // Stop step accumulation while paused — otherwise motion events keep
    // filling stepBudget and the resume teleports the user by those steps.
    sensorRef.current?.pause();
    setScanStatus("paused");
  }, []);
  const resumeScan = useCallback(() => {
    lastMeasTsRef.current = Date.now();
    lastMoveTsRef.current = Date.now(); // grace period before the idle hint returns
    idleCheckTsRef.current = 0;
    statsCheckTsRef.current = 0;
    // Drops any stepBudget accumulated during the pause and resets the
    // peak detector; clears the stale "no movement" hint immediately.
    sensorRef.current?.resume();
    syncHeadingFromSensor(); // phone may have turned while paused
    setMovementIdle(false);
    setScanStatus("scanning");
  }, [syncHeadingFromSensor]);

  /**
   * Switch the movement source mid-scan (escape hatch for desktops that
   * expose motion APIs but detect no walking). Already-taken measurements
   * keep their per-sample source tag, so nothing is mislabelled.
   */
  const switchSource = useCallback((src: ScanSource) => {
    if (src === sourceRef.current) return;
    // Drop a sensor probe that may still be streaming; its old-sample
    // source tag must not leak into the new source's session.
    cancelInFlightProbe();
    sensorRef.current?.stop();
    sensorRef.current = src === "sensors" ? new SensorTracker() : null;
    if (sensorRef.current) {
      sensorRef.current.start();
      // Switching to live sensors while paused must not accumulate steps
      // until the user actually resumes.
      if (statusRef.current === "paused" || scanStatus === "paused") sensorRef.current.pause();
    }
    lastMoveTsRef.current = Date.now();
    lastMeasTsRef.current = Date.now();
    idleCheckTsRef.current = 0;
    statsCheckTsRef.current = 0;
    setSensorLive({ steps: 0, headingDeg: null });
    setMovementIdle(false);
    simTargetRef.current = null;
    setSimTargetState(null);
    const s: ScanSession = { ...sessionRef.current, source: src };
    sessionRef.current = s;
    setSession(s);
    setSource(src);
  }, [cancelInFlightProbe, scanStatus]);

  const finishScan = useCallback(() => {
    if (measRef.current.length < MIN_POINTS_FOR_RESULTS) return;
    // No late sample may land in the results after the session is sealed.
    cancelInFlightProbe();
    sensorRef.current?.stop();
    const s: ScanSession = { ...sessionRef.current, finishedTs: Date.now() };
    sessionRef.current = s;
    setSession(s);
    setScanStatus("finished");
    setStage("results");
  }, [cancelInFlightProbe]);

  /** Re-enter the live map from results (data preserved). finishScan()
   *  detached the sensor listeners — re-attach them in a paused state so
   *  tapping Resume actually receives steps/compass again. */
  const returnToMap = useCallback(() => {
    if (sourceRef.current === "sensors" && sensorRef.current) {
      sensorRef.current.start();
      sensorRef.current.pause(); // results → live map returns paused
    }
    statusRef.current = "paused";
    setScanStatus("paused");
    setStage("scan");
  }, []);

  const startNewScan = useCallback(() => {
    resetSessionData();
    setStage("calibration");
  }, [resetSessionData]);

  const exitToSetup = useCallback(() => {
    sensorRef.current?.stop();
    resetSessionData();
    setStage("setup");
  }, [resetSessionData]);

  /* Re-zero the origin at the current position (sensor drift reset). */
  const recalibrateOrigin = useCallback(() => {
    const p = posRef.current;
    if (p.x === 0 && p.y === 0) return;
    trailLastRef.current = { x: trailLastRef.current.x - p.x, y: trailLastRef.current.y - p.y };
    measRef.current = measRef.current.map((m) => ({ ...m, x: m.x - p.x, y: m.y - p.y }));
    setMeasurements(measRef.current);
    setLandmarks((ls) => ls.map((l) => ({ ...l, x: l.x - p.x, y: l.y - p.y })));
    setTrail((t) => t.map((q) => clampRoom({ x: q.x - p.x, y: q.y - p.y })));
    // Re-zero the dead-reckoning drift too: uncertainty is derived from
    // sensorRef.steps, so without this the ±X.X m warning sticks forever.
    sensorRef.current?.resetSteps();
    // HUD readout drops to 0 immediately, even while the scan is paused
    // (the rAF loop that normally refreshes it isn't running then).
    setSensorLive((prev) => ({ ...prev, steps: 0 }));
    // Re-zeroing gives a full room of headroom again.
    roomEdgeRef.current = false;
    setRoomEdgeHit(false);
    posRef.current = { ...ORIGIN, headingRad: p.headingRad };
    setPosition(posRef.current);
  }, []);

  /** HUD action: fresh reading at the current position, even while
   *  paused (standing still at a desk / window corner). */
  const sampleHere = useCallback(() => {
    void takeMeasurement(true);
  }, [takeMeasurement]);

  /* ---------------- simulation controls ---------------- */
  const simTargetTo = useCallback((p: Point2D) => {
    simRef.current?.setTarget(p);
    simTargetRef.current = p;
    setSimTargetState(p);
  }, []);

  const simStep = useCallback(() => {
    const ev = simRef.current?.singleStep(posRef.current, posRef.current.headingRad);
    if (ev) applyMovement(ev.dx, ev.dy);
  }, [applyMovement]);

  const simSetBias = useCallback((b: SimBias) => {
    if (simRef.current) simRef.current.bias = b;
    setSimBiasState(b);
  }, []);

  const simSetSpeed = useCallback((v: number) => {
    if (simRef.current) simRef.current.speed = v;
    setSimSpeedState(v);
  }, []);

  const simSudden = useCallback(() => simRef.current?.triggerSudden(), []);

  /* Manual tap-to-walk (used by production "simulated" scans too). */
  const teleportTo = useCallback(
    (p: Point2D) => {
      const c = clampRoom(p);
      applyMovement(c.x - posRef.current.x, c.y - posRef.current.y);
    },
    [applyMovement]
  );

  /* ---------------- landmarks ---------------- */
  const addLandmark = useCallback(
    (p: Point2D, category: LandmarkCategory, label?: string) => {
      const meta = { window: "Window", desk: "Desk", door: "Door", corner: "Corner", other: "Other", deadzone: "Dead Zone" }[category];
      const l: Landmark = {
        id: nextId("lm"),
        x: p.x, y: p.y,
        category,
        label: label?.trim() || meta,
        sessionId: sessionRef.current.id,
        ts: Date.now(),
      };
      setLandmarks((ls) => [...ls, l]);
    },
    []
  );

  const updateLandmark = useCallback((id: string, patch: Partial<Pick<Landmark, "label" | "category">>) => {
    setLandmarks((ls) => ls.map((l) => (l.id === id ? { ...l, ...patch } : l)));
  }, []);

  const removeLandmark = useCallback((id: string) => {
    setLandmarks((ls) => ls.filter((l) => l.id !== id));
  }, []);

  /* ---------------- prompt + guidance actions ---------------- */
  const dismissPrompt = useCallback(() => {
    lastPromptIdxRef.current = measRef.current.length - 1;
    setPrompt(null);
  }, []);

  const tagFromPrompt = useCallback(() => {
    if (!prompt) return null;
    const p = { x: prompt.x, y: prompt.y };
    lastPromptIdxRef.current = measRef.current.length - 1;
    setPrompt(null);
    return p;
  }, [prompt]);

  const openGuidance = useCallback(() => {
    syncHeadingFromSensor(); // freshest facing before computing directions
    const fresh = computeGuidance(measRef.current, posRef.current, landmarks);
    if (!fresh) return; // already standing on the best recorded spot
    setGuidance(fresh);
    setGuidancePrompt(false);
    setGuidanceOpen(true);
  }, [syncHeadingFromSensor, landmarks]);

  const closeGuidance = useCallback(() => setGuidanceOpen(false), []);
  const dismissGuidancePrompt = useCallback(() => setGuidancePrompt(false), []);

  /* ---------------- save map ---------------- */
  const saveMap = useCallback(() => {
    const res = saveIndoorMap(sessionRef.current, measRef.current, landmarks, trail);
    setSavedOk(res.saved);
    return res.saved;
  }, [trail, landmarks]);

  /* Latest measurement for the HUD. */
  const latest = measurements.length > 0 ? measurements[measurements.length - 1] : null;

  return {
    // stage
    stage, setStage,
    // scan state
    scanStatus, source, session, position, trail, measurements, landmarks,
    prompt, guidance, guidanceOpen, guidancePrompt, simTarget, simBias, simSpeed, measError, savedOk, sensors,
    latest, sampling,
    steps: sensorLive.steps,
    headingDeg: sensorLive.headingDeg,
    canFinish: measurements.length >= MIN_POINTS_FOR_RESULTS,
    // navigation + lifecycle
    startScan, pauseScan, resumeScan, finishScan, returnToMap, startNewScan, exitToSetup,
    recalibrateOrigin, switchSource, movementIdle, roomEdgeHit, sampleHere,
    // simulation
    simTargetTo, simStep, simSetBias, simSetSpeed, simSudden, teleportTo,
    // landmarks
    addLandmark, updateLandmark, removeLandmark,
    // prompts + guidance
    dismissPrompt, tagFromPrompt, openGuidance, closeGuidance, setGuidanceOpen, dismissGuidancePrompt,
    // persistence
    saveMap,
  };
}

export type IndoorScan = ReturnType<typeof useIndoorScan>;
