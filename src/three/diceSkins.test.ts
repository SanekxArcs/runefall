import { describe, expect, it } from 'vitest';
import { DICE_SKINS } from './diceSkins';

const lum = (hex: string) => {
  const n = parseInt(hex.slice(1), 16);
  const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((v) => {
    const c = v / 255;
    return c <= 0.03928 ? c / 12.92 : ((c + 0.055) / 1.055) ** 2.4;
  });
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
};
const contrast = (a: string, b: string) => {
  const [x, y] = [lum(a), lum(b)].sort((p, q) => q - p);
  return (x + 0.05) / (y + 0.05);
};

describe('dice skins', () => {
  for (const [id, s] of Object.entries(DICE_SKINS)) {
    it(`${id}: glyph reads on every part of the face`, () => {
      // body and the darker/lighter edge of the gradient
      expect(contrast(s.ink, s.base[1])).toBeGreaterThanOrEqual(4.5);
      expect(contrast(s.ink, s.base[0])).toBeGreaterThanOrEqual(3);
      expect(contrast(s.ink, s.base[2])).toBeGreaterThanOrEqual(2);
    });
    it(`${id}: gilded border stands out from the face`, () => {
      expect(contrast(s.gild[1], s.base[1])).toBeGreaterThanOrEqual(1.4);
    });
    it(`${id}: gilded border is outlined clearly`, () => {
      // the outline must cut the band out of the gold itself...
      for (const g of s.gild.slice(0, 3)) expect(contrast(s.gildEdge, g)).toBeGreaterThanOrEqual(3);
      expect(contrast(s.gildEdge, s.gild[3])).toBeGreaterThanOrEqual(1.8);
      // ...and the band (or its outline) must separate from every part of the face gradient
      for (const b of s.base) expect(Math.max(contrast(s.gildEdge, b), contrast(s.gild[1], b))).toBeGreaterThanOrEqual(2.5);
    });
  }
  it('amber: the rim is bright gold, lighter than the amber body everywhere', () => {
    const a = DICE_SKINS.amber;
    for (const g of a.gild) expect(lum(g)).toBeGreaterThan(lum(a.base[1]));
    expect(contrast(a.gild[1], a.base[1])).toBeGreaterThanOrEqual(1.8);
  });
});
