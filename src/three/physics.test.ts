import { describe, expect, it } from 'vitest';
import { BOWL_INNER_R, DIE, FLOOR_Y, simulateRoll } from './physics';

describe('dice physics', () => {
  it('settles all dice flat inside the bowl', () => {
    for (let n = 0; n < 15; n++) {
      const t0 = performance.now();
      const r = simulateRoll(0, [0, 1, 2, 3, 4, 5]);
      const ms = performance.now() - t0;
      expect(ms).toBeLessThan(400);
      expect(r.faces).toHaveLength(6);
      r.faces.forEach((f) => expect(f).toBeGreaterThanOrEqual(0));
      r.poses.forEach((p) => {
        expect(Math.hypot(p[0], p[2])).toBeLessThan(BOWL_INNER_R);
        expect(p[1]).toBeLessThan(FLOOR_Y + DIE);
      });
      expect(r.anim.frames.length).toBeGreaterThan(20);
      expect(JSON.stringify(r.anim).length).toBeLessThan(120_000);
    }
  });

  it('gives every face a fair chance', () => {
    const counts = [0, 0, 0, 0, 0, 0];
    for (let n = 0; n < 60; n++) simulateRoll(0, [0, 1, 2, 3, 4, 5]).faces.forEach((f) => counts[f]++);
    counts.forEach((c) => expect(c).toBeGreaterThan(20));
  });
});
