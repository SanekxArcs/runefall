import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { RELIEF, canvas, cells, colorTex, dataTex, fbm, heightOf, noise2, normalCanvas, paintPixels, plait, rng } from './paint';
import { soften } from './relief';
import { RUNE_IDLE, STONE_W, runeStoneGeometry, runeStoneMaterial, stoneSideMaterial } from './props';
import { type StoneId, runeInk, STONE_LOOKS } from './stoneLooks';

// The rune stones. All of them lie in the place of the slate one (STONE_BOX), so layout, taps and
// the casting animation do not know which look they move. The rune is what matters: it always lies
// in its own dark bed (burnt, cut or inlaid) and ornament stays out of the middle (`quiet`).

/** Half width, half height and thickness range of every rune stone. */
export const STONE_BOX = { x: STONE_W + 0.032, y: 0.655, z0: -0.031, z1: 0.135 };
const W = 320;
const H = 500;
type Sculpted = Exclude<StoneId, 'stone-slate'>;

const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

// ---------- shapes ----------
// A stone is one mesh of three groups: the face (with its rune), the body, and fittings.

type Pt = [number, number];
const outline = (pts: Pt[]) => new THREE.Shape(pts.map(([x, y]) => new THREE.Vector2(x, y)));
const slab = (shape: THREE.Shape, depth: number, bevel: number, z = 0) =>
  new THREE.ExtrudeGeometry(shape, { depth: depth - bevel * 2, bevelEnabled: true, bevelThickness: bevel, bevelSize: bevel, bevelOffset: -bevel, bevelSegments: 2, curveSegments: 10 }).translate(0, 0, z + bevel);

/** Splits an extruded slab into its front and everything else. */
function split(g: THREE.BufferGeometry) {
  const flat = g.index ? g.toNonIndexed() : g;
  const nor = flat.attributes.normal;
  const pick = (front: boolean) => {
    const out = new THREE.BufferGeometry();
    const keep: number[] = [];
    for (let i = 0; i < nor.count; i += 3) if ((Math.min(nor.getZ(i), nor.getZ(i + 1), nor.getZ(i + 2)) > 0.6) === front) keep.push(i, i + 1, i + 2);
    for (const name of ['position', 'normal', 'uv']) {
      const a = flat.attributes[name];
      const v = new Float32Array(keep.length * a.itemSize);
      keep.forEach((i, k) => {
        for (let c = 0; c < a.itemSize; c++) v[k * a.itemSize + c] = a.array[i * a.itemSize + c];
      });
      out.setAttribute(name, new THREE.BufferAttribute(v, a.itemSize));
    }
    return out;
  };
  return [pick(true), pick(false)];
}
const plain = (g: THREE.BufferGeometry) => {
  const f = g.index ? g.toNonIndexed() : g;
  for (const name of Object.keys(f.attributes)) if (!['position', 'normal', 'uv'].includes(name)) f.deleteAttribute(name);
  return f;
};
/** The face takes its picture by place: the whole box of the stone is one picture. */
function assemble(front: THREE.BufferGeometry[], body: THREE.BufferGeometry[], fittings: THREE.BufferGeometry[] = []) {
  const join = (list: THREE.BufferGeometry[]) => {
    const flat = list.map(plain);
    return flat.length > 1 ? mergeGeometries(flat)! : flat[0];
  };
  const parts = [front, body, fittings].filter((l) => l.length).map(join);
  const face = parts[0];
  const pos = face.attributes.position;
  const uv = face.attributes.uv as THREE.BufferAttribute;
  for (let i = 0; i < pos.count; i++) uv.setXY(i, pos.getX(i) / (2 * STONE_BOX.x) + 0.5, pos.getY(i) / (2 * STONE_BOX.y) + 0.5);
  const g = mergeGeometries(parts, true)!;
  // a tilted piece must not sink into the table
  const all = g.attributes.position;
  for (let i = 0; i < all.count; i++) all.setZ(i, Math.max(STONE_BOX.z0, all.getZ(i)));
  parts.forEach((p) => p.dispose());
  return g;
}

const ball = (x: number, y: number, z: number, r: number, flat = 0.6) => new THREE.SphereGeometry(r, 10, 6).scale(1, 1, flat).translate(x, y, z);

