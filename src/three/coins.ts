import * as THREE from 'three';
import { coinFaceMaterial } from './coinArt';
import type { CoinId } from './coinLooks';
import { rng } from './paint';
import { coinEdgeTexture, coinFaceTextures } from './textures';

// The toss coin: the bust on its top side (+y), the cross on the other. Built at radius 1; scale
// the mesh to put it on the match table. Nothing of a coin is outside COIN_R and COIN_H, and its
// flat rims are exactly COIN_H apart, so every coin lies, spins and rattles the same way.

export const COIN_R = 1;
export const COIN_H = 0.09;

const TAU = Math.PI * 2;
type Sculpted = Exclude<CoinId, 'coin-silver'>;

interface Body {
  /** How far the outline is from the middle, 0.9..1, by angle. */
  out: (a: number) => number;
  /** Width of the raised rim and how deep the field lies inside it. */
  rim: number;
  sink: number;
  /** How much of the edge is rounded off: 0 a straight cut, 1 a pebble. */
  round: number;
  edge: { color: string; metalness: number; roughness: number; envMapIntensity: number };
  /** Ribs, twists or ridges of the edge: moves it inward, 0..1. */
  cut?: (a: number, y: number) => number;
}

const wavy = (seed: number, n: number, deep: number) => {
  const r = rng(seed);
  const at = Array.from({ length: n }, () => r() * deep);
  return (a: number) => {
    const x = (((a / TAU) % 1) + 1) % 1;
    const i = Math.floor(x * n);
    const u = x * n - i;
    return 1 - (at[i] + (at[(i + 1) % n] - at[i]) * u * u * (3 - 2 * u));
  };
};
/** Chopped out of a bar with straight cuts. */
const chopped = (seed: number, n: number) => {
  const r = rng(seed);
  const side = Array.from({ length: n }, () => 0.945 + r() * 0.02);
  return (a: number) => {
    const x = (((a / TAU) % 1) + 1) % 1;
    const k = Math.min(n - 1, Math.floor(x * n));
    return Math.min(1, side[k] / Math.cos((x - (k + 0.5) / n) * TAU));
  };
};

const pebble = chopped(14, 13);
const chips = wavy(12, 40, 0.014);

const BODY: Record<Sculpted, Body> = {
  // a cast rope runs round the edge
  'coin-bronze': {
    out: wavy(3, 9, 0.012),
    rim: 0.16,
    sink: 0.012,
    round: 0.5,
    cut: (a, y) => 0.5 + 0.5 * Math.sin(a * 44 + y * 60),
    edge: { color: '#9a6232', metalness: 0.85, roughness: 0.42, envMapIntensity: 2.2 },
  },
  'coin-iron': { out: chopped(8, 11), rim: 0.05, sink: 0.004, round: 0.35, edge: { color: '#4a4b4f', metalness: 0.8, roughness: 0.55, envMapIntensity: 2 } },
  'coin-raven': { out: wavy(5, 8, 0.01), rim: 0.19, sink: 0.014, round: 0.3, edge: { color: '#3b3a52', metalness: 0.9, roughness: 0.34, envMapIntensity: 2.4 } },
  'coin-rune': { out: (a) => pebble(a) * chips(a), rim: 0.1, sink: 0.004, round: 1, edge: { color: '#8f8f8c', metalness: 0, roughness: 0.9, envMapIntensity: 0.5 } },
  // links of a chain
  'coin-wolf': {
    out: () => 1,
    rim: 0.17,
    sink: 0.014,
    round: 0.45,
    cut: (a) => Math.pow(Math.abs(Math.sin(a * 20)), 3),
    edge: { color: '#a9b4c8', metalness: 0.95, roughness: 0.26, envMapIntensity: 2.4 },
  },
  'coin-bone': { out: wavy(21, 7, 0.05), rim: 0.06, sink: 0, round: 0.8, edge: { color: '#a87c48', metalness: 0, roughness: 0.5, envMapIntensity: 0.7 } },
  // reeded, like money nobody may clip
  'coin-gold': {
    out: () => 1,
    rim: 0.15,
    sink: 0.016,
    round: 0.25,
    cut: (a) => 0.5 + 0.5 * Math.sin(a * 64),
    edge: { color: '#dc9c34', metalness: 0.95, roughness: 0.24, envMapIntensity: 2.4 },
  },
};
const FACE_ENV: Record<Sculpted, number> = { 'coin-bronze': 2.3, 'coin-iron': 2.3, 'coin-raven': 2.6, 'coin-rune': 0.5, 'coin-wolf': 2.5, 'coin-bone': 0.7, 'coin-gold': 2.4 };

