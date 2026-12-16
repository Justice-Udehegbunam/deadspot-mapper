/* ------------------------------------------------------------------ */
/*  Indoor mapper — real device sensor abstraction                     */
/*                                                                     */
/*  Honest dead-reckoning only: detected steps advance the estimate    */
/*  along the compass heading. Raw accelerometer integration is NOT    */
/*  used (it drifts badly); position uncertainty grows with steps and  */
/*  the UI exposes recalibration. Nothing here fabricates movement.    */
/* ------------------------------------------------------------------ */

import type { Point2D } from "./types";

export const STRIDE_M = 0.72; // average adult walking stride

/* Step detection thresholds (m/s² of gravity-free linear acceleration). */
const STEP_PEAK = 1.35; // a realistic walking peak — screen taps are shorter
const STEP_VALLEY = 0.55; // must drop below this before the next step arms
const STEP_REFRACTORY_MS = 280; // minimum time between counted steps
const FILTER_ALPHA = 0.35; // low-pass: one-sample spikes only contribute 35%

const COMPASS_POINTS = ["N", "NE", "E", "SE", "S", "SW", "W", "NW"] as const;

/** Cardinal (8-point) name for a clockwise bearing (e.g. 195° → "S"). */
export function compassPoint(deg: number): string {
  const norm = ((deg % 360) + 360) % 360;
  return COMPASS_POINTS[Math.round(norm / 45) % 8];
}

export interface SensorAvailability {
  motion: boolean; // DeviceMotionEvent present
  orientation: boolean; // DeviceOrientationEvent present
  needsIosPermission: boolean; // iOS 13+ requestPermission gate
  hasGeolocation: boolean;
  isTouchDevice: boolean;
  /** Device motion/orientation events only fire on secure origins (https:// or localhost). */
  secureContext: boolean;
}

export function detectSensors(): SensorAvailability {
  if (typeof window === "undefined") {
    return { motion: false, orientation: false, needsIosPermission: false, hasGeolocation: false, isTouchDevice: false, secureContext: false };
  }
  const d = window as Window & {
    DeviceMotionEvent?: { requestPermission?: () => Promise<PermissionState> };
    DeviceOrientationEvent?: { requestPermission?: () => Promise<PermissionState> };
  };
  const ctorHasPermissionRequest = (v: unknown): boolean =>
    typeof v === "function" &&
    typeof (v as { requestPermission?: unknown }).requestPermission === "function";
  return {
    motion: typeof d.DeviceMotionEvent === "function",
    orientation: typeof d.DeviceOrientationEvent === "function",
    needsIosPermission: ctorHasPermissionRequest(d.DeviceMotionEvent) || ctorHasPermissionRequest(d.DeviceOrientationEvent),
    hasGeolocation: "geolocation" in navigator,
    isTouchDevice: "ontouchstart" in window || navigator.maxTouchPoints > 0,
    secureContext: window.isSecureContext === true,
  };
}

/** iOS requires an explicit user gesture to grant motion/orientation. */
export async function requestSensorPermission(): Promise<"granted" | "denied" | "unsupported"> {
  type PermissionCtor = { requestPermission?: () => Promise<PermissionState> } | undefined;
  const d = window as unknown as {
    DeviceMotionEvent: PermissionCtor;
    DeviceOrientationEvent: PermissionCtor;
  };
  try {
    if (d.DeviceOrientationEvent?.requestPermission) {
      const res = await d.DeviceOrientationEvent.requestPermission();
      if (res !== "granted") return "denied";
    }
    if (d.DeviceMotionEvent?.requestPermission) {
      const res = await d.DeviceMotionEvent.requestPermission();
      if (res !== "granted") return "denied";
    }
    return "granted";
  } catch {
    return "denied";
  }
}

/**
 * Step-counted dead reckoning. Consumers poll `consumeStepDistance()`
 * from their animation loop and advance the estimate along the latest
 * compass bearing. Uncertainty grows ~4 cm per step.
 */
export class SensorTracker {
  /** Bearing clockwise from north (radians), null until a reading arrives. */
  headingRad: number | null = null;
  steps = 0;