const SHAPES: Record<Sculpted, (seed: number) => THREE.BufferGeometry> = {
  // a strip of bark that will not lie flat: both long edges curl up, the ends are torn
  'stone-birch': (seed) => {
    const r = rng(seed * 31 + 3);
    const NX = 20;
    const NY = 30;
    const torn = Array.from({ length: NX + 1 }, () => [r(), r()]);
    const side = Array.from({ length: 7 }, () => [r(), r()]);
    const lift = [0.085 + r() * 0.03, 0.085 + r() * 0.03];
    const sheet = (z0: number, back: boolean) => {
      const g = new THREE.PlaneGeometry(1, 1, NX, NY);
      const p = g.attributes.position as THREE.BufferAttribute;
      for (let j = 0; j <= NY; j++)
        for (let i = 0; i <= NX; i++) {
          const k = j * (NX + 1) + i;
          const u = (i / NX) * 2 - 1;
          const v = 1 - (j / NY) * 2;
          const q = ((v + 1) / 2) * 5.99;
          const w = side[Math.floor(q)][u < 0 ? 0 : 1] * (1 - (q % 1)) + side[Math.floor(q) + 1][u < 0 ? 0 : 1] * (q % 1);
          const end = 0.6 + 0.035 * torn[i][v > 0 ? 0 : 1] + 0.012 * Math.cos(u * 5 + seed);
          const curl = Math.pow(Math.max(0, (Math.abs(u) - 0.52) / 0.48), 2);
          const x = u * (STONE_W + 0.012 - 0.02 * w) * (1 - curl * 0.05);
          p.setXYZ(k, x, v * end, z0 + curl * lift[u < 0 ? 0 : 1] * (0.75 + 0.25 * Math.cos(v * 2 + seed)) + 0.01 * Math.abs(v * v * v));
        }
      if (back) {
        const ix = g.index!;
        for (let i = 0; i < ix.count; i += 3) {
          const a = ix.getX(i);
          ix.setX(i, ix.getX(i + 1));
          ix.setX(i + 1, a);
        }
      }
      g.computeVertexNormals();
      return g;
    };
    // the torn rim between the two skins
    const top = sheet(0.018, false);
    const under = sheet(-0.012, true);
    const ring: number[] = [];
    for (let i = 0; i < NX; i++) ring.push(i);
    for (let j = 0; j < NY; j++) ring.push(j * (NX + 1) + NX);
    for (let i = NX; i > 0; i--) ring.push(NY * (NX + 1) + i);
    for (let j = NY; j > 0; j--) ring.push(j * (NX + 1));
    const rim: number[] = [];
    const v = new THREE.Vector3();
    const at = (g: THREE.BufferGeometry, k: number) => v.fromBufferAttribute(g.attributes.position as THREE.BufferAttribute, k).toArray();
    ring.forEach((k, i) => {
      const n = ring[(i + 1) % ring.length];
      rim.push(...at(top, k), ...at(top, n), ...at(under, k), ...at(under, k), ...at(top, n), ...at(under, n));
    });
    const edge = new THREE.BufferGeometry();
    edge.setAttribute('position', new THREE.Float32BufferAttribute(rim, 3));
    edge.setAttribute('uv', new THREE.Float32BufferAttribute(new Float32Array((rim.length / 3) * 2), 2));
    edge.computeVertexNormals();
    // two stitches of red thread, top and bottom, as on a letter that was sewn shut
    const thread = [0.5, -0.5].flatMap((y) =>
      [-1, 1].map((s) => {
        const c = new THREE.CatmullRomCurve3([[-0.06, -0.035, 0.01], [-0.03, -0.01, 0.035], [0.03, 0.012, 0.035], [0.06, 0.035, 0.01]].map(([a, b, z]) => new THREE.Vector3(s * 0.235 + a * s, y + b, z)));
        return new THREE.TubeGeometry(c, 8, 0.011, 6);
      }),
    );
    return assemble([top], [under, edge], thread);
  },

  // forged like an axe with a blade at either end; a chain closes the waist on both sides
  'stone-iron': (seed) => {
    const r = rng(seed * 17 + 1);
    const s = new THREE.Shape();
    s.moveTo(-0.42, 0.5).quadraticCurveTo(0, 0.74, 0.42, 0.5).quadraticCurveTo(0.3, 0.42, 0.3, 0.2).lineTo(0.3, -0.2);
    s.quadraticCurveTo(0.3, -0.42, 0.42, -0.5).quadraticCurveTo(0, -0.74, -0.42, -0.5).quadraticCurveTo(-0.3, -0.42, -0.3, -0.2).lineTo(-0.3, 0.2).quadraticCurveTo(-0.3, 0.42, -0.42, 0.5);
    const [front, body] = split(slab(s, 0.1, 0.018, STONE_BOX.z0));
    const links: THREE.BufferGeometry[] = [];
    for (const side of [-1, 1])
      for (let k = 0; k < 7; k++) {
        // every other link stands on its edge, and the chain hangs a little
        const u = (k - 3) / 3;
        const link = new THREE.TorusGeometry(0.036, 0.0125, 6, 12).scale(0.8, 1.45, 1);
        link.rotateY(k % 2 ? 1.25 : 0.12).rotateZ(side * u * 0.12 + (r() - 0.5) * 0.12);
        links.push(link.translate(side * (0.375 - 0.022 * (1 - u * u)), u * 0.27, 0.022));
      }
    return assemble([front], [body], links);
  },

  // chopped out of a frozen lake: a slab with a crown of splinters
  'stone-ice': (seed) => {
    const r = rng(seed * 23 + 9);
    const pts: Pt[] = [];
    const teeth = 5;
    for (let k = 0; k <= teeth * 2; k++) {
      const u = k / (teeth * 2);
      const high = k % 2 ? 0.55 + r() * 0.09 : 0.44 + r() * 0.06;
      pts.push([0.4 - u * 0.8 + (k % 2 ? (r() - 0.5) * 0.03 : 0), high - Math.abs(u - 0.5) * 0.1]);
    }
    pts.push([-STONE_W - 0.02, 0.1 + r() * 0.1], [-STONE_W + 0.02, -0.22 - r() * 0.1], [-STONE_W + 0.005, -0.5], [-0.2, -0.6 - r() * 0.03], [0.02, -0.56], [0.24, -0.625 + r() * 0.02], [STONE_W - 0.01, -0.48], [STONE_W + 0.02, -0.14 - r() * 0.1], [STONE_W - 0.015, 0.16 + r() * 0.08]);
    const [front, body] = split(slab(outline(pts.reverse()), 0.125, 0.026, STONE_BOX.z0));
    return assemble([front], [body]);
  },

  // a burnt block that has cracked apart; the pieces still lie together over the fire
  'stone-ember': (seed) => {
    const r = rng(seed * 41 + 7);
    const o = (x: number, y: number, k = 0.03): Pt => [x + (r() - 0.5) * k, y + (r() - 0.5) * k];
    const [x, y] = [STONE_W + 0.008, 0.625];
    // corner pieces break off round one big middle
    const a = [o(-0.2, y - 0.01), o(-x + 0.01, 0.3)];
    const b = [o(0.16, y - 0.01), o(x - 0.01, 0.34)];
    const c = [o(-x + 0.01, -0.34), o(-0.12, -y + 0.01)];
    const d = [o(x - 0.01, -0.3), o(0.2, -y + 0.01)];
    const GAP = 0.022;
    const pieces: Pt[][] = [
      [[-x + 0.03, y - 0.05], a[1], [(a[0][0] + a[1][0]) / 2 - 0.02, (a[0][1] + a[1][1]) / 2 + 0.03], a[0]],
      [b[0], [(b[0][0] + b[1][0]) / 2 + 0.03, (b[0][1] + b[1][1]) / 2 + 0.02], b[1], [x - 0.04, y - 0.06]],
      [c[0], [-x + 0.05, -y + 0.05], c[1], [(c[0][0] + c[1][0]) / 2 - 0.03, (c[0][1] + c[1][1]) / 2 - 0.02]],
      [d[1], [x - 0.05, -y + 0.04], d[0], [(d[0][0] + d[1][0]) / 2 + 0.02, (d[0][1] + d[1][1]) / 2 - 0.03]],
      [a[0], [(a[0][0] + a[1][0]) / 2 - 0.02, (a[0][1] + a[1][1]) / 2 + 0.03], a[1], [-x, 0], c[0], [(c[0][0] + c[1][0]) / 2 - 0.03, (c[0][1] + c[1][1]) / 2 - 0.02], c[1], [0.04, -y], d[1], [(d[0][0] + d[1][0]) / 2 + 0.02, (d[0][1] + d[1][1]) / 2 - 0.03], d[0], [x, 0.02], b[1], [(b[0][0] + b[1][0]) / 2 + 0.03, (b[0][1] + b[1][1]) / 2 + 0.02], b[0], [0, y]],
    ];
    const fronts: THREE.BufferGeometry[] = [];
    const bodies: THREE.BufferGeometry[] = [];
    pieces.forEach((pts, k) => {
      const mx = pts.reduce((s, p) => s + p[0], 0) / pts.length;
      const my = pts.reduce((s, p) => s + p[1], 0) / pts.length;
      // shrink every piece a little toward its middle: that is the crack
      const own = pts.map(([px, py]): Pt => {
        const len = Math.hypot(px - mx, py - my) || 1;
        return [px - ((px - mx) / len) * GAP * 0.8, py - ((py - my) / len) * GAP * 0.8];
      });
      const g = slab(outline(own), k === 4 ? 0.125 : 0.1 + r() * 0.02, 0.018, STONE_BOX.z0 + 0.004);
      if (k < 4) g.translate(-mx, -my, 0).rotateX((r() - 0.5) * 0.1).rotateY((r() - 0.5) * 0.1).translate(mx, my, 0);
      const [f, s] = split(g);
      fronts.push(f);
      bodies.push(s);
    });
    // what glows between them
    const coals = new THREE.ShapeGeometry(outline([[-x + 0.06, -y + 0.07], [x - 0.07, -y + 0.06], [x - 0.03, 0], [x - 0.07, y - 0.08], [-x + 0.06, y - 0.07], [-x + 0.03, 0]])).translate(0, 0, 0.03);
    return assemble(fronts, bodies, [coals]);
  },

  // a whalebone plaque: two carved beasts look away from each other over the board
  'stone-bone': () => {
    const s = new THREE.Shape();
    const half: [string, ...number[]][] = [
      ['l', 0.33, -0.63],
      ['q', 0.415, -0.62, 0.41, -0.54],
      ['q', 0.375, -0.3, 0.385, 0],
      ['q', 0.39, 0.2, 0.36, 0.34],
      // neck, jaw, open mouth, snout, brow
      ['q', 0.34, 0.4, 0.37, 0.415],
      ['q', 0.43, 0.425, 0.428, 0.475],
      ['q', 0.405, 0.492, 0.365, 0.486],
      ['q', 0.425, 0.505, 0.424, 0.555],
      ['q', 0.39, 0.655, 0.27, 0.65],
      ['q', 0.13, 0.64, 0.105, 0.545],
      ['q', 0.06, 0.475, 0, 0.47],
    ];
    s.moveTo(0, -0.63);
    for (const [c, ...n] of half) c === 'l' ? s.lineTo(n[0], n[1]) : s.quadraticCurveTo(n[0], n[1], n[2], n[3]);
    for (let k = half.length - 1; k >= 0; k--) {
      const end = k ? half[k - 1].slice(-2) : [0, -0.63];
      const [c, ...n] = half[k];
      const to = end as number[];
      c === 'l' ? s.lineTo(-to[0], to[1]) : s.quadraticCurveTo(-n[0], n[1], -to[0], to[1]);
    }
    const [front, body] = split(slab(s, 0.1, 0.02, STONE_BOX.z0));
    const pegs = [[-0.33, -0.565], [0.33, -0.565]].map(([x, y]) => ball(x, y, 0.066, 0.02, 0.6));
    return assemble([front], [body], pegs);
  },

  // a goldsmith's tablet: dark enamel in a heavy frame with garnets on the corners
  'stone-gold': () => {
    const arch = (x: number, y0: number, y1: number, rise: number) => {
      const s = new THREE.Shape();
      s.moveTo(-x, y0);
      s.lineTo(x, y0);
      s.lineTo(x, y1);
      s.quadraticCurveTo(x * 0.96, y1 + rise, 0, y1 + rise);
      s.quadraticCurveTo(-x * 0.96, y1 + rise, -x, y1);
      s.closePath();
      return s;
    };
    const [front, body] = split(slab(arch(STONE_W + 0.004, -0.625, 0.43, 0.19), 0.095, 0.02, STONE_BOX.z0));
    const gold: THREE.BufferGeometry[] = [];
    // a string of beads inside the frame
    const inner = arch(0.3, -0.505, 0.37, 0.14);
    inner.getSpacedPoints(74).forEach((p, i) => i && gold.push(new THREE.SphereGeometry(0.0155, 6, 4).translate(p.x, p.y, 0.068)));
    for (const [x, y] of [[-0.345, -0.565], [0.345, -0.565]]) gold.push(new THREE.TorusGeometry(0.036, 0.011, 6, 16).translate(x, y, 0.068));
    gold.push(new THREE.TorusGeometry(0.043, 0.012, 6, 18).translate(0, 0.565, 0.068));
    return assemble([front], [body], gold);
  },
};

