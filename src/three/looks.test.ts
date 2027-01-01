import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { POWERS } from '../engine/data';
import { HP_LIMIT } from '../engine/engine';
import { COSMETICS } from '../ui/cosmetics';
import { COIN_LOOKS, type CoinId } from './coinLooks';
import { COIN_H, COIN_R, coinGeometry } from './coins';
import { GEM_LOOKS, type GemId } from './gemLooks';
import { GEM_REACH, GEM_TOP, gemShapes } from './gems';
import { STONE_LOOKS, type StoneId, runeInk } from './stoneLooks';
import { STONE_BOX, stoneGeometry } from './stones';

// Shapes and colours of coins, life stones and rune stones. Painting needs a browser canvas.

const keys = <T extends string>(o: Record<T, unknown>) => Object.keys(o) as T[];
const box = (g: THREE.BufferGeometry) => {
  g.computeBoundingBox();
  return g.boundingBox!;
};
const tris = (g: THREE.BufferGeometry) => (g.index?.count ?? g.attributes.position.count) / 3;
/** No broken numbers, and the faces look outward: an inside-out shape has a negative volume. */
function sound(g: THREE.BufferGeometry) {
  const p = g.attributes.position;
  expect(Array.from(p.array).every(Number.isFinite)).toBe(true);
  expect(Array.from(g.attributes.normal.array).every(Number.isFinite)).toBe(true);
  const at = (i: number) => new THREE.Vector3().fromBufferAttribute(p as THREE.BufferAttribute, g.index ? g.index.getX(i) : i);
  let volume = 0;
  for (let i = 0; i < tris(g) * 3; i += 3) volume += at(i).dot(at(i + 1).cross(at(i + 2))) / 6;
  expect(volume).toBeGreaterThan(0);
}

const lum = (rgb: number[]) => {
  const [r, g, b] = rgb.map((v) => (v / 255 <= 0.03928 ? v / 255 / 12.92 : ((v / 255 + 0.055) / 1.055) ** 2.4));
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
};
const contrast = (a: number, b: number) => (Math.max(a, b) + 0.05) / (Math.min(a, b) + 0.05);
const ofCss = (css: string) => {
  const c = new THREE.Color(css).convertLinearToSRGB();
  return [c.r * 255, c.g * 255, c.b * 255];
};

