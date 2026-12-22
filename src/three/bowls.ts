import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { setAurora } from './aurora';
import { BOWL_LOOKS, type BowlId } from './bowlLooks';
import { BOWL_INNER_R, FLOOR_Y } from './physics';
import { RELIEF, canvas, cells, colorTex, dataTex, fbm, heightOf, noise2, normalCanvas, paintPixels, plait, rng } from './paint';

// The dice bowls. Every bowl has the same inside (`insideGeometry`), which matches the physics
// walls: a look never changes a throw. What differs is outside it: silhouette, material, ornament.
// Rules for a new bowl: nothing above the floor closer than BOWL_INNER_R to the middle, nothing
// wider than BOWL_REACH or higher than BOWL_TOP (the kept dice and gems lie right beside it).

export const BOWL_REACH = 1.74;
export const BOWL_TOP = 0.8;

type Mats = Record<string, THREE.MeshStandardMaterial>;
/** A bowl's materials, shared by both bowls on the table. */
export interface BowlKit {
  id: BowlId;
  mats: Mats;
}

const R = BOWL_INNER_R;
const TAU = Math.PI * 2;

// ---------- shapes ----------

interface Turn {
  segs?: number;
  /** Rounds the profile into this many steps; without it the profile keeps its corners. */
  curve?: number;
  /** Moves a point off the plain circle: gets angle, radius and height, returns radius and height. */
  move?: (a: number, r: number, y: number) => [number, number];
  /** `s` runs 0..1 along the profile. */
  uv: (a: number, s: number, x: number, y: number, z: number) => [number, number];
  /** Baked shade, 0..1. */
  shade?: (r: number, y: number, a: number) => number;
}

/** A turned shape. Profiles run from the foot up the outside and over the rim, so they face out. */
function turn(profile: [number, number][], o: Turn) {
  const pts = profile.map(([r, y]) => new THREE.Vector2(r, y));
  const line = o.curve ? new THREE.SplineCurve(pts).getPoints(o.curve) : pts;
  const n = line.length;
  const segs = o.segs ?? 96;
  const along = [0];
  for (let j = 1; j < n; j++) along.push(along[j - 1] + line[j].distanceTo(line[j - 1]));
  const geo = new THREE.LatheGeometry(line, segs);
  const pos = geo.attributes.position as THREE.BufferAttribute;
  const uv = geo.attributes.uv as THREE.BufferAttribute;
  const col = new Float32Array(pos.count * 3);
  for (let i = 0; i <= segs; i++)
    for (let j = 0; j < n; j++) {
      const k = i * n + j;
      const a = (i / segs) * TAU;
      let r = line[j].x;
      let y = line[j].y;
      if (o.move) {
        [r, y] = o.move(i === segs ? 0 : a, r, y);
        pos.setXYZ(k, r * Math.sin(a), y, r * Math.cos(a));
      }
      uv.setXY(k, ...o.uv(a, along[j] / along[n - 1], pos.getX(k), y, pos.getZ(k)));
      col.fill(o.shade ? o.shade(r, y, a) : 1, k * 3, k * 3 + 3);
    }
  geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
  if (o.move) {
    geo.computeVertexNormals();
    // the first and the last column are the same place: join their normals
    const nor = geo.attributes.normal as THREE.BufferAttribute;
    const q = new THREE.Vector3();
    const w = new THREE.Vector3();
    for (let j = 0; j < n; j++) {
      q.fromBufferAttribute(nor, j).add(w.fromBufferAttribute(nor, segs * n + j)).normalize();
      nor.setXYZ(j, q.x, q.y, q.z);
      nor.setXYZ(segs * n + j, q.x, q.y, q.z);
    }
  }
  return geo;
}

/** Texture laid on from above, turned a little for each bowl; it never leaves one tile. */
const fromAbove = (seed: number) => {
  const c = Math.cos(seed * 0.5);
  const s = Math.sin(seed * 0.5);
  return (x: number, y: number, z: number): [number, number] => [(x * c - z * s) * 0.26 + 0.5, (x * s + z * c) * 0.26 + y * 0.2 + 0.5];
};

/**
 * Where the middle of the floor falls on a painter's canvas (u is 0.5). `fromAbove` slides the
 * texture up with height, and a canvas counts v from its top, so the slide is taken away here.
 */
export const FLOOR_MID_V = 0.5 - FLOOR_Y * 0.2;

/** The inside of every bowl: floor and wall are one curve, corners and the foot of the wall sit in shade. */
export function insideGeometry(seed = 0) {
  const lay = fromAbove(seed);
  return turn(
    [[0.001, FLOOR_Y], [R * 0.45, FLOOR_Y], [R * 0.84, FLOOR_Y + 0.002], [R - 0.04, FLOOR_Y + 0.05], [R + 0.045, 0.3], [R + 0.1, 0.585]],
    {
      curve: 20,
      uv: (_a, _s, x, y, z) => lay(x, y, z),
      shade: (r, y) => {
        const wall = Math.min(1, Math.max(0, (y - FLOOR_Y) / 0.45));
        const corner = Math.exp(-Math.pow((r - R) / 0.24, 2)) * (1 - wall);
        return 0.92 - corner * 0.62 - (wall > 0 ? 0.12 * (1 - wall) : 0);
      },
    },
  );
}

/** Copies of a small part set round the bowl, joined into one mesh. */
function ring(n: number, part: (k: number) => THREE.BufferGeometry, turnBy = 0) {
  const parts = Array.from({ length: n }, (_, k) => part(k).rotateY(turnBy + (k / n) * TAU));
  const g = mergeGeometries(parts)!;
  parts.forEach((p) => p.dispose());
  return g;
}
const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
/** Outsides are darker toward the table. */
const ground = (_r: number, y: number) => 0.38 + 0.6 * Math.min(1, y / 0.45);

type Part = [geo: THREE.BufferGeometry, mat: string];

const bump = (x: number, mid: number, wide: number) => Math.exp(-Math.pow((x - mid) / wide, 2));