export const stoneGeometry = (id: StoneId, seed: number) => (id === 'stone-slate' ? runeStoneGeometry(seed) : SHAPES[id](seed));

// ---------- faces ----------

/** Writes r, g, b and height; `x`, `y` are places on the stone. */
type Face = (u: number, v: number, x: number, y: number, out: Float32Array) => void;
/** 0 in the middle where the rune lies, 1 at the edges where ornament may be. */
const quiet = (x: number, y: number) => smooth(0.24, 0.34, Math.hypot(x, Math.max(0, Math.abs(y + 0.03) - 0.2) * 0.8));

interface Skin {
  /** The bare face, before any rune. */
  base: ReturnType<typeof paintPixels>;
  /** Self-light of the bare face (glowing cracks), painted under the light of the rune. */
  glow?: HTMLCanvasElement;
  relief: number;
  material: THREE.MeshStandardMaterialParameters;
  /** How wide the dark bed of the rune is, and how soft its edge: burnt bark against a clean cut. */
  bed: { width: number; blur: number };
}

const face = (at: Face) => paintPixels(W, H, (u, v, out) => at(u, v, (u - 0.5) * 2 * STONE_BOX.x, (0.5 - v) * 2 * STONE_BOX.y, out));

/** Distance to the nearest of a few ring-and-dot marks, as on bone combs. */
const ringDot = (d: number) => Math.max(smooth(0.009, 0.005, Math.abs(d - 0.026)), smooth(0.011, 0.007, d));

