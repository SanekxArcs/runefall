import * as THREE from 'three';
import { describe, expect, it } from 'vitest';
import { HP_LIMIT } from '../engine/engine';
import { COIN_H } from './coins';
import { COIN_SCALE, GEM_R, type Layout, STACK, TALL, WIDE, coinSpot, extent, gemSpot, tokenSpot } from './layout';
import { DIE } from './physics';
import { type CoinFace, type Pose, TOSS_S, carryPose, restQuat, tossPose, tossShot } from './tossCoin';

type Box = [x0: number, x1: number, z0: number, z1: number];
const around = (x: number, z: number, hx: number, hz = hx): Box => [x - hx, x + hx, z - hz, z + hz];
/** The same thing on the other player's side. */
const across = ([x0, x1, z0, z1]: Box): Box => [-x1, -x0, -z1, -z0];
/** Distance from the edge of the coin to a box (negative: they overlap). */
const gap = ([cx, cz]: [number, number], [x0, x1, z0, z1]: Box) =>
  Math.hypot(Math.max(x0 - cx, 0, cx - x1), Math.max(z0 - cz, 0, cz - z1)) - COIN_SCALE;

/** Everything that can lie on one side: the kept dice, gems, 90 tokens and the rune stones. */
function things(l: Layout, cap: number): Record<string, Box[]> {
  return {
    dice: Array.from({ length: 6 }, (_, i) => around(l.row.x0 + i * l.row.step, l.row.z, DIE * 0.6)),
    gems: Array.from({ length: cap }, (_, j) => around(...gemSpot(l, cap, j), GEM_R)),
    tokens: Array.from({ length: 18 }, (_, k) => around(...tokenSpot(l, k * STACK), 0.19)),
    stones: [-1, 0, 1].map((k) => around(l.tablets.x + k * l.tablets.dx, l.tablets.z + k * l.tablets.dz, 0.46, 0.66)),
  };
}

describe('the resting place of the toss coin', () => {
  for (const [name, l, low] of [['wide', WIDE, false], ['low wide', WIDE, true], ['tall', TALL, false]] as const)
    for (const cap of [10, 15, HP_LIMIT])
      it(`is free on the ${name} table with ${cap} health`, () => {
        const c = coinSpot(l, cap, low);
        for (const [what, boxes] of Object.entries(things(l, cap)))
          for (const b of boxes) {
            expect(gap(c, b), `own ${what}`).toBeGreaterThan(0);
            expect(gap(c, across(b)), `their ${what}`).toBeGreaterThan(0);
          }
        // the bowls reach about 1.75 with their ears; a tap within 1.7 of the middle throws the dice
        for (const s of [1, -1]) expect(Math.hypot(c[0] - s * l.bowl[0], c[1] - s * l.bowl[1]) - COIN_SCALE).toBeGreaterThan(1.75);
        // on the winner's half: at most its rim lies on the woven band (0.25 to each side)
        expect(c[1]).toBeGreaterThan(0.25);
        expect(c[1] - COIN_SCALE).toBeGreaterThan(-0.25);
        // in view whenever the whole table is
        const e = extent(l);
        expect(c[0] - COIN_SCALE).toBeGreaterThan(e.x0);
        expect(c[0] + COIN_SCALE).toBeLessThan(e.x1 + 0.4);
      });
});

const top = (q: THREE.Quaternion) => new THREE.Vector3(0, 1, 0).applyQuaternion(q).y;
/** Where the top of the art on the visible face points, for a coin lying flat. */
const artUp = (q: THREE.Quaternion, up: CoinFace) => new THREE.Vector3(up === 0 ? 1 : -1, 0, 0).applyQuaternion(q);

describe('the toss', () => {
  for (const up of [0, 1] as CoinFace[]) {
    it(`ends flat with face ${up} on top`, () => {
      const p = tossPose(TOSS_S, up);
      expect(top(p.quat)).toBeCloseTo(up === 0 ? 1 : -1, 5);
      expect(p.pos.y).toBeCloseTo(COIN_H / 2, 5);
    });
    it(`never sinks into the cloth (face ${up})`, () => {
      for (let t = 0; t < TOSS_S; t += 0.01) expect(tossPose(t, up).pos.y).toBeGreaterThanOrEqual(COIN_H / 2 - 1e-6);
    });
    it(`lies upright for the viewer on either side (face ${up})`, () => {
      for (const az of [0, Math.PI]) {
        const q = restQuat(up, az);
        expect(top(q)).toBeCloseTo(up === 0 ? 1 : -1, 5);
        const away = new THREE.Vector3(0, 0, -1).applyAxisAngle(new THREE.Vector3(0, 1, 0), az);
        expect(artUp(q, up).dot(away)).toBeGreaterThan(0.95);
      }
    });
    it(`is carried over without a jump and keeps face ${up} on top`, () => {
      const p = tossPose(TOSS_S, up);
      const from: Pose = { pos: p.pos.multiplyScalar(COIN_SCALE), quat: p.quat };
      const to: Pose = { pos: new THREE.Vector3(-2.6, (COIN_H / 2) * COIN_SCALE, 0.95), quat: restQuat(up, 0) };
      let was = from;
      for (let t = 0; t <= 2; t += 1 / 120) {
        const now = carryPose(t, from, to);
        expect(now.pos.distanceTo(was.pos)).toBeLessThan(0.1);
        expect(now.pos.y).toBeGreaterThanOrEqual(to.pos.y - 1e-6);
        expect(top(now.quat) * (up === 0 ? 1 : -1)).toBeGreaterThan(0.8);
        was = now;
      }
      expect(was.pos.distanceTo(to.pos)).toBeLessThan(1e-4);
      expect(was.quat.angleTo(to.quat)).toBeLessThan(1e-3);
    });
  }
  it('stands further back on a narrow screen, so the coin fits', () => {
    expect(tossShot(0.46).dist).toBeGreaterThan(tossShot(1.6).dist);
  });
});