  private stepBudget = 0;
  private lastStepTs = 0;
  /** Low-passed linear-acceleration magnitude + hysteresis state. */
  private filteredMag = 0;
  private gravityVec: { x: number; y: number; z: number } | null = null;
  private stepArmed = true;
  private peakRun = 0;
  private paused = false;
  private attached = false;
  /** Android's ordinary `deviceorientation.alpha` is relative to the
   *  handset's initial pose; `deviceorientationabsolute.alpha` is true North
   *  but often stalls/lags indoors. Keep a North offset: the high-rate
   *  relative stream drives turns/reversals, absolute only anchors it. */
  private northOffsetDeg = 0;
  private hasNorthOffset = false;
  private lastRelativeDeg: number | null = null;
  private pendingAbsoluteDeg: number | null = null;

  private static wrapDeg(d: number): number {
    return ((d % 360) + 360) % 360;
  }

  /** Shortest signed angular distance from `from` to `to`, in (-180, 180]. */
  private static angleDelta(from: number, to: number): number {
    return ((to - from + 540) % 360) - 180;
  }

  private setHeading(deg: number): void {
    this.headingRad = (SensorTracker.wrapDeg(deg) * Math.PI) / 180;
  }

  private onMotion = (e: Event) => {
    // While paused, motion events keep firing but must NOT accumulate
    // step distance (or leave stale peak state for the resume).
    if (this.paused) return;
    const me = e as DeviceMotionEvent;
    const lin = me.acceleration;
    let rawMag: number;

    if (lin && lin.x != null && lin.y != null && lin.z != null) {
      // Prefer the gravity-free vector when the device supplies it — no
      // need to infer gravity from a 9.81 magnitude threshold.
      rawMag = Math.hypot(lin.x, lin.y, lin.z);
    } else {
      // Fallback: track gravity per-axis with a slow EMA and subtract it,
      // so a brief screen-tap spike can't masquerade as a gravity change.
      const g = me.accelerationIncludingGravity;
      if (!g || g.x == null) return;
      const gx = g.x, gy = g.y ?? 0, gz = g.z ?? 0;
      if (!this.gravityVec) {
        this.gravityVec = { x: gx, y: gy, z: gz };
        return; // baseline needs a frame before it can measure deviation
      }
      this.gravityVec.x = this.gravityVec.x * 0.92 + gx * 0.08;
      this.gravityVec.y = this.gravityVec.y * 0.92 + gy * 0.08;
      this.gravityVec.z = this.gravityVec.z * 0.92 + gz * 0.08;
      rawMag = Math.hypot(
        gx - this.gravityVec.x,
        gy - this.gravityVec.y,
        gz - this.gravityVec.z
      );
    }

    // Low-pass filter: a single-sample tap contributes only 35% of its
    // amplitude, so it never crosses the realistic walking peak.
    this.filteredMag = this.filteredMag * (1 - FILTER_ALPHA) + rawMag * FILTER_ALPHA;
    if (this.filteredMag < STEP_VALLEY) {
      this.stepArmed = true; // valley reset before the next step can count
      this.peakRun = 0;
    }
    this.peakRun = this.filteredMag > STEP_PEAK ? this.peakRun + 1 : 0;

    const now = performance.now();
    // Require two consecutive filtered peaks above threshold, a valley in
    // between, and the refractory gap — taps/desk knocks are rejected.
    if (this.stepArmed && this.peakRun >= 2 && now - this.lastStepTs > STEP_REFRACTORY_MS) {
      this.stepArmed = false;
      this.lastStepTs = now;
      this.steps++;
      this.stepBudget += STRIDE_M;
    }
  };

  /** High-rate gyro-fused stream (W3C alpha is CCW → inverted to CW).
   *  This owns instantaneous 90°/180° turns on both platforms. */
  private applyRelativeDeg(relDeg: number): void {
    this.lastRelativeDeg = SensorTracker.wrapDeg(relDeg);
    // A first absolute bearing may have arrived before any relative reading
    // — now it can be converted into a North offset.
    if (!this.hasNorthOffset && this.pendingAbsoluteDeg != null) {
      this.northOffsetDeg = SensorTracker.wrapDeg(this.pendingAbsoluteDeg - this.lastRelativeDeg);
      this.hasNorthOffset = true;
      this.pendingAbsoluteDeg = null;
    }
    this.setHeading(this.hasNorthOffset ? this.lastRelativeDeg + this.northOffsetDeg : this.lastRelativeDeg);
  }