const SKINS: Record<Sculpted, () => Skin> = {
  'stone-birch': () => {
    const r = rng(5);
    // lenticels: the dark dashes across a birch
    const dashes = Array.from({ length: 64 }, () => ({ x: (r() - 0.5) * 0.9, y: (r() - 0.5) * 1.3, w: 0.02 + r() * r() * 0.14, h: 0.0035 + r() * 0.0045 }));
    return {
      base: face((u, v, x, y, out) => {
        const big = fbm(u, v, 3, 4, 4, 4);
        const paper = noise2(u, v, 5, 130, 6);
        const fine = fbm(u, v, 30, 50, 2, 9);
        let dark = 0;
        for (const d of dashes) {
          const q = Math.hypot(Math.max(0, Math.abs(x - d.x) - d.w * 0.5) * 0.45, y - d.y - Math.sin(x * 9) * 0.004);
          dark = Math.max(dark, smooth(d.h * 1.5, d.h * 0.6, q));
        }
        // where the outer skin has peeled the bark is pink
        const peel = smooth(0.58, 0.63, fbm(u, v, 3, 9, 4, 27)) * quiet(x, y);
        const t = 0.88 + (big - 0.5) * 0.3 + (paper - 0.5) * 0.1 + (fine - 0.5) * 0.12;
        const c = [232, 222, 202].map((k, i) => k * (1 - peel) + [202, 142, 102][i] * peel);
        for (let i = 0; i < 3; i++) out[i] = (c[i] * (1 - dark) + [58, 42, 34][i] * dark) * t;
        out[3] = 0.6 - peel * 0.22 + dark * 0.14 + (paper - 0.5) * 0.14 + (fine - 0.5) * 0.1;
      }),
      relief: 2.2,
      material: { roughness: 0.78, envMapIntensity: 0.5 },
      bed: { width: 30, blur: 7 },
    };
  },

  'stone-iron': () => {
    const dent = cells(9, 14);
    return {
      base: face((u, v, x, y, out) => {
        const q = Math.abs(x);
        const w = Math.abs(y);
        // the outline again: how far this place is from the blade and from the side (see the shape)
        const k = Math.min(1, Math.max(0, (x + 0.42) / 0.84));
        const blade = 0.5 + 0.48 * k * (1 - k) - w;
        const t = w < 0.2 ? 0 : (0.44 - Math.sqrt(Math.max(0, 0.1936 - 0.56 * (w - 0.2)))) / 0.28;
        const side = 0.3 + 0.12 * t * t - q;
        const old = fbm(u, v, 5, 7, 4, 3);
        const grain = noise2(u, v, 170, 24, 4);
        const [d] = dent(u, v);
        // dark hammered field, silver beaten into cut lines, and the blades ground bright
        const ground = smooth(0.088, 0.078, blade);
        const line = (at: number, half: number, dist: number) => smooth(half + 0.004, half - 0.002, Math.abs(dist - at));
        const wave = 0.137 + 0.013 * Math.sin(x * 62);
        const inBand = smooth(0.026, 0.034, side);
        let silver = Math.max(line(0.106, 0.005, blade), line(0.168, 0.005, blade), line(wave, 0.0055, blade) * smooth(0.02, 0.05, side)) * inBand;
        // the border of the waist, with a row of punched dots inside it
        silver = Math.max(silver, line(0.03, 0.006, side) * smooth(0.1, 0.112, blade));
        const dots = Math.hypot(side - 0.055, (((w / 0.042) % 1) - 0.5) * 0.042);
        silver = Math.max(silver, smooth(0.0115, 0.0075, dots) * smooth(0.19, 0.2, blade));
        silver *= 1 - ground;
        const dark = 0.72 + d * 0.4 + (old - 0.5) * 0.5;
        const c = [46 * dark, 50 * dark, 60 * dark];
        const steel = 0.86 + (grain - 0.5) * 0.3 + (old - 0.5) * 0.16 + smooth(0.02, 0, blade) * 0.2;
        const inlay = 0.9 + (old - 0.5) * 0.3;
        for (let i = 0; i < 3; i++) {
          c[i] += ([176, 184, 196][i] * steel - c[i]) * ground;
          c[i] += ([226, 226, 220][i] * inlay - c[i]) * silver;
          out[i] = c[i];
        }
        // the blade falls away toward its edge; the silver stands a hair proud
        out[3] = 0.55 - (1 - Math.min(1, blade / 0.088)) * 0.45 * ground + d * d * 0.22 * (1 - ground) + silver * 0.3;
      }),
      relief: 3.4,
      material: { roughness: 0.4, metalness: 0.58, envMapIntensity: 1.7 },
      bed: { width: 18, blur: 1.5 },
    };
  },

  'stone-ice': () => {
    const r = rng(12);
    const air = Array.from({ length: 46 }, () => [(r() - 0.5) * 0.84, (r() - 0.5) * 1.2, 0.006 + r() * r() * 0.02]);
    const crack = cells(3, 6);
    return {
      base: face((u, v, x, y, out) => {
        const wob = (fbm(u, v, 4, 5, 4, 2) - 0.5) * 0.24;
        const edge = crack(u + wob, v * 1.5 + wob)[1];
        // a crack is a thin white line with a cloudy wall on one side
        const line = smooth(0.035, 0.006, edge) * (0.45 + 0.55 * quiet(x, y));
        const veil = smooth(0.28, 0, edge) * 0.35 * quiet(x, y);
        let bubble = 0;
        for (const [bx, by, br] of air) bubble = Math.max(bubble, smooth(br * 0.35, br * 0.12, Math.abs(Math.hypot(x - bx, y - by) - br * 0.7)));
        const deep = fbm(u, v, 3, 4, 4, 31);
        const frost = smooth(0.3, 0.44, Math.max(Math.abs(x), Math.abs(y) - 0.2) + (deep - 0.5) * 0.14);
        const white = Math.min(1, line + veil + bubble * 0.7 * quiet(x, y) + frost * 0.55);
        // the lake is dark under the middle and milky toward the broken rim
        const depth = smooth(0.2, 0.8, deep) * 0.6 + 0.4 * quiet(x, y);
        out[0] = (18 + depth * 92) * (1 - white) + 226 * white;
        out[1] = (82 + depth * 108) * (1 - white) + 243 * white;
        out[2] = (132 + depth * 92) * (1 - white) + 252 * white;
        // melted and frozen again: the surface is never flat
        out[3] = 0.5 + (fbm(u, v, 5, 8, 3, 44) - 0.5) * 2.2 - line * 0.3 + frost * 0.12 * noise2(u, v, 60, 90, 2) + bubble * 0.1;
      }),
      relief: 2.6,
      material: { roughness: 0.07, metalness: 0.15, envMapIntensity: 2.4 },
      bed: { width: 30, blur: 6 },
    };
  },

  'stone-ember': () => {
    const crack = cells(6, 25);
    const hot = new Float32Array(W * H);
    let i = 0;
    const base = face((u, v, x, y, out) => {
      const wob = (fbm(u, v, 6, 9, 4, 2) - 0.5) * 0.12;
      const [, edge] = crack(u + wob, v * 1 + wob);
      // burnt wood breaks into small blocks; only the far ones still burn
      const line = smooth(0.11, 0.02, edge);
      const open = quiet(x, y) * smooth(0.36, 0.56, fbm(u, v, 4, 6, 3, 31));
      hot[i++] = line * open;
      const ash = smooth(0.54, 0.74, fbm(u, v, 7, 11, 4, 12)) * 0.6 * quiet(x, y);
      const grain = noise2(u, v, 26, 120, 8);
      const t = 0.72 + (fbm(u, v, 18, 28, 3, 5) - 0.5) * 0.7 + (grain - 0.5) * 0.2;
      for (let k = 0; k < 3; k++) out[k] = ([46, 39, 36][k] * (1 - ash) + [134, 124, 116][k] * ash) * t * (1 - line * 0.7);
      out[3] = 0.62 - line * 0.5 + (grain - 0.5) * 0.14 + ash * 0.06;
    });
    const glow = paintPixels(W, H, (u, v, out) => {
      const c = hot[Math.round(v * H) * W + Math.round(u * W)];
      out[0] = 255 * c;
      out[1] = 84 * c * c;
      out[2] = 10 * c * c;
    }).canvas;
    return { base, glow, relief: 3, material: { roughness: 0.82, envMapIntensity: 0.45 }, bed: { width: 18, blur: 3 } };
  },

  'stone-bone': () => ({
    base: face((u, v, x, y, out) => {
      const age = fbm(u, v, 3, 5, 4, 8);
      const pore = smooth(0.68, 0.82, noise2(u, v, 30, 16, 6)) * 0.5;
      const q = Math.abs(x);
      let cut = 0;
      // a border of two lines with ring-and-dot between them, up to the necks of the beasts
      if (y < 0.37) {
        cut = Math.max(smooth(0.006, 0.003, Math.abs(q - 0.348)), smooth(0.006, 0.003, Math.abs(q - 0.272))) * smooth(-0.6, -0.59, y);
        const step = 0.088;
        cut = Math.max(cut, ringDot(Math.hypot(q - 0.31, ((((y + 0.55) % step) + step) % step) - step / 2)) * smooth(0.36, 0.33, y) * smooth(-0.56, -0.54, y));
        if (q < 0.272) {
          cut = Math.max(cut, smooth(0.006, 0.003, Math.abs(y + 0.53)), smooth(0.006, 0.003, Math.abs(y + 0.59)));
          const zig = Math.abs((((x + 0.5) * 18) % 1) - 0.5) * 2;
          cut = Math.max(cut, smooth(0.006, 0.003, Math.abs(y + 0.58 - zig * 0.04)));
        }
      } else {
        // eyes, nostrils and a mane for the two beasts
        cut = Math.max(cut, ringDot(Math.hypot(q - 0.285, y - 0.575) * 0.85), smooth(0.011, 0.007, Math.hypot(q - 0.398, y - 0.555)));
        for (const k of [0.11, 0.145, 0.18]) cut = Math.max(cut, smooth(0.006, 0.003, Math.abs(Math.hypot(q - 0.285, y - 0.545) - k)) * smooth(0.265, 0.235, q));
        cut = Math.max(cut, smooth(0.006, 0.003, Math.abs(y - 0.487 - (0.366 - q) * 0.25)) * smooth(0.24, 0.26, q));
      }
      const t = 0.9 + (age - 0.5) * 0.34 - pore * 0.2;
      const brown = smooth(0.42, 0.75, age) * 0.35;
      for (let k = 0; k < 3; k++) out[k] = (([234, 219, 184][k] * (1 - brown) + [188, 148, 96][k] * brown) * (1 - cut) + [62, 38, 22][k] * cut) * t;
      out[3] = 0.7 - cut * 0.5 - pore * 0.2;
    }),
    relief: 2.4,
    material: { roughness: 0.46, envMapIntensity: 0.7 },
    bed: { width: 30, blur: 5 },
  }),

  'stone-gold': () => {
    // the frame carries the plait of this game, the field is dark blue enamel over engraved gold
    const PW = 512;
    const PH = 64;
    const [, px] = canvas(PW, PH);
    px.fillStyle = '#303030';
    px.fillRect(0, 0, PW, PH);
    plait(px, PW, PH / 2, 17, 6, RELIEF(11));
    const braid = heightOf(px, PW, PH);
    const garnets = [[-0.345, -0.565, 0.034], [0.345, -0.565, 0.034], [0, 0.565, 0.04]];
    return {
      base: face((u, v, x, y, out) => {
        const q = Math.abs(x);
        // distance to the inner edge of the frame: straight sides, an arch on top
        const roof = 0.37 + 0.14 * Math.sqrt(Math.max(0, 1 - Math.pow(q / 0.3, 2.4)));
        const inField = Math.min(0.3 - q, y + 0.505, roof - y);
        const field = smooth(-0.004, 0.006, inField);
        const wear = fbm(u, v, 6, 9, 4, 31);
        // the plait runs up the sides and along the foot
        const along = y < -0.505 ? x : y;
        const across = y < -0.505 ? (y + 0.565) / 0.05 : y > 0.37 ? 9 : (q - 0.35) / 0.042;
        let h = 0.62;
        if (Math.abs(across) < 1) h = braid[Math.min(PH - 1, Math.floor((across * 0.5 + 0.5) * PH)) * PW + (((Math.floor((along / 0.62 + 2) * PW) % PW) + PW) % PW)] * 0.8 + 0.1;
        else if (y > 0.37 && inField < -0.03) h = 0.62 + 0.2 * Math.sin(Math.atan2(y - 0.2, x) * 60);
        const k = (0.3 + h * h * 1.0) * (0.82 + wear * 0.36);
        // engraved rays under the enamel, faint and away from the rune
        const ray = Math.pow(Math.abs(Math.sin(Math.atan2(y + 0.03, x) * 18)), 6) * 0.5 * quiet(x, y);
        out[0] = (240 * k) * (1 - field) + (16 + ray * 46) * field;
        out[1] = (172 * k) * (1 - field) + (20 + ray * 44) * field;
        out[2] = (66 * k) * (1 - field) + (44 + ray * 52) * field;
        out[3] = h * (1 - field) + 0.3 * field;
        for (const [gx, gy, gr] of garnets) {
          const d = Math.hypot(x - gx, y - gy);
          if (d < gr) {
            const dome = Math.sqrt(1 - (d / gr) * (d / gr));
            out[0] = 120 + dome * 90;
            out[1] = 6 + dome * 16;
            out[2] = 16 + dome * 20;
            out[3] = 0.4 + dome * 0.6;
          }
        }
      }),
      relief: 3,
      material: { roughness: 0.3, metalness: 0.55, envMapIntensity: 1.7 },
      bed: { width: 15, blur: 2 },
    };
  },
};

