/* ------------------------------------------------------------------ */
/*  Indoor mapper — desktop / preview walk simulator                   */
/*                                                                     */
/*  Separate from real sensor input by design: it only *emits*         */
/*  MovementEvents; the shared pipeline in useIndoorScan consumes      */
/*  them exactly like device-generated events. Bias only affects the   */
/*  SIMULATED sample generator, never real probes.                     */
/* ------------------------------------------------------------------ */

import type { Point2D } from "./types";

export type SimBias = "neutral" | "strong" | "weak";

export class SimWalk {
  /** meters / second */
  speed = 1.1;
  bias: SimBias = "neutral";

  private target: Point2D | null = null;
  private suddenMeters = 0;

  setTarget(p: Point2D): void {
    this.target = p;
  }

  clearTarget(): void {
    this.target = null;
  }

  /** Flip the signal profile for the next ~`m` meters of walking. */
  triggerSudden(m = 3.5): void {
    this.suddenMeters = m;
  }

  /** The bias the sample generator should use *right now*. */
  effectiveBias(): SimBias {
    if (this.suddenMeters > 0) {
      if (this.bias === "strong") return "weak";
      if (this.bias === "weak") return "strong";
      return "weak";
    }
    return this.bias;
  }

  /**
   * Advance one frame. Emits a MovementEvent toward the current target;
   * when idle (no user target), picks a random waypoint so prompts,
   * trail rendering and guidance can be exercised hands-free.
   */
  update(dtSeconds: number, pos: Point2D): { dx: number; dy: number; ts: number } | null {
    if (this.suddenMeters > 0) {
      this.suddenMeters = Math.max(0, this.suddenMeters - this.speed * dtSeconds);
    }

    if (!this.target) {
      this.target = {
        x: Math.max(-13, Math.min(13, pos.x + Math.random() * 10 - 5)),
        y: Math.max(-13, Math.min(13, pos.y + Math.random() * 10 - 5)),
      };
    }

    const dx = this.target.x - pos.x;
    const dy = this.target.y - pos.y;
    const dist = Math.hypot(dx, dy);
    if (dist < 0.05) {
      this.target = null;
      return null;
    }
    const step = Math.min(dist, this.speed * dtSeconds);
    return { dx: (dx / dist) * step, dy: (dy / dist) * step, ts: Date.now() };
  }

  /** One discrete step along the current heading (for manual testing). */
  singleStep(pos: Point2D, headingRad: number | null, meters = 0.6): { dx: number; dy: number; ts: number } {
    const h = headingRad ?? Math.random() * Math.PI * 2;
    return { dx: Math.sin(h) * meters, dy: Math.cos(h) * meters, ts: Date.now() };
  }
}
