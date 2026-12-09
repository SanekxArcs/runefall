import { describe, expect, it } from 'vitest';
import {
  LOOK_LIMITS,
  ZERO_LOOK,
  classifyGesture,
  clampLook,
  dampK,
  dragLook,
  easeInOutCubic,
  easeMs,
  isDoubleTap,
  lookPan,
  lookPitch,
  stepLook,
  tapCloseup,
  toggleCloseup,
} from './cameraCtl';

describe('camera look limits', () => {
  it('clamps yaw and tilt and drops non-finite values', () => {
    expect(clampLook({ yaw: 5, tilt: 3 })).toEqual({ yaw: LOOK_LIMITS.yaw, tilt: 1 });
    expect(clampLook({ yaw: -5, tilt: -3 })).toEqual({ yaw: -LOOK_LIMITS.yaw, tilt: -1 });
    expect(clampLook({ yaw: NaN, tilt: Infinity })).toEqual({ yaw: 0, tilt: 0 });
  });
  it('keeps pitch and pan inside their limits', () => {
    expect(lookPitch({ yaw: 0, tilt: 1 })).toBeCloseTo(LOOK_LIMITS.pitch);
    expect(lookPitch({ yaw: 0, tilt: -9 })).toBeCloseTo(-LOOK_LIMITS.pitch);
    expect(lookPan({ yaw: 0, tilt: 1 })).toBeCloseTo(LOOK_LIMITS.pan);
    expect(lookPan({ yaw: 0, tilt: -1 })).toBeGreaterThan(-LOOK_LIMITS.pan);
  });
  it('maps drags to a clamped look', () => {
    const right = dragLook(ZERO_LOOK, 100, 0, 400, 800);
    expect(right.yaw).toBeLessThan(0);
    expect(right.tilt).toBe(0);
    const far = dragLook(ZERO_LOOK, 99999, 99999, 400, 800);
    expect(far).toEqual({ yaw: -LOOK_LIMITS.yaw, tilt: 1 });
    expect(dragLook(ZERO_LOOK, 0, 0, 0, 0)).toEqual(ZERO_LOOK);
  });
});

describe('gestures', () => {
  it('tells taps from drags by the 8px slop', () => {
    expect(classifyGesture(3, 4)).toBe('tap');
    expect(classifyGesture(7.9, 0)).toBe('tap');
    expect(classifyGesture(8, 0)).toBe('drag');
    expect(classifyGesture(-6, 6)).toBe('drag');
  });
  it('detects double taps by time and distance', () => {
    const a = { t: 1000, x: 100, y: 100 };
    expect(isDoubleTap(null, a)).toBe(false);
    expect(isDoubleTap(a, { t: 1200, x: 110, y: 105 })).toBe(true);
    expect(isDoubleTap(a, { t: 1400, x: 100, y: 100 })).toBe(false);
    expect(isDoubleTap(a, { t: 1100, x: 200, y: 100 })).toBe(false);
    expect(isDoubleTap(a, { t: 900, x: 100, y: 100 })).toBe(false);
  });
});

describe('close-ups', () => {
  it('toggles off on the same target', () => {
    expect(toggleCloseup(null, 'hp')).toBe('hp');
    expect(toggleCloseup('hp', 'hp')).toBe(null);
    expect(toggleCloseup('hp', 'foe')).toBe('foe');
    expect(toggleCloseup('tokens', null)).toBe(null);
  });
  it('reads table taps', () => {
    expect(tapCloseup({ die: true, piece: null, half: 'foe' })).toBeUndefined();
    expect(tapCloseup({ die: false, piece: { own: true, kind: 'tokens' }, half: 'own' })).toBe('tokens');
    expect(tapCloseup({ die: false, piece: { own: false, kind: 'hp' }, half: 'foe' })).toBe('foe');
    expect(tapCloseup({ die: false, piece: null, half: 'foe' })).toBe('foe');
    expect(tapCloseup({ die: false, piece: null, half: 'own' })).toBe(null);
    expect(tapCloseup({ die: false, piece: null, half: null })).toBe(null);
  });
});

describe('easing', () => {
  it('damps toward the target and settles exactly', () => {
    expect(dampK(0, 10)).toBe(0);
    expect(dampK(-1, 10)).toBe(0);
    expect(dampK(0.1, 10)).toBeCloseTo(1 - Math.exp(-1));
    let l = { yaw: LOOK_LIMITS.yaw, tilt: 1 };
    for (let i = 0; i < 200; i++) l = stepLook(l, ZERO_LOOK, 1 / 60, 10);
    expect(l).toEqual(ZERO_LOOK);
    // a target beyond the limits is clamped
    expect(stepLook(ZERO_LOOK, { yaw: 9, tilt: 9 }, 10, 10)).toEqual({ yaw: LOOK_LIMITS.yaw, tilt: 1 });
  });
  it('eases in and out and is instant with reduced motion', () => {
    expect(easeInOutCubic(0)).toBe(0);
    expect(easeInOutCubic(1)).toBe(1);
    expect(easeInOutCubic(0.5)).toBeCloseTo(0.5);
    expect(easeInOutCubic(2)).toBe(1);
    expect(easeMs(true)).toBe(0);
    expect(easeMs(false)).toBeGreaterThan(200);
  });
});