/** Painted skins stay: every stone of a look is the same skin with another rune. */
const skins = new Map<StoneId, Skin>();
const skinOf = (id: Sculpted) => {
  let s = skins.get(id);
  if (!s) skins.set(id, (s = SKINS[id]()));
  return s;
};

/** The face of a stone: its skin, the dark bed, and the rune in its own colour. */
function runeFace(id: Sculpted, rune: string, hue: number) {
  const skin = skinOf(id);
  const { core, lip, light } = runeInk(id, hue);
  const [bedR, bedG, bedB] = STONE_LOOKS[id].bed;
  const [c, x] = canvas(W, H);
  x.drawImage(skin.base.canvas, 0, 0);
  const [mc, mx] = canvas(W, H);
  const setup = (k: CanvasRenderingContext2D) => {
    k.font = 'bold 290px "Segoe UI Symbol", "Noto Sans Runic", serif';
    k.textAlign = 'center';
    k.textBaseline = 'alphabetic';
    k.lineJoin = 'round';
  };
  setup(mx);
  // centre the glyph by what it really covers: runic letters sit differently in every font
  const m = mx.measureText(rune);
  const gx = W / 2 + (m.actualBoundingBoxLeft - m.actualBoundingBoxRight) / 2;
  const gy = H * 0.52 + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2;
  const write = (k: CanvasRenderingContext2D, width: number, style: string, blur = 0) => {
    k.save();
    setup(k);
    if (blur) {
      k.shadowColor = style;
      k.shadowBlur = blur * 2;
    }
    k.fillStyle = k.strokeStyle = style;
    k.lineWidth = width;
    k.fillText(rune, gx, gy);
    if (width) k.strokeText(rune, gx, gy);
    k.restore();
  };
  // the bed twice: a soft scorch, then the cut itself
  write(x, skin.bed.width + 8, `rgba(${bedR},${bedG},${bedB},.62)`, skin.bed.blur * 2.4);
  write(x, skin.bed.width, `rgb(${bedR},${bedG},${bedB})`, skin.bed.blur);
  write(x, 9, lip);
  write(x, 0, core);
  write(mx, 18, '#fff');
  const cut = soften(heightOf(mx, W, H), W, 2, H);
  void mc;
  const height = skin.base.height.map((h, i) => h * 0.5 * (1 - cut[i] * 0.7) + 0.5 - cut[i] * 0.45);
  const [ec, ex] = canvas(W, H);
  ex.fillStyle = '#000';
  ex.fillRect(0, 0, W, H);
  if (skin.glow) ex.drawImage(skin.glow, 0, 0);
  write(ex, 0, light.halo, 15);
  write(ex, 0, light.core);
  return new THREE.MeshStandardMaterial({
    ...skin.material,
    map: colorTex(c),
    normalMap: dataTex(normalCanvas(height, W, H, skin.relief)),
    emissiveMap: colorTex(ec),
    emissive: '#ffffff',
    emissiveIntensity: RUNE_IDLE,
  });
}

