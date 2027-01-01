import type { Gfx } from '../ui/prefs';

/** What a graphics level means for the 3D table. */
export interface GfxPlan {
  /** Smooths edges; part of the WebGL context, so it takes a new scene to change. */
  antialias: boolean;
  shadow: number;
  /** Shortest time between frames while something moves and while only the fire does, in ms. */
  moveMs: number;
  idleMs: number;
  /** Firelight and motes; without them a table at rest draws nothing. */
  alive: boolean;
}
export const GFX_PLAN: Record<Gfx, GfxPlan> = {
  // no limits: every frame the screen can show
  max: { antialias: true, shadow: 2048, moveMs: 0, idleMs: 0, alive: true },
  low: { antialias: false, shadow: 1024, moveMs: 0, idleMs: 48, alive: true },
  // a little under 1/30 s, so that a 60 Hz screen draws every second frame and not every third
  save: { antialias: false, shadow: 1024, moveMs: 28, idleMs: 0, alive: false },
};

/** The most pixels the lighter levels draw: a large monitor must not undo them. */
const BUDGET = { low: 1_100_000, save: 800_000 };
/** Their sharpness at most; over 1 for phones, whose small canvas shows every step of an edge. */
const SHARP = { low: 1.5, save: 1.25 };

/** Canvas pixels per CSS pixel for a canvas of `w` by `h`. */
export function pixelRatio(gfx: Gfx, w: number, h: number, device: number): number {
  // over 2 the eye gains nothing, while the work still grows
  if (gfx === 'max') return Math.min(device, 2);
  return Math.max(0.5, Math.min(device, SHARP[gfx], Math.sqrt(BUDGET[gfx] / Math.max(1, w * h))));
}