/**
 * The body of a coin; groups as in a cylinder: edge, top, bottom. Turned over by its horizontal
 * axis (the way it is tossed) the picture of the other side stands upright too.
 */
export function coinGeometry(id: Sculpted) {
  const { out, rim, sink, round, cut } = BODY[id];
  const SEGS = 192;
  const half = COIN_H / 2;
  const bevel = 0.008 + round * 0.034;
  const geo = new THREE.BufferGeometry();
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  const strip = (rows: ((a: number) => [r: number, y: number])[], lay: (x: number, y: number, z: number, a: number) => [number, number]) => {
    const start = idx.length;
    const first = pos.length / 3;
    for (const row of rows)
      for (let i = 0; i <= SEGS; i++) {
        const a = ((i % SEGS) / SEGS) * TAU;
        const [r, y] = row(a);
        const x = r * Math.sin(a);
        const z = r * Math.cos(a);
        pos.push(x, y, z);
        uv.push(...lay(x, y, z, (i / SEGS) * TAU));
      }
    const n = SEGS + 1;
    for (let j = 0; j < rows.length - 1; j++)
      for (let i = 0; i < SEGS; i++) {
        const k = first + j * n + i;
        idx.push(k, k + n, k + 1, k + 1, k + n, k + n + 1);
      }
    return [start, idx.length - start] as const;
  };
  const flat = (way: 1 | -1) => {
    const y = way * half;
    const rows: ((a: number) => [number, number])[] = [
      () => [0, y - way * sink],
      (a) => [out(a) * 0.5, y - way * sink],
      (a) => [out(a) * (1 - rim), y - way * sink],
      (a) => [out(a) * (1 - rim) + 0.02, y],
      (a) => [out(a) - bevel, y],
    ];
    return way > 0 ? rows : rows.reverse();
  };
  const skin: ((a: number) => [number, number])[] = [];
  for (let j = 0; j <= 10; j++) {
    const t = (j / 10) * Math.PI;
    const y = Math.cos(t);
    // from the top rim round to the bottom one
    const h = Math.sign(y) * Math.min(half, half - bevel + bevel * Math.abs(y));
    skin.push((a) => [out(a) - bevel + bevel * Math.sin(t) - (cut && j > 1 && j < 9 ? cut(a, y * half) * 0.014 : 0), j === 5 ? 0 : h]);
  }
  // u runs to +z and v to +x on top; below, +z turns into -z
  const groups = [
    strip(skin, (_x, y, _z, a) => [(a / TAU) * 12, y / COIN_H + 0.5]),
    strip(flat(1), (x, _y, z) => [z / 2 + 0.5, x / 2 + 0.5]),
    strip(flat(-1), (x, _y, z) => [-z / 2 + 0.5, x / 2 + 0.5]),
  ];
  geo.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  geo.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  geo.setIndex(idx);
  groups.forEach(([from, n], k) => geo.addGroup(from, n, k));
  geo.computeVertexNormals();
  return geo;
}

function silverPenny() {
  const bust = coinFaceTextures('bust');
  const cross = coinFaceTextures('cross');
  const metal = { metalness: 0.85, roughness: 0.42, bumpScale: 3, envMapIntensity: 2.6 };
  const coin = new THREE.Mesh(new THREE.CylinderGeometry(COIN_R, COIN_R * 0.99, COIN_H, 96, 1), [
    new THREE.MeshStandardMaterial({ map: coinEdgeTexture(), metalness: 0.9, roughness: 0.45 }),
    new THREE.MeshStandardMaterial({ map: bust.map, bumpMap: bust.bump, ...metal }),
    new THREE.MeshStandardMaterial({ map: cross.map, bumpMap: cross.bump, ...metal }),
  ]);
  // hammered coins are never perfectly round
  coin.scale.set(1, 1, 0.97);
  return coin;
}

function sculptedCoin(id: Sculpted) {
  const faces = (['bust', 'cross'] as const).map((side) => {
    const m = coinFaceMaterial(id, side);
    m.envMapIntensity = FACE_ENV[id];
    return m;
  });
  return new THREE.Mesh(coinGeometry(id), [new THREE.MeshStandardMaterial(BODY[id].edge), ...faces]);
}

/** A coin in one look. The caller owns it: free it with disposeTree. */
export function buildCoin(id: CoinId): THREE.Mesh {
  const coin = id === 'coin-silver' ? silverPenny() : sculptedCoin(id);
  coin.castShadow = true;
  coin.receiveShadow = true;
  return coin;
}