/** Distance of the serpent's spine from the middle of the bowl. */
const SPINE = R + 0.33;
interface Coil {
  from: number;
  to: number;
  steps: number;
  /** Half width, half height, height above the table and sideways sway at 0..1 along the piece. */
  at: (s: number) => { w: number; h: number; y: number; out: number };
}
/** A closed tube laid round the bowl, with its own width and height at every step. */
function serpent({ from, to, steps, at }: Coil) {
  const M = 14;
  const pos: number[] = [];
  const uv: number[] = [];
  const idx: number[] = [];
  for (let i = -1; i <= steps + 1; i++) {
    const s = Math.min(1, Math.max(0, i / steps));
    // the first and the last ring close the tube
    const open = i < 0 || i > steps ? 0 : 1;
    const { w, h, y, out } = at(s);
    const a = from + (to - from) * s;
    for (let j = 0; j <= M; j++) {
      const t = (j / M) * TAU;
      const r = SPINE + out + Math.cos(t) * w * open;
      pos.push(Math.sin(a) * r, y + Math.sin(t) * h * open, Math.cos(a) * r);
      uv.push((a / TAU) * 44, (j / M) * 5);
    }
  }
  const n = M + 1;
  for (let i = 0; i < steps + 2; i++)
    for (let j = 0; j < M; j++) {
      const k = i * n + j;
      idx.push(k, k + n, k + 1, k + 1, k + n, k + n + 1);
    }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  g.setAttribute('uv', new THREE.Float32BufferAttribute(uv, 2));
  g.setIndex(idx);
  g.computeVertexNormals();
  // both ends of a ring are the same place: join their normals along the belly
  const nor = g.attributes.normal as THREE.BufferAttribute;
  const p = new THREE.Vector3();
  const q = new THREE.Vector3();
  for (let i = 0; i < steps + 3; i++) {
    p.fromBufferAttribute(nor, i * n).add(q.fromBufferAttribute(nor, i * n + M)).normalize();
    nor.setXYZ(i * n, p.x, p.y, p.z);
    nor.setXYZ(i * n + M, p.x, p.y, p.z);
  }
  return g;
}

const BONES = 16;
/** 1 along the middle of a bone plate, 0 in the gap between two. */
const plate = (a: number) => Math.pow(Math.abs(Math.cos((a * BONES) / 2)), 0.45);

