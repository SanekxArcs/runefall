import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { BOWL_LOOKS, type BowlId } from './bowlLooks';
import { BOWL_REACH, BOWL_TOP, FLOOR_MID_V, buildBowl, insideGeometry } from './bowls';
import { DICE_SKINS } from './diceSkins';
import { BOWL_INNER_R, DIE, FLOOR_Y } from './physics';

// shapes only: painting the materials needs a browser canvas
const plain = new Proxy({}, { get: () => new THREE.MeshStandardMaterial() }) as Record<string, THREE.MeshStandardMaterial>;
const build = (id: BowlId, seed = 0) => buildBowl({ id, mats: plain }, seed).children as THREE.Mesh[];
const ids = Object.keys(BOWL_LOOKS) as BowlId[];

const lum = ([r, g, b]: number[]) => {
  const ch = [r, g, b].map((v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
};
const rgb = (hex: string) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const contrast = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);

describe('bowls', () => {
  const inside = build('bowl-ash')[0].geometry.attributes.position.array;
  for (const id of ids)
    for (const seed of [0, 1])
      it(`${id} (${seed}): same inside as every bowl, nothing in the way of the dice, fits its place`, () => {
        const parts = build(id, seed);
        expect(parts[0].name).toBe('inside');
        expect(parts[0].geometry.attributes.position.array).toEqual(inside);
        let tris = 0;
        for (const m of parts) {
          const p = m.geometry.attributes.position;
          tris += (m.geometry.index?.count ?? p.count) / 3;
          for (let i = 0; i < p.count; i++) {
            const r = Math.hypot(p.getX(i), p.getZ(i));
            const y = p.getY(i);
            if (![r, y].every(Number.isFinite)) throw new Error(`${m.name}: broken point`);
            if (y > FLOOR_Y + 0.06 && r < BOWL_INNER_R - 0.03) throw new Error(`${m.name} reaches the dice: r ${r}, y ${y}`);
            if (r > BOWL_REACH || y > BOWL_TOP || y < -0.001) throw new Error(`${m.name} sticks out: r ${r}, y ${y}`);
          }
        }
        // two bowls on the table, on phones too
        expect(tris).toBeLessThan(16_000);
        expect(parts.length).toBeLessThanOrEqual(5);
      });

  it('floor ornaments painted round FLOOR_MID_V sit in the middle of the bowl', () => {
    for (const seed of [0, 1]) {
      const uv = insideGeometry(seed).attributes.uv;
      // the first point of the profile is the middle of the floor; textures count v from the bottom
      expect(uv.getX(0)).toBeCloseTo(0.5, 2);
      expect(1 - uv.getY(0)).toBeCloseTo(FLOOR_MID_V, 2);
    }
  });

  it('the inside is as high as the dice in it', () => {
    expect(Math.max(...Array.from(inside).filter((_, i) => i % 3 === 1))).toBeGreaterThan(FLOOR_Y + DIE);
  });

  // the ash bowl is the measure: in no new bowl is the hardest dice skin harder to see than in it
  const worst = (id: BowlId) => Math.min(...Object.values(DICE_SKINS).map((s) => contrast(lum(BOWL_LOOKS[id].inside), lum(rgb(s.base[1])))));
  for (const id of ids) it(`${id}: every dice skin stands out from the inside`, () => expect(worst(id)).toBeGreaterThanOrEqual(worst('bowl-ash')));
});
