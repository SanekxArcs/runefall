// Pure helpers for the player-driven camera: look-around limits, gesture classification,
// close-up toggling and easing. No three.js here, so it is cheap to unit test.

const DEG = Math.PI / 180;

/** How far the player may look around from the framed view. */
export const LOOK_LIMITS = {
  /** orbit left/right around the framed point (radians) */
  yaw: 25 * DEG,
  /** camera elevation change (radians); positive tilt lowers the camera */
  pitch: 12 * DEG,
  /** how far the look point may slide toward the opponent, as a share of the camera distance */
  pan: 0.09,
};

/** Look-around offset. yaw in radians, tilt in [-1, 1] (drives pitch and pan together). */
export interface Look {
  yaw: number;
  tilt: number;
}
export const ZERO_LOOK: Look = Object.freeze({ yaw: 0, tilt: 0 });

const clamp = (v: number, lo: number, hi: number) => (Number.isFinite(v) ? Math.max(lo, Math.min(hi, v)) : 0);

export function clampLook(l: Look): Look {
  return { yaw: clamp(l.yaw, -LOOK_LIMITS.yaw, LOOK_LIMITS.yaw), tilt: clamp(l.tilt, -1, 1) };
}

/** Pitch offset (radians) for a tilt: positive tilt lowers the camera to see further across. */
export const lookPitch = (l: Look) => clamp(l.tilt, -1, 1) * LOOK_LIMITS.pitch;
/** Pan toward the opponent (share of camera distance); only a little the other way. */
export const lookPan = (l: Look) => {
  const t = clamp(l.tilt, -1, 1);
  return (t > 0 ? t : t * 0.3) * LOOK_LIMITS.pan;
};

/**
 * Look offset after dragging (dx, dy) px from where the drag started, on a w x h canvas.
 * Half a screen width sweeps the whole yaw range one way; dragging down (pulling the table
 * toward you) tilts toward the opponent's side.
 */
export function dragLook(start: Look, dx: number, dy: number, w: number, h: number): Look {
  const sw = Math.max(1, w) * 0.5;
  const sh = Math.max(1, h) * 0.4;
  return clampLook({ yaw: start.yaw - (dx / sw) * LOOK_LIMITS.yaw, tilt: start.tilt + dy / sh });
}

/** A pointer that moved less than this (px) between down and up is a tap. */
export const TAP_SLOP = 8;
export type Gesture = 'tap' | 'drag';
export function classifyGesture(dx: number, dy: number, slop = TAP_SLOP): Gesture {
  return Math.hypot(dx, dy) < slop ? 'tap' : 'drag';
}

export interface TapMark {
  t: number;
  x: number;
  y: number;
}
/** Second tap close enough in time and place to the first one. */
export function isDoubleTap(prev: TapMark | null, cur: TapMark, maxMs = 320, maxPx = 32): boolean {
  if (!prev) return false;
  const dt = cur.t - prev.t;
  return dt >= 0 && dt <= maxMs && Math.hypot(cur.x - prev.x, cur.y - prev.y) <= maxPx;
}

export type Closeup = 'hp' | 'tokens' | 'foe';
/** Tapping the target that is already shown goes back to the normal view. */
export function toggleCloseup(cur: Closeup | null, next: Closeup | null): Closeup | null {
  return next === null || cur === next ? null : next;
}

/** What a tap on the table means for the camera. */
export interface TableTap {
  /** a die was hit (clickable or not): the camera leaves it alone */
  die: boolean;
  /** own/foe gem or token hit, if any */
  piece: { own: boolean; kind: 'hp' | 'tokens' } | null;
  /** which half of the table the ray hit, from the viewer: null when it missed the table */
  half: 'own' | 'foe' | null;
}
/** The close-up a table tap asks for: a target, `null` to go back, or `undefined` to do nothing. */
export function tapCloseup(tap: TableTap): Closeup | null | undefined {
  if (tap.die) return undefined;
  if (tap.piece) return tap.piece.own ? tap.piece.kind : 'foe';
  if (tap.half === 'foe') return 'foe';
  return null;
}

/** Share of the remaining distance covered in dt seconds by an exponential follow at `rate`/s. */
export function dampK(dt: number, rate: number): number {
  if (!(dt > 0) || !(rate > 0)) return 0;
  return 1 - Math.exp(-dt * rate);
}

export function stepLook(cur: Look, target: Look, dt: number, rate: number): Look {
  const k = dampK(dt, rate);
  const t = clampLook(target);
  const next = { yaw: cur.yaw + (t.yaw - cur.yaw) * k, tilt: cur.tilt + (t.tilt - cur.tilt) * k };
  // settle exactly, so render-on-demand can go idle
  if (Math.abs(next.yaw - t.yaw) < 1e-4 && Math.abs(next.tilt - t.tilt) < 1e-3) return t;
  return next;
}

export const lookSettled = (a: Look, b: Look) => a.yaw === b.yaw && a.tilt === b.tilt;

/** Close-up ease length in scene-clock ms (the scene clock already runs `speed` times faster). */
export const CLOSEUP_MS = 350;
export function easeMs(reducedMotion: boolean): number {
  return reducedMotion ? 0 : CLOSEUP_MS;
}

export const easeInOutCubic = (t: number) => {
  const x = Math.max(0, Math.min(1, t));
  return x < 0.5 ? 4 * x * x * x : 1 - Math.pow(-2 * x + 2, 3) / 2;
};