const SHAPES: Record<BowlId, (seed: number) => Part[]> = {
  // turned ash wood with a bronze band let into the rim
  'bowl-ash': (seed) => {
    const lay = fromAbove(seed);
    const lip = turn([[R + 0.268, 0.572], [R + 0.255, 0.612], [R + 0.112, 0.612], [R + 0.1, 0.58]], {
      // the ornament belongs on the flat top only: stretch it there, plain edge on the sides
      uv: (a, _s, x, _y, z) => [a / TAU, Math.min(1, Math.max(0, (Math.hypot(x, z) - (R + 0.105)) / 0.157))],
    });
    const outside = turn([[R - 0.05, 0], [R - 0.02, 0.03], [R + 0.14, 0.09], [R + 0.27, 0.27], [R + 0.3, 0.46], [R + 0.265, 0.575]], {
      curve: 20,
      uv: (_a, _s, x, y, z) => lay(x, y, z),
      shade: ground,
    });
    return [[outside, 'wood'], [lip, 'bronze']];
  },

  // a fat-bellied pot: glaze run over red clay, a combed wave on the shoulder, four ears
  'bowl-clay': () => {
    const body = turn(
      [[R - 0.16, 0], [R - 0.1, 0.02], [R + 0.2, 0.11], [R + 0.38, 0.27], [R + 0.35, 0.43], [R + 0.23, 0.54], [R + 0.215, 0.585]],
      { curve: 22, uv: (a, s) => [(a / TAU) * 6, s], shade: ground },
    );
    const lip = turn([[R + 0.205, 0.575], [R + 0.235, 0.61], [R + 0.215, 0.655], [R + 0.16, 0.67], [R + 0.112, 0.645], [R + 0.1, 0.58]], {
      curve: 10,
      uv: (a, s) => [(a / TAU) * 12, s],
    });
    const ears = ring(4, () => new THREE.TorusGeometry(0.105, 0.042, 8, 16).rotateX(-Math.PI / 2 + 0.35).translate(0, 0.42, R + 0.38), Math.PI / 4);
    return [[body, 'glaze'], [lip, 'clay'], [ears, 'ear']];
  },

  // thin beaten bronze: a scalloped rim with a string of beads, two ring handles
  'bowl-bronze': () => {
    const LOBES = 16;
    const lobe = (a: number) => Math.abs(Math.cos((a * LOBES) / 2));
    const body = turn(
      [[R - 0.2, 0], [R - 0.17, 0.045], [R + 0.05, 0.1], [R + 0.17, 0.3], [R + 0.2, 0.5], [R + 0.3, 0.585], [R + 0.33, 0.615], [R + 0.29, 0.635], [R + 0.18, 0.622], [R + 0.1, 0.58]],
      {
        curve: 32,
        segs: 128,
        move: (a, r, y) => {
          const k = smooth(R + 0.13, R + 0.33, r) * smooth(0.3, 0.6, y);
          return [r + k * (lobe(a) * 0.075 - 0.02), y + k * (lobe(a) - 0.5) * 0.02];
        },
        uv: (a, s) => [(a / TAU) * 8, s * 1.2],
        shade: ground,
      },
    );
    const beads = ring(40, () => new THREE.SphereGeometry(0.028, 7, 5).translate(0, 0.632, R + 0.19));
    const handles = ring(
      2,
      () => {
        const hoop = new THREE.TorusGeometry(0.15, 0.024, 8, 24).rotateX(-1.12).translate(0, 0.34, R + 0.36);
        const eye = new THREE.SphereGeometry(0.06, 10, 8).scale(1.5, 1, 1).translate(0, 0.42, R + 0.24);
        const g = mergeGeometries([hoop, eye])!;
        hoop.dispose();
        eye.dispose();
        return g;
      },
      Math.PI / 2,
    );
    return [[body, 'bronze'], [mergeAndFree(beads, handles), 'bead']];
  },

  // a round shield lying on its boss: a broad flat painted rim, hide-bound edge, iron clamps
  'bowl-shield': () => {
    const E = R + 0.42;
    const back = turn([[R - 0.3, 0], [R - 0.1, 0.05], [R + 0.16, 0.24], [R + 0.33, 0.43], [E - 0.02, 0.505]], {
      curve: 12,
      uv: (a, s) => [(a / TAU) * 4, s],
      shade: ground,
    });
    const face = turn([[E - 0.01, 0.52], [R + 0.27, 0.565], [R + 0.115, 0.602], [R + 0.1, 0.58]], { uv: (a, s) => [(a / TAU) * 4, s] });
    const edge = turn([[E - 0.015, 0.48], [E + 0.03, 0.49], [E + 0.035, 0.535], [E, 0.556], [E - 0.045, 0.548], [E - 0.05, 0.535]], {
      curve: 10,
      uv: (a, s) => [(a / TAU) * 40, s],
    });
    const clamps = ring(8, () => new THREE.BoxGeometry(0.13, 0.095, 0.15).rotateX(0.24).translate(0, 0.52, E - 0.025), Math.PI / 8);
    const studs = ring(32, () => new THREE.SphereGeometry(0.03, 8, 5, 0, TAU, 0, Math.PI / 2).translate(0, 0.588, R + 0.17));
    return [[back, 'back'], [face, 'paint'], [edge, 'hide'], [mergeAndFree(clamps, studs), 'iron']];
  },

  // whale ribs set edge to edge and lashed with sinew: a crown of rounded tips
  'bowl-bone': () => {
    const bones = turn(
      [[R - 0.12, 0], [R - 0.06, 0.03], [R + 0.16, 0.12], [R + 0.27, 0.3], [R + 0.29, 0.48], [R + 0.27, 0.6], [R + 0.21, 0.64], [R + 0.14, 0.62], [R + 0.1, 0.57]],
      {
        curve: 24,
        segs: BONES * 10,
        move: (a, r, y) => {
          const p = plate(a);
          const out = smooth(R + 0.1, R + 0.24, r);
          return [r + out * (p - 0.8) * 0.14, y + smooth(0.3, 0.62, y) * smooth(R + 0.1, R + 0.2, r) * (p - 0.35) * 0.17];
        },
        uv: (a, s) => [(a / TAU) * BONES + 0.5, s],
        shade: (r, y, a) => (0.45 + 0.55 * Math.min(1, y / 0.4)) * (0.35 + 0.65 * smooth(0.1, 0.7, r > R + 0.12 ? plate(a) : 1)),
      },
    );
    const cord = (r: number, y: number) => {
      const pts = Array.from({ length: BONES * 4 }, (_, k) => {
        const a = (k / (BONES * 4)) * TAU;
        const q = r + (plate(a) - 0.8) * 0.13;
        return new THREE.Vector3(Math.sin(a) * q, y, Math.cos(a) * q);
      });
      return new THREE.TubeGeometry(new THREE.CatmullRomCurve3(pts, true), BONES * 8, 0.019, 5, true);
    };
    return [[bones, 'bone'], [mergeAndFree(cord(R + 0.3, 0.3), cord(R + 0.31, 0.34), cord(R + 0.31, 0.38)), 'sinew']];
  },

  // a cast iron cauldron that never quite cooled: glowing cracks and a crown of claws
  'bowl-ember': () => {
    const body = turn(
      [[R - 0.12, 0], [R - 0.02, 0.03], [R + 0.22, 0.12], [R + 0.33, 0.28], [R + 0.27, 0.45], [R + 0.29, 0.52], [R + 0.345, 0.55], [R + 0.34, 0.615], [R + 0.27, 0.64], [R + 0.15, 0.632], [R + 0.1, 0.58]],
      { curve: 30, uv: (a, s) => [(a / TAU) * 5, s], shade: ground },
    );
    const claws = ring(8, () => {
      const c = new THREE.CylinderGeometry(0.012, 0.085, 0.24, 5, 3).translate(0, 0.12, 0);
      // hooks back over the rim
      const p = c.attributes.position as THREE.BufferAttribute;
      for (let i = 0; i < p.count; i++) p.setZ(i, p.getZ(i) - Math.pow(p.getY(i) / 0.24, 2) * 0.09);
      c.computeVertexNormals();
      return c.rotateX(0.75).translate(0, 0.545, R + 0.31);
    });
    const feet = ring(3, () => new THREE.CylinderGeometry(0.1, 0.07, 0.2, 7).translate(0, 0.1, R + 0.22), Math.PI / 3);
    return [[body, 'iron'], [mergeAndFree(claws, feet), 'claw']];
  },

  // a hewn block of granite: ten rough sides, a rune row in red ochre round the flat top
  'bowl-rune': (seed) => {
    const SIDES = 10;
    const r0 = rng(70 + seed);
    const side = Array.from({ length: SIDES }, () => R + 0.3 + r0() * 0.05);
    const chip = Array.from({ length: SIDES * 6 }, () => r0());
    /** Distance to the block's side in direction `a`. */
    const block = (a: number) => {
      const k = Math.floor((a / TAU) * SIDES) % SIDES;
      return side[k] / Math.cos(a - ((k + 0.5) / SIDES) * TAU);
    };
    const hewn = (a: number, r: number, y: number): [number, number] => {
      const c = chip[Math.round((a / TAU) * SIDES * 6) % (SIDES * 6)];
      return [Math.min(BOWL_REACH, r * block(a)), y > 0.5 ? y - c * 0.02 : y];
    };
    const walls = turn([[0.93, 0], [0.97, 0.05], [1, 0.32], [0.985, 0.56]], { segs: SIDES * 6, move: hewn, uv: (a, _s, _x, y) => [(a / TAU) * 6, y * 0.9], shade: ground });
    const facets = walls.toNonIndexed();
    walls.dispose();
    facets.computeVertexNormals();
    const top = turn([[0.985, 0.56], [0.95, 0.605], [0, 0.612], [-1, 0.58]], {
      segs: SIDES * 6,
      // the last two rings are the round mouth
      move: (a, r, y) => (r > 0.5 ? hewn(a, r, y) : [r < 0 ? R + 0.1 : R + 0.114, y]),
      uv: (a, _s, x, _y, z) => {
        const out = block(a % TAU) * 0.95;
        return [(a / TAU) * 2, Math.min(1, Math.max(0, (Math.hypot(x, z) - R - 0.114) / (out - R - 0.114)))];
      },
    });
    return [[facets, 'rock'], [top, 'runes']];
  },

  // the world serpent biting its own tail, coiled round a bowl of night glass
  'bowl-serpent': () => {
    const glass = turn([[R - 0.16, 0], [R - 0.1, 0.03], [R + 0.16, 0.1], [R + 0.3, 0.24], [R + 0.27, 0.4], [R + 0.17, 0.53], [R + 0.13, 0.6], [R + 0.1, 0.58]], {
      curve: 20,
      uv: (a, s) => [(a / TAU) * 4, s],
      shade: ground,
    });
    const body = serpent({
      from: 0,
      to: TAU - 0.42,
      steps: 150,
      at: (s) => {
        const w = 0.028 + 0.127 * Math.pow(smooth(0, 0.34, s), 0.8) - 0.04 * smooth(0.93, 1, s);
        return { w, h: w * 0.98, y: 0.5 + 0.025 * Math.sin(s * TAU * 4) * smooth(0.05, 0.2, s), out: 0.03 * Math.sin(s * TAU * 7) * smooth(0.05, 0.2, s) };
      },
    });
    // the head: brow and upper jaw, and a lower jaw dropped open round the tail
    const snout = (s: number) => Math.sqrt(1 - 0.94 * Math.pow(Math.max(0, (s - 0.76) / 0.24), 2));
    const skull = serpent({
      from: TAU - 0.5,
      to: TAU + 0.06,
      steps: 20,
      at: (s) => ({ w: (0.1 + 0.11 * bump(s, 0.36, 0.24) - 0.018 * smooth(0.6, 1, s)) * snout(s), h: (0.1 + 0.03 * bump(s, 0.42, 0.24) - 0.045 * smooth(0.6, 1, s)) * snout(s), y: 0.51 + 0.08 * smooth(0.05, 0.6, s), out: 0 }),
    });
    const jaw = serpent({
      from: TAU - 0.36,
      to: TAU + 0.02,
      steps: 10,
      at: (s) => ({ w: (0.16 - 0.075 * s) * snout(s), h: 0.045 * snout(s), y: 0.46 - 0.075 * smooth(0.1, 1, s), out: 0 }),
    });
    const spike = (r: number, len: number, lean: number) => new THREE.ConeGeometry(r, len, 5).translate(0, len / 2, 0).rotateZ(lean);
    const thorns: THREE.BufferGeometry[] = [];
    for (let k = 0; k < 34; k++) {
      const s = 0.16 + (k / 34) * 0.8;
      const up = 0.5 + 0.025 * Math.sin(s * TAU * 4) + 0.028 + 0.127 * Math.pow(smooth(0, 0.34, s), 0.8);
      const len = 0.05 + 0.045 * smooth(0.1, 0.5, s);
      const g = spike(0.024, len, 0.75).translate(0, up - 0.02, SPINE + 0.03 * Math.sin(s * TAU * 7));
      thorns.push(g.rotateY(s * (TAU - 0.42)));
    }
    for (const side of [-1, 1]) {
      // horns swept back over the neck, fangs through the gap of the jaws
      thorns.push(new THREE.ConeGeometry(0.036, 0.3, 7).translate(0, 0.15, 0).rotateZ(1.2).rotateY(side * 0.34).translate(0, 0.66, SPINE + side * 0.11).rotateY(TAU - 0.3));
      thorns.push(new THREE.ConeGeometry(0.018, 0.13, 6).rotateX(Math.PI).translate(0, 0.5, SPINE + side * 0.07).rotateY(TAU - 0.03));
    }
    const eyes = mergeAndFree(...[-1, 1].map((side) => new THREE.SphereGeometry(0.03, 10, 8).scale(1.5, 0.8, 1).rotateY(side * 0.3).translate(0, 0.655, SPINE + side * 0.115).rotateY(TAU - 0.17)));
    return [[glass, 'glass'], [mergeAndFree(body, skull, jaw), 'scales'], [mergeAndFree(...thorns), 'horn'], [eyes, 'eye']];
  },
};

