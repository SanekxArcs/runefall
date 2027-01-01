import { MAX_HP } from '../engine/data';
import { BOWL_INNER_R } from './physics';

// Where everything lies on the match table. Plain numbers (no three.js), so it is cheap to unit test.
// Positions are given for seat 0 (the near side, +z); seat 1 is mirrored through the centre.

export interface Layout {
  bowl: [number, number];
  row: { z: number; x0: number; step: number };
  gems: { x: number; z: number; cols: number; d: number };
  tokens: { x: number; z: number; cols: number; d: number };
  tablets: { x: number; z: number; dx: number; dz: number };
  /** Where the toss coin lies for the whole game, on the side of whoever won the toss (see coinSpot). */
  coin: { x: number; z: number };
  /** The same on a low screen (a phone on its side). */
  coinLow?: { x: number; z: number };
  cam: { y: number; z: number; fov: number; look: number };
}

export const WIDE: Layout = {
  bowl: [0, 2.7],
  row: { z: 0.72, x0: -1.75, step: 0.7 },
  gems: { x: -4.3, z: 2.7, cols: 5, d: 0.42 },
  tokens: { x: 3.55, z: 1.55, cols: 4, d: 0.46 },
  tablets: { x: 3.55, z: 2.95, dx: 0.98, dz: 0 },
  // between the kept dice and the gem pile
  coin: { x: -2.6, z: 0.95 },
  // there the action panel reaches down to that place on the far side: lie past the tokens instead
  coinLow: { x: 4.95, z: 0.95 },
  cam: { y: 10.4, z: 7.4, fov: 40, look: 0.45 },
};
// Phones: gems and tokens on the left, the bowl in the middle, rune tablets in a column on the right,
// so the table is about as wide as a phone screen is.
export const TALL: Layout = {
  bowl: [0.12, 2.65],
  row: { z: 0.62, x0: -1.6, step: 0.64 },
  gems: { x: -2.42, z: 2.55, cols: 3, d: 0.4 },
  tokens: { x: -2.45, z: 4.4, cols: 3, d: 0.44 },
  tablets: { x: 2.38, z: 2.75, dx: 0, dz: 1.3 },
  // in front of the gem pile, next to the kept dice
  coin: { x: -2.48, z: 0.62 },
  cam: { y: 17.5, z: 6.2, fov: 42, look: 0.5 },
};

/** Tokens in one stack. */
export const STACK = 5;
/** Radius of the toss coin on the table (it is built at radius 1). */
export const COIN_SCALE = 0.4;
/** Canvas height (px) under which a screen is low. */
export const LOW_H = 500;
/** Radius of a gem with its random size and offset. */
export const GEM_R = 0.21;

/** Seat-0 table extents for a layout: x range and how far from the centre line it reaches. */
export function extent(l: Layout) {
  const R = BOWL_INNER_R + 0.3;
  const xs = [l.bowl[0] - R, l.bowl[0] + R, l.row.x0 - 0.3, l.row.x0 + 5 * l.row.step + 0.3];
  xs.push(l.gems.x - (l.gems.cols / 2) * l.gems.d - 0.1, l.gems.x + (l.gems.cols / 2) * l.gems.d + 0.1);
  xs.push(l.tokens.x - (l.tokens.cols / 2) * l.tokens.d, l.tokens.x + (l.tokens.cols / 2) * l.tokens.d);
  xs.push(l.tablets.x - l.tablets.dx - 0.45, l.tablets.x + l.tablets.dx + 0.45);
  const zs = [l.bowl[1] + R, l.gems.z + 1.1, l.tokens.z + 0.3, l.tablets.z + l.tablets.dz + 0.65];
  return { x0: Math.min(...xs), x1: Math.max(...xs), z1: Math.max(...zs) };
}

/**
 * Rows of the gem pile: `base` is the usual pile (MAX_HP gems), `extra` how many more (or, for a
 * smaller game, fewer: negative) rows a game with `cap` full health needs. Extra rows grow toward the
 * middle of the table, so the far edge (which the camera framing uses) stays where it was.
 */
export function gemRows(l: Layout, cap: number) {
  const base = Math.ceil(MAX_HP / l.gems.cols);
  return { base, extra: Math.ceil(cap / l.gems.cols) - base };
}
/** Seat-0 place [x, z] of gem `j`, without its small random offset. */
export function gemSpot(l: Layout, cap: number, j: number): [number, number] {
  const g = l.gems;
  const { base, extra } = gemRows(l, cap);
  const col = j % g.cols;
  const row = Math.floor(j / g.cols) - extra;
  return [g.x + (col - (g.cols - 1) / 2) * g.d + (row % 2 ? g.d * 0.25 : 0), g.z + (row - (base - 1) / 2) * g.d];
}
/** Seat-0 place [x, z] of the toss coin: a tall pile of gems pushes it toward the centre band. */
export function coinSpot(l: Layout, cap: number, low = false): [number, number] {
  const c = (low && l.coinLow) || l.coin;
  return [c.x, Math.min(c.z, gemSpot(l, cap, 0)[1] - GEM_R - COIN_SCALE - 0.02)];
}
/** Seat-0 place [x, z] of the stack token `k` belongs to. */
export function tokenSpot(l: Layout, k: number): [number, number] {
  const t = l.tokens;
  const stack = Math.floor(k / STACK);
  return [t.x + ((stack % t.cols) - (t.cols - 1) / 2) * t.d, t.z - Math.floor(stack / t.cols) * t.d];
}
