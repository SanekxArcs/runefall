import { describe, expect, it } from 'vitest';
import { pixelRatio } from './gfx';

describe('pixelRatio', () => {
  it('draws at full sharpness without limits, up to 2', () => {
    expect(pixelRatio('max', 3440, 1440, 1)).toBe(1);
    expect(pixelRatio('max', 390, 844, 3)).toBe(2);
  });
  it('keeps the lighter levels within their budget on any screen, and never blurs past a half', () => {
    for (const [w, h, d] of [[390, 844, 3], [1920, 1080, 1], [3440, 1440, 1.5], [7680, 4320, 2]]) {
      const low = pixelRatio('low', w, h, d);
      const save = pixelRatio('save', w, h, d);
      expect(save).toBeLessThanOrEqual(low);
      expect(low).toBeLessThanOrEqual(Math.min(d, 1.5));
      expect(save).toBeGreaterThanOrEqual(0.5);
    }
    expect(1920 * 1080 * pixelRatio('low', 1920, 1080, 1) ** 2).toBeLessThan(1_110_000);
  });
  it('survives a canvas without a size', () => expect(pixelRatio('low', 0, 0, 1)).toBe(1));
});