describe('looks as data', () => {
  for (const [kind, looks] of [['coin', COIN_LOOKS], ['gem', GEM_LOOKS], ['stone', STONE_LOOKS]] as const)
    it(`${kind}: every look is in the catalogue, with a preview of its own`, () => {
      const listed = COSMETICS.filter((c) => c.kind === kind);
      expect(listed.map((c) => c.id).sort()).toEqual(Object.keys(looks).sort());
      expect(new Set(listed.map((c) => c.swatch)).size).toBe(listed.length);
      for (const c of listed) {
        const svg = decodeURIComponent(/url\("data:image\/svg\+xml,([^"]+)"\)/.exec(c.swatch)![1]);
        expect(svg).not.toMatch(/undefined|NaN/);
        // every tag that opens closes
        expect(svg.match(/<[a-zA-Z]/g)!.length).toBe(svg.match(/\/>|<\//g)!.length);
      }
    });
});

describe('toss coins', () => {
  for (const id of keys<CoinId>(COIN_LOOKS))
    it(`${id}: the size every coin has, flat rims, three groups`, () => {
      const g = coinGeometry(id);
      sound(g);
      const p = g.attributes.position;
      let far = 0;
      let near = 2;
      for (let i = 0; i < p.count; i++) {
        const r = Math.hypot(p.getX(i), p.getZ(i));
        far = Math.max(far, r);
        if (Math.abs(p.getY(i)) < 1e-6) near = Math.min(near, r);
      }
      expect(far).toBeLessThanOrEqual(COIN_R + 1e-6);
      expect(far).toBeGreaterThan(0.97);
      expect(near).toBeGreaterThan(0.9);
      const b = box(g);
      expect([b.min.y, b.max.y]).toEqual([expect.closeTo(-COIN_H / 2, 5), expect.closeTo(COIN_H / 2, 5)]);
      expect(g.groups.map((x) => x.materialIndex)).toEqual([0, 1, 2]);
      // the head is above, the cross below
      const side = (k: number) => p.getY(g.index!.getX(g.groups[k].start));
      expect(side(1)).toBeGreaterThan(0);
      expect(side(2)).toBeLessThan(0);
      expect(tris(g)).toBeLessThan(10_000);
      // the top of the head points to +x and the top of the cross to -x, neither mirrored: the toss lays the coin by that
      const uv = g.attributes.uv;
      for (const [k, way] of [[1, 1], [2, -1]])
        for (let n = 0; n < g.groups[k].count; n += 97) {
          const i = g.index!.getX(g.groups[k].start + n);
          expect(uv.getY(i)).toBeCloseTo(0.5 + (way * p.getX(i)) / 2, 5);
          expect(uv.getX(i)).toBeCloseTo(0.5 + p.getZ(i) / 2, 5);
        }
    });
});

describe('life stones', () => {
  for (const id of keys<GemId>(GEM_LOOKS))
    it(`${id}: rests on the table, stays in its place in the pile, light enough for two full piles`, () => {
      const shapes = gemShapes(id);
      for (const g of shapes) {
        sound(g);
        const b = box(g);
        expect(b.min.y).toBeCloseTo(-0.08, 2);
        expect(b.min.y).toBeGreaterThanOrEqual(-0.0801);
        expect(b.max.y).toBeLessThanOrEqual(GEM_TOP);
        const p = g.attributes.position;
        let far = 0;
        for (let i = 0; i < p.count; i++) far = Math.max(far, Math.hypot(p.getX(i), p.getZ(i)));
        expect(far).toBeLessThanOrEqual(GEM_REACH);
        expect(far).toBeGreaterThan(0.13);
        expect(tris(g) * HP_LIMIT * 2).toBeLessThan(60_000);
      }
    });
});

describe('rune stones', () => {
  for (const id of keys<StoneId>(STONE_LOOKS)) {
    it(`${id}: lies in the place of the slate one; the face is the first group`, () => {
      for (let seed = 1; seed <= 6; seed++) {
        const g = stoneGeometry(id, seed);
        const b = box(g);
        expect(Math.max(-b.min.x, b.max.x)).toBeLessThanOrEqual(STONE_BOX.x + 0.005);
        expect(Math.max(-b.min.y, b.max.y)).toBeLessThanOrEqual(STONE_BOX.y + 0.005);
        expect(b.min.z).toBeGreaterThanOrEqual(STONE_BOX.z0 - 0.001);
        expect(b.max.z).toBeLessThanOrEqual(STONE_BOX.z1 + 0.001);
        // no smaller than the slate one for a finger, give or take a torn edge
        expect(b.max.x - b.min.x).toBeGreaterThan(0.77);
        expect(b.max.y - b.min.y).toBeGreaterThan(1.18);
        expect(Array.from(g.attributes.position.array).every(Number.isFinite)).toBe(true);
        expect(g.groups[0].materialIndex).toBe(0);
        expect(tris(g)).toBeLessThan(12_000);
      }
    });
    it(`${id}: every rune reads on it, by its bed or against the face itself`, () => {
      const { bed, face } = STONE_LOOKS[id];
      for (const p of Object.values(POWERS)) {
        const ink = lum(ofCss(runeInk(id, p.hue).core));
        expect(contrast(ink, lum(bed)), p.id).toBeGreaterThanOrEqual(3);
      }
      // the bed itself cuts the rune out of a pale face
      if (lum(face) > 0.2) expect(contrast(lum(bed), lum(face))).toBeGreaterThanOrEqual(4.5);
    });
  }
  it('no two runes of one look share a colour unless their powers do', () => {
    const all = Object.values(POWERS).map((p) => runeInk('stone-bone', p.hue).core);
    expect(new Set(all).size).toBe(new Set(Object.values(POWERS).map((p) => p.hue)).size);
  });
});