  /** True-North anchor from magnetometer-style readings. `gain` stays small
   *  for iOS's webkitCompassHeading: it is raw and lags/skews indoors during
   *  reversals, so it corrects the offset slowly instead of the live heading. */
  private applyAbsoluteDeg(absDeg: number, gain = 0.12): void {
    const a = SensorTracker.wrapDeg(absDeg);
    if (this.lastRelativeDeg == null) {
      // No relative stream yet: show the absolute bearing outright, but
      // remember it so the first relative event can establish the offset.
      this.pendingAbsoluteDeg = a;
      if (!this.hasNorthOffset) this.setHeading(a);
      return;
    }
    const targetOffset = SensorTracker.wrapDeg(a - this.lastRelativeDeg);
    if (!this.hasNorthOffset) {
      this.northOffsetDeg = targetOffset;
      this.hasNorthOffset = true;
    } else {
      const delta = SensorTracker.angleDelta(this.northOffsetDeg, targetOffset);
      this.northOffsetDeg = SensorTracker.wrapDeg(this.northOffsetDeg + delta * gain);
    }
    this.setHeading(this.lastRelativeDeg + this.northOffsetDeg);
  }

  private onOrientation = (e: Event) => {
    const oe = e as DeviceOrientationEvent & { webkitCompassHeading?: number };
    // iOS Safari delivers alpha (gyro) AND webkitCompassHeading together.
    // Both are clockwise-from-North after alpha inversion — never early-return
    // on the compass: use alpha for turns, compass only as a slow anchor.
    if (oe.alpha != null && Number.isFinite(oe.alpha)) {
      this.applyRelativeDeg(360 - oe.alpha);
    }
    if (typeof oe.webkitCompassHeading === "number" && Number.isFinite(oe.webkitCompassHeading)) {
      this.applyAbsoluteDeg(oe.webkitCompassHeading, 0.015);
    }
  };

  private onOrientationAbsolute = (e: Event) => {
    const oe = e as DeviceOrientationEvent & { webkitCompassHeading?: number };
    if (typeof oe.webkitCompassHeading === "number" && Number.isFinite(oe.webkitCompassHeading)) {
      this.applyAbsoluteDeg(oe.webkitCompassHeading, 0.015);
      return;
    }
    // Ignore null/invalid alpha — it must never flip the anchor on.
    if (oe.alpha == null || !Number.isFinite(oe.alpha)) return;
    this.applyAbsoluteDeg(360 - oe.alpha);
  };

  start(): void {
    if (this.attached || typeof window === "undefined") return;
    window.addEventListener("devicemotion", this.onMotion, { passive: true });
    window.addEventListener("deviceorientation", this.onOrientation, { passive: true });
    // Unsupported on iOS/Safari (ignore silently); on Android Chrome this
    // supplies the true-North ANCHOR for the relative stream above.
    window.addEventListener("deviceorientationabsolute", this.onOrientationAbsolute, { passive: true });
    this.attached = true;
  }

  stop(): void {
    if (!this.attached || typeof window === "undefined") return;
    window.removeEventListener("devicemotion", this.onMotion);
    window.removeEventListener("deviceorientation", this.onOrientation);
    window.removeEventListener("deviceorientationabsolute", this.onOrientationAbsolute);
    this.attached = false;
  }

  /** Re-zero accumulated dead-reckoning drift after a manual
   *  recalibration: uncertainty grows from `steps`, and any unspent
   *  stepBudget would otherwise push the freshly-reset origin away. */
  resetSteps(): void {
    this.steps = 0;
    this.stepBudget = 0;
    this.lastStepTs = 0;
    // Clear peak/hysteresis state too, so a held gesture can't count as a
    // step the moment after re-zeroing.
    this.filteredMag = 0;
    this.stepArmed = true;
    this.peakRun = 0;
  }

  /** Suspend step accumulation (orientation updates continue). */
  pause(): void {
    this.paused = true;
  }

  /** Resume and discard anything accumulated while paused — otherwise a
   *  desk-bound pause could teleport the user by several strides. */
  resume(): void {
    this.paused = false;
    this.stepBudget = 0;
    this.filteredMag = 0;
    this.stepArmed = true;
    this.peakRun = 0;
    this.lastStepTs = performance.now();
  }

  /** Meters walked since the last poll (detected steps × stride). */
  consumeStepDistance(): number {
    const d = this.stepBudget;
    this.stepBudget = 0;
    return d;
  }

  get uncertaintyM(): number {
    return Math.min(2.5, 0.3 + this.steps * 0.04);
  }

  /** Unit vector for the current heading (east/north); null if unknown. */
  headingUnit(): Point2D | null {
    if (this.headingRad == null) return null;
    return { x: Math.sin(this.headingRad), y: Math.cos(this.headingRad) };
  }
}
