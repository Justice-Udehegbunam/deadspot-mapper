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
  private lastMag = 9.81;
  private attached = false;
  /** True once an absolute-true-North reading has been seen: ordinary
   *  Android `deviceorientation.alpha` is relative to the handset's
   *  initial pose and must never overwrite it. */
  private hasTrueNorth = false;

  private onMotion = (e: Event) => {
    const me = e as DeviceMotionEvent;
    const a = me.accelerationIncludingGravity;
    if (!a || a.x == null) return;
    const mag = Math.hypot(a.x, a.y ?? 0, a.z ?? 0);
    const now = performance.now();
    // Rising-edge peak detector + 280 ms refractory ⇒ one step per swing.
    if (mag > 10.6 && this.lastMag <= 10.6 && now - this.lastStepTs > 280) {
      this.lastStepTs = now;
      this.steps++;
      this.stepBudget += STRIDE_M;
    }
    this.lastMag = mag;
  };

  private onOrientation = (e: Event) => {
    const oe = e as DeviceOrientationEvent & { webkitCompassHeading?: number };
    if (typeof oe.webkitCompassHeading === "number" || oe.absolute === true) {
      this.hasTrueNorth = true;
    }
    // Once true North is known, relative alpha must not clobber it.
    if (this.hasTrueNorth && typeof oe.webkitCompassHeading !== "number" && oe.absolute !== true) return;
    this.applyHeading(oe);
  };

  private onOrientationAbsolute = (e: Event) => {
    // Android Chrome only reports true North on this separate event.
    this.hasTrueNorth = true;
    this.applyHeading(e as DeviceOrientationEvent & { webkitCompassHeading?: number });
  };

  private applyHeading(oe: DeviceOrientationEvent & { webkitCompassHeading?: number }): void {
    let deg: number | null = null;
    if (typeof oe.webkitCompassHeading === "number") {
      deg = oe.webkitCompassHeading; // iOS: 0..360 clockwise from North
    } else if (oe.alpha != null) {
      // W3C alpha is counter-clockwise from North, so invert and normalise
      // (alpha=0 → 360° ≡ 0°, not a displayed "360°" heading).
      deg = 360 - (((oe.alpha % 360) + 360) % 360);
    }
    if (deg != null && Number.isFinite(deg)) {
      this.headingRad = ((deg % 360) * Math.PI) / 180;
    }
  }

  start(): void {
    if (this.attached || typeof window === "undefined") return;
    window.addEventListener("devicemotion", this.onMotion, { passive: true });
    window.addEventListener("deviceorientation", this.onOrientation, { passive: true });
    // Unsupported on iOS/Safari (ignore silently); on Android Chrome this
    // is the ONLY source of true-North bearing.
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