function mergeAndFree(...parts: THREE.BufferGeometry[]) {
  const g = mergeGeometries(parts)!;
  parts.forEach((p) => p.dispose());
  return g;
}

/** Builds one bowl; `seed` turns the grain, so the two on the table are not twins. */
export function buildBowl(kit: BowlKit, seed = 0) {
  const g = new THREE.Group();
  for (const [geo, mat] of [[insideGeometry(seed), 'inside'] as Part, ...SHAPES[kit.id](seed)]) {
    const m = new THREE.Mesh(geo, kit.mats[mat]);
    m.name = mat;
    m.castShadow = true;
    m.receiveShadow = true;
    g.add(m);
  }
  return g;
}

// ---------- materials ----------

type Paint = Parameters<typeof paintPixels>[2];
/** Colour and normal map from one per-pixel painter. */
function maps(w: number, h: number, relief: number, at: Paint) {
  const p = paintPixels(w, h, at);
  return { map: colorTex(p.canvas, true), normalMap: dataTex(normalCanvas(p.height, w, h, relief), true) };
}
/** For painters that count `v` from the foot up: a canvas starts at its top. */
const upright =
  (at: Paint): Paint =>
  (u, v, out) =>
    at(u, 1 - v, out);
const std = (o: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial(o);

/** Material of an inside: `tone` and `height` vary round the look's own middle colour. */
function inside(id: BowlId, relief: number, o: THREE.MeshStandardMaterialParameters, at: (u: number, v: number, out: Float32Array) => void) {
  const [r, g, b] = BOWL_LOOKS[id].inside;
  // `at` writes multipliers for r, g, b
  const m = maps(384, 384, relief, (u, v, out) => {
    at(u, v, out);
    out[0] = Math.min(255, r * out[0]);
    out[1] = Math.min(255, g * out[1]);
    out[2] = Math.min(255, b * out[2]);
  });
  return std({ ...m, vertexColors: true, side: THREE.DoubleSide, envMapIntensity: 0.6, ...o });
}

/** Elder Futhark staves as strokes, in a 1 x 1 box (fonts on phones often lack them). */
const STAVES: number[][][] = [
  [[0.3, 1, 0.3, 0], [0.3, 0.38, 0.8, 0.06], [0.3, 0.64, 0.8, 0.32]],
  [[0.25, 1, 0.25, 0, 0.75, 0.3, 0.75, 1]],
  [[0.32, 1, 0.32, 0], [0.32, 0.24, 0.74, 0.5, 0.32, 0.76]],
  [[0.3, 1, 0.3, 0, 0.75, 0.3], [0.3, 0.3, 0.75, 0.6]],
  [[0.25, 1, 0.25, 0, 0.72, 0.25, 0.25, 0.5, 0.75, 1]],
  [[0.7, 0.1, 0.3, 0.5, 0.7, 0.9]],
  [[0.22, 0, 0.22, 1], [0.78, 0, 0.78, 1], [0.22, 0.38, 0.78, 0.62]],
  [[0.5, 0, 0.5, 1], [0.25, 0.38, 0.75, 0.62]],
  [[0.7, 0, 0.3, 0.33, 0.7, 0.62, 0.3, 1]],
  [[0.5, 1, 0.5, 0], [0.2, 0.3, 0.5, 0, 0.8, 0.3]],
  [[0.25, 1, 0.25, 0, 0.7, 0.25, 0.25, 0.5, 0.7, 0.75, 0.25, 1]],
  [[0.25, 1, 0.75, 0.45, 0.5, 0.1, 0.25, 0.45, 0.75, 1]],
];

const PAINT: Record<BowlId, () => Mats> = {
  'bowl-ash': () => {
    // a slab of ash wood seen from the side of the grain; the bowl is "turned" out of it
    const wood = maps(512, 512, 1.3, (u, v, out) => {
      // rings of a trunk cut lengthwise: long ovals stretched along u
      const warp = fbm(u, v, 2, 4, 4, 3) * 0.32;
      const d = Math.hypot((u - 0.42) * 0.42, v - 0.55 + warp * 0.5);
      const at = (d * 24 + warp * 3) % 1;
      const late = Math.pow(at, 3.2);
      const fibre = noise2(u, v, 10, 220, 5) * 0.6 + noise2(u, v, 24, 250, 9) * 0.4;
      const pore = noise2(u, v, 40, 250, 13) > 0.8 ? 0.16 : 0;
      const tone = 0.9 - late * 0.27 + (fibre - 0.5) * 0.24 - pore + (fbm(u, v, 3, 3, 3, 21) - 0.5) * 0.3;
      out[0] = 158 * tone;
      out[1] = 108 * tone;
      out[2] = 68 * tone;
      out[3] = 0.5 + (fibre - 0.5) * 0.3 - late * 0.08 - pore * 0.6;
    });
    const W = 512;
    const H = 128;
    const [, hx] = canvas(W, H);
    hx.fillStyle = '#4a4a4a';
    hx.fillRect(0, 0, W, H);
    hx.fillStyle = '#e0e0e0';
    hx.fillRect(0, 0, W, 13);
    hx.fillRect(0, H - 13, W, 13);
    plait(hx, W, H / 2, 27, 4, RELIEF(14));
    const height = heightOf(hx, W, H);
    // colour follows the relief: worn bright on top, dark patina in the grooves
    const rim = maps(W, H, 3, (u, v, out) => {
      const h = height[Math.min(H - 1, Math.floor(v * H)) * W + Math.min(W - 1, Math.floor(u * W))];
      const wear = 0.75 + fbm(u, v, 8, 2, 4, 31) * 0.5;
      const k = (0.16 + h * h * 0.95) * wear;
      out[0] = Math.min(255, 214 * k);
      out[1] = Math.min(255, 158 * k);
      out[2] = Math.min(255, 84 * k);
      out[3] = h;
    });
    rim.map.repeat.set(9, 1);
    rim.normalMap.repeat.set(9, 1);
    const turned = std({ ...wood, roughness: 0.52, vertexColors: true, side: THREE.DoubleSide, envMapIntensity: 0.6 });
    return { inside: turned, wood: turned, bronze: std({ ...rim, metalness: 0.95, roughness: 0.38, envMapIntensity: 2.6 }) };
  },

  'bowl-clay': () => {
    const clay = maps(256, 64, 1.2, (u, v, out) => {
      const t = 0.8 + (fbm(u, v, 12, 3, 4, 5) - 0.5) * 0.6;
      out[0] = 168 * t;
      out[1] = 94 * t;
      out[2] = 58 * t;
      out[3] = 0.5 + (noise2(u, v, 60, 20, 6) - 0.5) * 0.5;
    });
    const glaze = maps(512, 256, 2.2, upright((u, v, out) => {
      // glaze poured from the rim: it stops in uneven runs above the foot
      const run = 0.3 + 0.16 * noise2(u, 0, 7, 1, 3) + 0.09 * noise2(u, 0, 19, 1, 4);
      const on = smooth(run - 0.02, run + 0.02, v);
      const bead = Math.exp(-Math.pow((v - run - 0.02) / 0.03, 2));
      // a comb of four teeth drawn in a wave round the shoulder
      const wave = v - 0.8 - 0.05 * Math.sin(u * TAU * 3);
      let cut = 0;
      for (const d of [-0.045, -0.015, 0.015, 0.045]) cut = Math.max(cut, Math.exp(-Math.pow((wave - d) / 0.0062, 2)));
      const pool = fbm(u, v, 6, 4, 4, 11);
      const raw = 0.75 + (fbm(u, v, 14, 10, 4, 5) - 0.5) * 0.5;
      const dark = 0.75 + pool * 0.6;
      out[0] = 150 * raw * (1 - on) + (34 * dark + 120 * cut) * on;
      out[1] = 82 * raw * (1 - on) + (44 * dark + 92 * cut) * on;
      out[2] = 50 * raw * (1 - on) + (54 * dark + 66 * cut) * on;
      out[3] = 0.4 + on * 0.25 + bead * 0.2 - cut * 0.35 * on + (pool - 0.5) * 0.12;
    }));
    const speck = cells(26, 8);
    return {
      inside: inside('bowl-clay', 0.5, { roughness: 0.24, envMapIntensity: 0.8 }, (u, v, out) => {
        const pool = fbm(u, v, 4, 4, 4, 12);
        const dot = smooth(0.16, 0.08, speck(u, v)[0]) * noise2(u, v, 26, 26, 2);
        // rings left by the potter's fingers
        const throwing = Math.sin(Math.hypot(u - 0.5, v - FLOOR_MID_V) * 150) * 0.03;
        const t = 0.86 + (pool - 0.5) * 0.55 + throwing - dot * 0.45;
        out[0] = t * (1 + (0.5 - pool) * 0.3);
        out[1] = t * 1.04;
        out[2] = t * (1 + (pool - 0.5) * 0.2);
        out[3] = 0.5 + throwing * 5;
      }),
      glaze: std({ ...glaze, roughness: 0.22, vertexColors: true, envMapIntensity: 1.3 }),
      ear: std({ color: '#2b343b', roughness: 0.25, envMapIntensity: 1.3 }),
      clay: std({ ...clay, roughness: 0.7, envMapIntensity: 0.5 }),
    };
  },

  'bowl-bronze': () => {
    const dent = cells(9, 3);
    const beaten = maps(256, 256, 5, (u, v, out) => {
      const [d, edge] = dent(u, v);
      const old = smooth(0.5, 0.72, fbm(u, v, 4, 4, 4, 9));
      const t = 0.72 + smooth(0, 0.35, edge) * 0.12 + d * 0.3;
      out[0] = 206 * t * (1 - old) + 116 * t * old;
      out[1] = 142 * t * (1 - old) + 128 * t * old;
      out[2] = 74 * t * (1 - old) + 96 * t * old;
      out[3] = Math.min(1, d * d * 1.6);
    });
    const small = cells(22, 4);
    return {
      inside: inside('bowl-bronze', 2.6, { roughness: 0.46, metalness: 0.3, envMapIntensity: 0.9 }, (u, v, out) => {
        const [d] = small(u, v);
        // verdigris settles in the dents and toward the wall
        const green = smooth(0.38, 0.66, fbm(u, v, 5, 5, 4, 14) + Math.hypot(u - 0.5, v - 0.5) * 0.35);
        const t = 0.82 + d * 0.34;
        out[0] = t * (1.28 - green * 0.5);
        out[1] = t * (1.0 + green * 0.08);
        out[2] = t * (0.78 + green * 0.38);
        out[3] = Math.min(1, d * d * 1.6);
      }),
      bronze: std({ ...beaten, metalness: 0.9, roughness: 0.36, vertexColors: true, envMapIntensity: 2.1 }),
      bead: std({ color: '#d79a4e', metalness: 0.92, roughness: 0.3, envMapIntensity: 2.1 }),
    };
  },

  'bowl-shield': () => {
    const plank = (v: number, n: number) => {
      const q = (v * n) % 1;
      return [Math.floor(v * n), Math.min(q, 1 - q)] as const;
    };
    const W = 512;
    const H = 96;
    // four quarters of the rim repeat this: a red field, a pale field, a black line between
    const paint = maps(W, H, 1.6, (u, v, out) => {
      const red = u < 0.5;
      const q = (u * 2) % 1;
      const line = Math.max(smooth(0.024, 0.014, Math.min(q, 1 - q)), smooth(0.05, 0.03, Math.abs(v - 0.3)) * 0.9);
      const grain = noise2(u, v, 256, 6, 8);
      const worn = smooth(0.58, 0.72, fbm(u, v, 16, 4, 4, 17)) * 0.8;
      const t = 0.82 + (grain - 0.5) * 0.3;
      const c = red ? [146, 40, 30] : [214, 196, 154];
      for (let k = 0; k < 3; k++) {
        const base = c[k] * (1 - line) + [24, 20, 20][k] * line;
        out[k] = (base * (1 - worn) + [122, 88, 56][k] * worn) * t;
      }
      out[3] = 0.6 - worn * 0.22 + (grain - 0.5) * 0.2;
    });
    const wood = maps(256, 128, 1.4, (u, v, out) => {
      const g = noise2(u, v, 120, 4, 3);
      const t = 0.6 + g * 0.4;
      out[0] = 120 * t;
      out[1] = 84 * t;
      out[2] = 54 * t;
      out[3] = g * 0.5;
    });
    const hide = maps(32, 32, 2, (u, v, out) => {
      // one stitch of the binding
      const s = smooth(0.2, 0.08, Math.abs(u - 0.5 + (v - 0.5) * 0.4));
      const t = 0.8 + noise2(u, v, 8, 8, 1) * 0.3;
      out[0] = (150 - 84 * s) * t;
      out[1] = (112 - 66 * s) * t;
      out[2] = (74 - 46 * s) * t;
      out[3] = 0.7 - s * 0.6;
    });
    return {
      inside: inside('bowl-shield', 1.6, { roughness: 0.7, envMapIntensity: 0.4 }, (u, v, out) => {
        // painted boards, the paint rubbed off along the grain
        const [k, gap] = plank(v, 13);
        const g = noise2(u, v, 6, 200, 7 + k) * 0.6 + noise2(u, v, 20, 240, 3) * 0.4;
        const seam = smooth(0.075, 0.03, gap);
        const bare = smooth(0.57, 0.72, fbm(u, v, 3, 24, 4, 19 + k)) * 0.75;
        const t = (0.86 + (g - 0.5) * 0.34 + (((k * 7) % 5) - 2) * 0.035) * (1 - seam * 0.62);
        out[0] = t * (1 + bare * 0.42);
        out[1] = t * (1 - bare * 0.1);
        out[2] = t * (1 - bare * 0.36);
        out[3] = 0.6 + (g - 0.5) * 0.3 - seam * 0.6 - bare * 0.08;
      }),
      paint: std({ ...paint, roughness: 0.62, envMapIntensity: 0.5 }),
      back: std({ ...wood, roughness: 0.75, vertexColors: true, envMapIntensity: 0.4 }),
      hide: std({ ...hide, roughness: 0.75, envMapIntensity: 0.4 }),
      iron: std({ color: '#7b8086', metalness: 0.85, roughness: 0.42, envMapIntensity: 1.7 }),
    };
  },

  'bowl-bone': () => {
    const bone = maps(128, 256, 2.4, upright((u, v, out) => {
      // one rib: long pores, and a carved ring-and-dot row with a zigzag under it
      const pore = smooth(0.66, 0.8, noise2(u, v, 24, 12, 6)) * 0.5;
      const age = fbm(u, v, 3, 6, 4, 8);
      let cut = 0;
      for (const y of [0.5, 0.6, 0.7]) {
        const d = Math.hypot(u - 0.5, (v - y) * 2.3);
        cut = Math.max(cut, smooth(0.022, 0.01, Math.abs(d - 0.085)), smooth(0.035, 0.02, d));
      }
      const zig = v - 0.79 - 0.018 * (Math.abs(((u * 6) % 1) - 0.5) * 4 - 1);
      cut = Math.max(cut, smooth(0.008, 0.003, Math.abs(zig)) * smooth(0.04, 0.12, Math.min(u, 1 - u)));
      const t = 0.84 + (age - 0.5) * 0.34 - pore * 0.22;
      out[0] = (228 * (1 - cut) + 64 * cut) * t;
      out[1] = (212 * (1 - cut) + 40 * cut) * t;
      out[2] = (174 * (1 - cut) + 24 * cut) * t;
      out[3] = 0.7 - cut * 0.5 - pore * 0.25;
    }));
    const skin = cells(34, 12);
    return {
      inside: inside('bowl-bone', 1.5, { roughness: 0.66, envMapIntensity: 0.45 }, (u, v, out) => {
        // a lining of tanned hide: fine grain, soft creases
        const [d, edge] = skin(u, v);
        const crease = smooth(0.03, 0.01, Math.abs(fbm(u, v, 3, 3, 4, 23) - 0.5)) * 0.18;
        const t = 0.86 + (fbm(u, v, 4, 4, 4, 15) - 0.5) * 0.5 - smooth(0.1, 0, edge) * 0.14 - crease;
        out[0] = t;
        out[1] = t;
        out[2] = t;
        out[3] = 0.55 - d * 0.25 - crease;
      }),
      bone: std({ ...bone, roughness: 0.5, vertexColors: true, envMapIntensity: 0.7 }),
      sinew: std({ color: '#5c3a22', roughness: 0.8, envMapIntensity: 0.4 }),
    };
  },

  'bowl-ember': () => {
    const crack = cells(7, 21);
    const W = 512;
    const H = 256;
    const hot = new Float32Array(W * H);
    let i = 0;
    const iron = maps(W, H, 3.2, upright((u, v, out) => {
      const wob = (fbm(u, v, 6, 6, 4, 2) - 0.5) * 0.09;
      const [, edge] = crack(u + wob, v + wob);
      // only some of the cracks are open, and none on the very rim
      const open = smooth(0.42, 0.6, fbm(u, v, 4, 3, 3, 31)) * smooth(0.97, 0.85, v);
      const c = smooth(0.075, 0.015, edge) * open;
      const cast = fbm(u, v, 22, 14, 4, 6);
      const t = 0.7 + (cast - 0.5) * 0.9;
      hot[i++] = c;
      out[0] = 66 * t * (1 - c);
      out[1] = 60 * t * (1 - c);
      out[2] = 58 * t * (1 - c);
      out[3] = 0.6 + (cast - 0.5) * 0.4 - c * 0.5;
    }));
    const glow = paintPixels(W, H, (u, v, out) => {
      const c = hot[Math.floor(v * H + 0.5) * W + Math.floor(u * W + 0.5)];
      out[0] = 255 * c;
      out[1] = 118 * c * c;
      out[2] = 30 * c * c * c;
    });
    return {
      inside: inside('bowl-ember', 1.8, { roughness: 0.6, metalness: 0.15, envMapIntensity: 0.6 }, (u, v, out) => {
        // cold ash rubbed into cast iron, a breath of rust toward the wall
        const ash = fbm(u, v, 7, 7, 5, 26);
        const grit = noise2(u, v, 150, 150, 4);
        const rust = smooth(0.2, 0.36, Math.hypot(u - 0.5, v - 0.5)) * smooth(0.4, 0.65, fbm(u, v, 5, 5, 4, 33));
        const t = 0.86 + (ash - 0.5) * 0.7 + (grit - 0.5) * 0.14;
        out[0] = t * (1 + rust * 0.3);
        out[1] = t * (1 - rust * 0.12);
        out[2] = t * (1 - rust * 0.34);
        out[3] = 0.5 + (ash - 0.5) * 0.4 + (grit - 0.5) * 0.3;
      }),
      iron: std({ ...iron, metalness: 0.55, roughness: 0.55, vertexColors: true, envMapIntensity: 1.1, emissive: '#ffffff', emissiveMap: colorTex(glow.canvas, true), emissiveIntensity: 1.5 }),
      claw: std({ color: '#4b4644', metalness: 0.7, roughness: 0.45, flatShading: true, envMapIntensity: 1.5 }),
    };
  },

  'bowl-rune': () => {
    const granite = (u: number, v: number, px: number) => {
      const big = fbm(u, v, 4, 4, 4, 41);
      const fleck = noise2(u, v, px, px, 3);
      const mica = noise2(u, v, px, px, 8) > 0.9 ? 0.22 : 0;
      return { t: 0.86 + (big - 0.5) * 0.42 + (fleck - 0.5) * 0.36 + mica, h: 0.5 + (big - 0.5) * 0.7 + (fleck - 0.5) * 0.25 };
    };
    const rock = maps(256, 256, 3, (u, v, out) => {
      const { t, h } = granite(u, v, 90);
      const moss = smooth(0.6, 0.78, fbm(u, v, 6, 6, 4, 50)) * 0.7;
      out[0] = 132 * t * (1 - moss) + 96 * moss * t;
      out[1] = 132 * t * (1 - moss) + 108 * moss * t;
      out[2] = 134 * t * (1 - moss) + 62 * moss * t;
      out[3] = h;
    });
    const W = 1024;
    const H = 96;
    const [, x] = canvas(W, H);
    x.fillStyle = '#000';
    x.fillRect(0, 0, W, H);
    x.strokeStyle = '#fff';
    x.lineCap = 'round';
    x.lineJoin = 'round';
    x.lineWidth = 3;
    for (const y of [10, H - 10]) {
      x.beginPath();
      x.moveTo(0, y);
      x.lineTo(W, y);
      x.stroke();
    }
    x.lineWidth = 7;
    const step = W / STAVES.length;
    STAVES.forEach((rune, k) => {
      for (const line of rune) {
        x.beginPath();
        for (let i = 0; i < line.length; i += 2) {
          const px = (k + 0.5) * step + (line[i] - 0.5) * 46;
          // the top of the canvas is the outer edge: the staves stand on it, heads to the dice
          const py = H - 23 - line[i + 1] * 50;
          if (i) x.lineTo(px, py);
          else x.moveTo(px, py);
        }
        x.stroke();
      }
    });
    const cutAt = heightOf(x, W, H);
    const runes = maps(W, H, 3, (u, v, out) => {
      const { t, h } = granite(u, v, 200);
      const c = cutAt[Math.min(H - 1, Math.floor(v * H + 0.5)) * W + Math.min(W - 1, Math.floor(u * W + 0.5))];
      const ochre = c * (0.75 + noise2(u, v, 90, 12, 5) * 0.4);
      out[0] = 146 * t * (1 - ochre) + 168 * ochre;
      out[1] = 146 * t * (1 - ochre) + 44 * ochre;
      out[2] = 148 * t * (1 - ochre) + 28 * ochre;
      out[3] = h * 0.4 + 0.5 - c * 0.5;
    });
    return {
      inside: inside('bowl-rune', 1.2, { roughness: 0.6, envMapIntensity: 0.5 }, (u, v, out) => {
        const { t, h } = granite(u, v, 180);
        out[0] = t * 0.96;
        out[1] = t * 0.98;
        out[2] = t * 1.02;
        out[3] = h;
      }),
      rock: std({ ...rock, roughness: 0.85, vertexColors: true, envMapIntensity: 0.45 }),
      runes: std({ ...runes, roughness: 0.75, envMapIntensity: 0.5 }),
    };
  },

  'bowl-serpent': () => {
    /** Overlapping scales, two staggered rows to a tile: distance from a scale's middle, 1 at its edge. */
    const scale = (u: number, v: number) => {
      let best = 1;
      let front = -9;
      for (let j = -1; j <= 3; j++)
        for (let i = -1; i <= 2; i++) {
          const cx = i + (((j % 2) + 2) % 2) * 0.5;
          const d = Math.hypot((u - cx) * 1.15, (v - j * 0.5) * 1.75);
          if (d < 0.72 && cx > front) {
            front = cx;
            best = d / 0.72;
          }
        }
      return best;
    };
    const glowAt = (w: number, h: number, at: (u: number, v: number) => number) =>
      dataTex(paintPixels(w, h, (u, v, out) => (out[1] = 255 * at(u, v))).canvas, true);
    const hide = maps(128, 128, 3, (u, v, out) => {
      const d = scale(u, v);
      const edge = smooth(0.8, 0.98, d);
      const lip = smooth(0.55, 0.78, d) * (1 - edge);
      const t = 0.62 + lip * 0.7 + (noise2(u, v, 40, 12, 3) - 0.5) * 0.16;
      out[0] = 92 * t * (1 - edge * 0.85);
      out[1] = 108 * t * (1 - edge * 0.85);
      out[2] = 134 * t * (1 - edge * 0.8);
      out[3] = 0.85 - d * d * 0.45 - edge * 0.4;
    });
    const scales = std({ ...hide, metalness: 0.8, roughness: 0.32, envMapIntensity: 1.9, emissiveMap: glowAt(128, 128, (u, v) => smooth(0.8, 0.97, scale(u, v))) });
    setAurora(scales, { glow: 2.6, freq: 0.3, fall: 2.5, self: 0 });

    const stars = cells(14, 9);
    const glassMaps = maps(512, 256, 1, (u, v, out) => {
      const speck = smooth(0.07, 0.02, stars(u, v)[0]) * noise2(u, v, 14, 14, 9);
      const t = 0.7 + fbm(u, v, 4, 3, 4, 6) * 0.6;
      out[0] = 14 * t + speck * 170;
      out[1] = 22 * t + speck * 190;
      out[2] = 46 * t + speck * 200;
      out[3] = fbm(u, v, 6, 4, 3, 7);
    });
    const glass = std({ ...glassMaps, roughness: 0.12, metalness: 0.1, vertexColors: true, envMapIntensity: 1.4 });
    setAurora(glass, { glow: 0.8, freq: 0.34, fall: 4, self: 0.6 });

    /** A wayfinder cut into the floor: rings, and eight staves with forked ends. */
    const carve = (u: number, v: number) => {
      const x = u - 0.5;
      const y = v - FLOOR_MID_V;
      const r = Math.hypot(x, y);
      const line = (d: number, w: number) => smooth(w, w * 0.35, Math.abs(d));
      const a = ((Math.atan2(y, x) / TAU) * 8 + 8.5) % 1;
      const off = Math.sin(((a - 0.5) / 8) * TAU) * r;
      let k = Math.max(line(r - 0.25, 0.004), line(r - 0.262, 0.003), line(r - 0.05, 0.004));
      if (r > 0.05 && r < 0.235) k = Math.max(k, line(off, 0.004));
      for (const at of [0.13, 0.165, 0.2]) k = Math.max(k, line(r - at - Math.abs(off) * 0.7, 0.0045) * smooth(0.036, 0.03, Math.abs(off)));
      return k;
    };
    const floor = inside('bowl-serpent', 1.4, { roughness: 0.45, envMapIntensity: 0.8, emissiveMap: glowAt(384, 384, carve) }, (u, v, out) => {
      const cloud = fbm(u, v, 4, 4, 4, 61);
      const cut = carve(u, v);
      const t = 0.94 + (cloud - 0.5) * 0.4 + (noise2(u, v, 170, 170, 5) - 0.5) * 0.1 - cut * 0.3;
      out[0] = t * 0.96;
      out[1] = t;
      out[2] = t * 1.04;
      out[3] = 0.6 + (cloud - 0.5) * 0.3 - cut * 0.4;
    });
    setAurora(floor, { glow: 0.7, freq: 0.3, fall: 1.5, self: 0 });
    return {
      inside: floor,
      glass,
      scales,
      horn: std({ color: '#c9d6e2', metalness: 0.75, roughness: 0.28, envMapIntensity: 1.8 }),
      eye: std({ color: '#2a0d02', roughness: 0.15, emissive: '#ffb020', emissiveIntensity: 1.6 }),
    };
  },
};

/** Paints the materials of a bowl (a tenth or two of a second): one kit serves both bowls. */
export const bowlKit = (id: BowlId): BowlKit => ({ id, mats: PAINT[id]() });