const std = (o: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial(o);
/** Body and fittings; they carry no textures, so one set serves every stone of a look. */
const BODY: Record<StoneId, () => THREE.MeshStandardMaterial[]> = {
  'stone-slate': () => [stoneSideMaterial()],
  'stone-birch': () => [std({ color: '#a9774c', roughness: 0.85, side: THREE.DoubleSide, envMapIntensity: 0.4 }), std({ color: '#a8281e', roughness: 0.8, envMapIntensity: 0.4 })],
  'stone-iron': () => [std({ color: '#7c828c', metalness: 0.75, roughness: 0.4, envMapIntensity: 1.8 }), std({ color: '#b4bac4', metalness: 0.75, roughness: 0.34, envMapIntensity: 2 })],
  'stone-ice': () => [std({ color: '#a4dcf2', roughness: 0.08, metalness: 0.1, emissive: '#1a6a94', emissiveIntensity: 0.4, envMapIntensity: 1.9, flatShading: true })],
  'stone-ember': () => [std({ color: '#2c2420', roughness: 0.85, envMapIntensity: 0.4 }), std({ color: '#1a0600', emissive: '#ff4a08', emissiveIntensity: 1.5 })],
  'stone-bone': () => [std({ color: '#d3bd8c', roughness: 0.5, envMapIntensity: 0.7 }), std({ color: '#8a8d90', metalness: 0.85, roughness: 0.4, envMapIntensity: 1.6 })],
  'stone-gold': () => [std({ color: '#d99a30', metalness: 0.95, roughness: 0.28, envMapIntensity: 2 }), std({ color: '#ffc64e', metalness: 0.95, roughness: 0.22, envMapIntensity: 2.2 })],
};

/** What the stones of one side share. */
export interface StoneKit {
  id: StoneId;
  body: THREE.MeshStandardMaterial[];
}
export const stoneKit = (id: StoneId): StoneKit => ({ id, body: BODY[id]() });
export const disposeStoneKit = (kit: StoneKit) => kit.body.forEach((m) => m.dispose());

/** A rune stone; its first material is the face with the rune (`emissiveIntensity` is how it burns). */
export function buildRuneStone(kit: StoneKit, seed: number, rune: string, hue: number) {
  const front = kit.id === 'stone-slate' ? runeStoneMaterial(rune, hue) : runeFace(kit.id, rune, hue);
  const m = new THREE.Mesh(stoneGeometry(kit.id, seed), [front, ...kit.body]);
  m.castShadow = true;
  m.receiveShadow = true;
  return m;
}
/** Frees what belongs to this stone alone. */
export function disposeRuneStone(m: THREE.Mesh) {
  const front = (m.material as THREE.Material[])[0] as THREE.MeshStandardMaterial;
  for (const x of [front.map, front.normalMap, front.emissiveMap]) x?.dispose();
  front.dispose();
  m.geometry.dispose();
}
