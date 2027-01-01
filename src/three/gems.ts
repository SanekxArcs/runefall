import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { auroraTime } from './aurora';
import { GEM_LOOKS, type GemId } from './gemLooks';
import { cells, dataTex, fbm, paintPixels, rng } from './paint';
import { gemGeometries, gemMaterial } from './props';

// The life stones. Up to HP_LIMIT of them lie on each side, so a stone is one small mesh, and a
// whole side shares a handful of shapes and materials (GemKit). What is caught inside a stone is
// worked out in its shader from where the eye is: no glass, no second pass.
// Rules for a new one: it rests on y = -0.08, and nothing is farther than GEM_REACH from its middle
// or higher than GEM_TOP (the stones of a pile lie 0.4 apart).

export const GEM_REACH = 0.19;
export const GEM_TOP = 0.2;
const FOOT = -0.08;
const TAU = Math.PI * 2;

export interface GemKit {
  id: GemId;
  shapes: THREE.BufferGeometry[];
  /** One look in a few shades, so a pile is not a row of copies. */
  mats: THREE.MeshPhysicalMaterial[];
  /** Lit from inside: a stone in the moment it breaks. */
  hit: THREE.MeshPhysicalMaterial;
}

// ---------- shapes ----------

/** Flat facets from a list of triangles; colours and the metal share are per point. */
function facets(tri: THREE.Vector3[], color?: (p: THREE.Vector3) => [number, number, number]) {
  const geo = new THREE.BufferGeometry();
  geo.setAttribute('position', new THREE.Float32BufferAttribute(tri.flatMap((p) => [p.x, p.y, p.z]), 3));
  if (color) geo.setAttribute('color', new THREE.Float32BufferAttribute(tri.flatMap(color), 3));
  geo.computeVertexNormals();
  return geo;
}

interface Ring {
  /** Share of the outline, and height. */
  k: number;
  y: number;
}
/** A brilliant: the outline repeated in rings, each turned half a step, closed with a flat table and a foot. */
function cut(sides: number, outline: (t: number) => [number, number], rings: Ring[]) {
  const at = rings.map(({ k, y }, j) => Array.from({ length: sides }, (_, i) => {
    const [x, z] = outline(((i + (j % 2 ? 0 : 0.5)) / sides) * TAU);
    return new THREE.Vector3(x * k, y, z * k);
  }));
  const tri: THREE.Vector3[] = [];
  const mid = (j: number) => at[j].reduce((s, p) => s.add(p), new THREE.Vector3()).divideScalar(sides);
  const top = mid(0);
  const foot = mid(at.length - 1);
  for (let i = 0; i < sides; i++) tri.push(top, at[0][i], at[0][(i + 1) % sides]);
  for (let j = 0; j < at.length - 1; j++)
    for (let i = 0; i < sides; i++) {
      const n = (i + 1) % sides;
      const a = at[j];
      const b = at[j + 1];
      if (j % 2) tri.push(a[i], b[i], a[n], a[n], b[i], b[n]);
      else tri.push(a[i], b[i], b[n], a[i], b[n], a[n]);
    }
  const last = at[at.length - 1];
  for (let i = 0; i < sides; i++) tri.push(foot, last[(i + 1) % sides], last[i]);
  return tri;
}

/** A six-sided crystal with a point, from `foot` along `dir`. */
function crystal(foot: THREE.Vector3, dir: THREE.Vector3, r: number, len: number, turn: number) {
  const up = dir.clone().normalize();
  const q = new THREE.Quaternion().setFromUnitVectors(new THREE.Vector3(0, 1, 0), up);
  const P = (i: number, k: number, y: number) => {
    const a = ((i % 6) / 6) * TAU + turn;
    return new THREE.Vector3(Math.cos(a) * r * k, y, Math.sin(a) * r * k).applyQuaternion(q).add(foot);
  };
  const tri: THREE.Vector3[] = [];
  const tip = new THREE.Vector3(r * 0.16, len, 0).applyQuaternion(q).add(foot);
  const neck = len * 0.66;
  for (let i = 0; i < 6; i++) tri.push(P(i, 0.9, 0), P(i, 1, neck), P(i + 1, 0.9, 0), P(i + 1, 0.9, 0), P(i, 1, neck), P(i + 1, 1, neck), P(i, 1, neck), tip, P(i + 1, 1, neck));
  return tri;
}

/** A lump: a ball pushed in and out, flattened where it rests. */
function lump(seed: number, detail: number, size: [number, number, number], rough: number, sharp: boolean) {
  const r = rng(seed);
  const knots = Array.from({ length: sharp ? 9 : 5 }, () => ({ d: new THREE.Vector3(r() - 0.5, r() - 0.5, r() - 0.5).normalize(), h: (r() - 0.45) * rough }));
  const ball = new THREE.IcosahedronGeometry(1, detail);
  const p = ball.attributes.position as THREE.BufferAttribute;
  const v = new THREE.Vector3();
  const nor: number[] = [];
  const shape = (d: THREE.Vector3) => {
    let k = 1;
    // a coal breaks along planes, resin runs round
    for (const { d: n, h } of knots) k = sharp ? Math.min(k, (0.74 + h * 0.5) / Math.max(0.2, d.dot(n))) : k + h * Math.pow(Math.max(0, d.dot(n)), 2);
    const out = d.clone().multiplyScalar(k);
    out.set(out.x * size[0], out.y * size[1], out.z * size[2]);
    out.y = Math.max(FOOT, out.y + FOOT + size[1] * 0.82);
    return out;
  };
  const a = new THREE.Vector3();
  const b = new THREE.Vector3();
  const side = new THREE.Vector3();
  for (let i = 0; i < p.count; i++) {
    v.fromBufferAttribute(p, i).normalize();
    const c = shape(v);
    if (!sharp) {
      // the normal of the shape itself, so no edge of the ball shows
      side.set(Math.abs(v.y) > 0.9 ? 1 : 0, Math.abs(v.y) > 0.9 ? 0 : 1, 0).cross(v).normalize();
      const other = new THREE.Vector3().crossVectors(v, side);
      a.copy(shape(a.copy(v).addScaledVector(side, 0.02).normalize())).sub(c);
      b.copy(shape(b.copy(v).addScaledVector(other, 0.02).normalize())).sub(c);
      const n = a.cross(b);
      if (n.lengthSq() < 1e-14) n.set(0, -1, 0);
      n.normalize();
      nor.push(n.x, n.y, n.z);
    }
    p.setXYZ(i, c.x, c.y, c.z);
  }
  if (sharp) ball.computeVertexNormals();
  else ball.setAttribute('normal', new THREE.Float32BufferAttribute(nor, 3));
  ball.deleteAttribute('uv');
  return ball;
}

const SHAPES: Record<GemId, () => THREE.BufferGeometry[]> = {
  'gem-emerald': () => gemGeometries(),

  // a drop of blood, cut as a pear brilliant
  'gem-ruby': () =>
    [1, 0.93, 1.05].map((k) => {
      const drop = (t: number): [number, number] => [0.158 * Math.sin(t) * Math.pow(Math.sin(t / 2), 1.1) * k, (0.176 * Math.cos(t) + 0.012) / k];
      return facets(cut(14, drop, [{ k: 0.5, y: 0.1 }, { k: 0.8, y: 0.075 }, { k: 1, y: 0.015 }, { k: 0.98, y: -0.005 }, { k: 0.42, y: FOOT }]));
    }),

  // tumbled by the sea; every shape holds something else
  'gem-amber': () =>
    [0, 1, 2, 3].map((k) => {
      const g = lump(60 + k, 5, [0.15, 0.094, 0.122], 0.75, false);
      const n = g.attributes.position.count;
      // which quarter of the picture is caught in this one
      g.setAttribute('uv', new THREE.Float32BufferAttribute(Array.from({ length: n }, () => [k % 2, k >> 1]).flat(), 2));
      return g;
    }),

  // broken out of a geode: a cluster of points, pale at the root
  'gem-amethyst': () =>
    [0, 1, 2].map((k) => {
      const r = rng(81 + k);
      const tri = crystal(new THREE.Vector3(0, FOOT, 0), new THREE.Vector3((r() - 0.5) * 0.3, 1, (r() - 0.5) * 0.3), 0.072, 0.275, r());
      for (let i = 0; i < 6; i++) {
        const a = ((i + r() * 0.5) / 6) * TAU;
        const len = 0.15 + r() * 0.065;
        tri.push(...crystal(new THREE.Vector3(Math.cos(a) * 0.045, FOOT, Math.sin(a) * 0.045), new THREE.Vector3(Math.cos(a), 0.95 + r() * 0.6, Math.sin(a)), 0.039 + r() * 0.014, len, r() * 2));
      }
      for (const p of tri) p.y = Math.max(FOOT, p.y);
      return facets(tri, (p) => {
        const t = Math.min(1, Math.max(0, (p.y - FOOT + Math.hypot(p.x, p.z) * 0.5) / 0.2));
        return [1.7 - t * 0.7, 2.6 - t * 1.6, 1.45 - t * 0.45];
      });
    }),

  // a snow star that never melts: six ridged arms, each with a pair of barbs
  'gem-ice': () =>
    [0, 1].map((k) => {
      const tri: THREE.Vector3[] = [];
      const y0 = -0.012;
      const blade = (x0: number, z0: number, a: number, len: number, w: number, h: number) => {
        const P = (along: number, side: number, y: number) =>
          new THREE.Vector3(x0 + Math.cos(a) * along - Math.sin(a) * side, Math.max(FOOT, y0 + y), z0 + Math.sin(a) * along + Math.cos(a) * side);
        const wide = len * 0.62;
        const tip = P(len, 0, 0);
        const back = P(0, 0, h);
        const under = P(0, 0, -h);
        const top = P(wide, 0, h * 0.92);
        const low = P(wide, 0, -h * 0.92);
        for (const s of [1, -1]) {
          const root = P(0, s * w * 0.62, 0);
          const edge = P(wide, s * w, 0);
          const f = [back, top, root, top, edge, root, top, tip, edge, under, root, low, low, root, edge, low, edge, tip];
          for (let i = 0; i < f.length; i += 3) tri.push(...(s > 0 ? [f[i], f[i + 2], f[i + 1]] : [f[i], f[i + 1], f[i + 2]]));
        }
      };
      for (let i = 0; i < 6; i++) {
        const a = (i / 6) * TAU;
        blade(0, 0, a, 0.187, 0.027, 0.066);
        const q = k ? 0.108 : 0.092;
        for (const s of [1, -1]) blade(Math.cos(a) * q, Math.sin(a) * q, a + s * 1.05, k ? 0.052 : 0.066, 0.0125, 0.04);
      }
      tri.push(...cut(6, (t) => [Math.cos(t) * 0.056, Math.sin(t) * 0.056], [{ k: 0.45, y: 0.088 }, { k: 1, y: 0.04 }, { k: 1, y: -0.05 }, { k: 0.6, y: FOOT }]));
      return facets(tri);
    }),

  // a coal out of the hearth, broken along flat planes
  'gem-ember': () => [0, 1, 2, 3].map((k) => lump(90 + k * 7, 3, [0.19, 0.135, 0.165], 0.34, true)),

  // a moonstone dome in a beaded silver setting
  'gem-moon': () => {
    const part = (g: THREE.BufferGeometry, metal: number) => {
      const flat = g.index ? g : g.clone();
      flat.deleteAttribute('uv');
      flat.setAttribute('metal', new THREE.Float32BufferAttribute(new Float32Array(flat.attributes.position.count).fill(metal), 1));
      return flat;
    };
    const dome = part(new THREE.SphereGeometry(0.142, 24, 9, 0, TAU, 0, Math.PI / 2).scale(1, 0.98, 1).translate(0, -0.035, 0), 0);
    const cup = part(new THREE.LatheGeometry([[0.1, FOOT], [0.15, FOOT + 0.006], [0.166, -0.03], [0.158, -0.006], [0.138, 0.004]].map(([x, y]) => new THREE.Vector2(x, y)), 24), 1);
    const beads = Array.from({ length: 12 }, (_, i) => part(new THREE.SphereGeometry(0.0185, 6, 4).translate(0.163 * Math.cos((i / 12) * TAU), -0.008, 0.163 * Math.sin((i / 12) * TAU)), 1));
    const g = mergeGeometries([dome, cup, ...beads])!;
    [dome, cup, ...beads].forEach((x) => x.dispose());
    return [g];
  },
};

/** The shapes of a look, none wider than its place in the pile. */
export function gemShapes(id: GemId) {
  const shapes = SHAPES[id]();
  for (const g of shapes) {
    const p = g.attributes.position;
    let far = 0;
    for (let i = 0; i < p.count; i++) far = Math.max(far, Math.hypot(p.getX(i), p.getZ(i)));
    const k = (GEM_REACH - 1e-4) / far;
    if (k < 1) g.scale(k, 1, k);
  }
  return shapes;
}

// ---------- materials ----------

/** Adds to a material: where a pixel is in the stone (`P`) and from where it is looked at (`V`, both in the stone's own space). */
function within(m: THREE.MeshPhysicalMaterial, key: string, glow: string, o: { map?: THREE.Texture; metal?: boolean } = {}) {
  const lit = m as THREE.MeshPhysicalMaterial & { inner?: THREE.Texture };
  // a property of the material, so whoever frees the material's textures frees this one too
  if (o.map) lit.inner = o.map;
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, { uInner: { value: o.map ?? null }, uTime: auroraTime });
    const attrs = `varying vec3 vP;\nvarying vec3 vV;\n${o.map ? 'varying vec2 vCell;\n' : ''}${o.metal ? 'varying float vMetal;\n' : ''}`;
    s.vertexShader =
      attrs +
      (o.metal ? 'attribute float metal;\n' : '') +
      s.vertexShader.replace(
        '#include <project_vertex>',
        `#include <project_vertex>
        vP = position;
        vV = (inverse(modelMatrix) * vec4(cameraPosition, 1.0)).xyz - position;
        ${o.map ? 'vCell = CELL;' : ''}${o.metal ? 'vMetal = metal;' : ''}`.replace('CELL', key === 'amber' ? 'uv' : 'vec2(0.0)'),
      );
    // three.js declares uv only for its own maps
    if (key === 'amber') s.vertexShader = s.vertexShader.replace('varying vec3 vP;', '#define USE_UV\nvarying vec3 vP;');
    s.fragmentShader =
      attrs +
      'uniform sampler2D uInner;\nuniform float uTime;\n' +
      s.fragmentShader
        .replace('#include <roughnessmap_fragment>', `#include <roughnessmap_fragment>\n${o.metal ? 'roughnessFactor = mix(roughnessFactor, 0.3, vMetal);' : ''}`)
        .replace('#include <metalnessmap_fragment>', `#include <metalnessmap_fragment>\n${o.metal ? 'metalnessFactor = mix(metalnessFactor, 1.0, vMetal);' : ''}`)
        .replace(
          '#include <emissivemap_fragment>',
          `#include <emissivemap_fragment>
          { vec3 P = vP; vec3 V = normalize(vV); float inside = saturate(dot(normalize(vViewPosition), normal)); ${glow} }`,
        );
  };
  m.customProgramCacheKey = () => `gem-${key}`;
  return m;
}

/** Four small things lost in resin: a fly, an ant, a fern tip, bubbles. Red: how dark it is, green: bubbles. */
function inclusions() {
  const S = 256;
  const H = S / 2;
  const c = document.createElement('canvas');
  c.width = c.height = S;
  const x = c.getContext('2d')!;
  x.fillStyle = '#000';
  x.fillRect(0, 0, S, S);
  x.lineCap = 'round';
  const at = (i: number, turn: number, draw: () => void) => {
    x.save();
    x.translate((i % 2) * H + H / 2, (i >> 1) * H + H / 2);
    x.rotate(turn);
    x.fillStyle = x.strokeStyle = '#f00';
    draw();
    x.restore();
  };
  const oval = (px: number, py: number, rx: number, ry: number, turn = 0) => {
    x.beginPath();
    x.ellipse(px, py, rx, ry, turn, 0, TAU);
    x.fill();
  };
  const legs = (w: number, list: number[][]) => {
    x.lineWidth = w;
    for (const s of [1, -1])
      for (const l of list) {
        x.beginPath();
        for (let i = 0; i < l.length; i += 2) x.lineTo(l[i], l[i + 1] * s);
        x.stroke();
      }
  };
  at(0, 0.5, () => {
    oval(-2, 0, 11, 9);
    oval(14, 0, 8, 8);
    oval(-20, 0, 15, 9);
    legs(3, [[6, 6, 16, 18, 26, 20], [-2, 8, -2, 22, 8, 30], [-8, 8, -18, 20, -18, 32]]);
    x.fillStyle = 'rgba(255,0,0,.45)';
    oval(-16, 17, 23, 9, 2.7);
    oval(-16, -17, 23, 9, -2.7);
  });
  at(1, -0.7, () => {
    oval(-20, 0, 14, 10);
    oval(0, 0, 8, 6);
    oval(18, 0, 9, 8);
    legs(3, [[4, 4, 12, 18, 22, 24], [0, 5, 0, 20, -6, 30], [-4, 4, -14, 16, -26, 24], [25, 4, 34, 8, 40, 4]]);
  });
  at(2, 0.9, () => {
    x.lineWidth = 3;
    x.beginPath();
    x.moveTo(-44, 0);
    x.quadraticCurveTo(0, 10, 44, 0);
    x.stroke();
    for (let k = 0; k < 9; k++) for (const s of [1, -1]) oval(-36 + k * 9, 3 + s * (16 - k * 1.3) * 0.7, (17 - k * 1.5) * 0.7, 3.4, s * 1.1);
  });
  at(3, 0, () => {
    const r = rng(4);
    x.fillStyle = '#0f0';
    for (let k = 0; k < 15; k++) oval((r() - 0.5) * 78, (r() - 0.5) * 66, 2 + r() * 6, 2 + r() * 6);
    // and a seed among them
    x.fillStyle = '#f00';
    oval(-10, 6, 13, 7, 0.5);
    oval(6, 13, 6, 2, 0.5);
  });
  const t = new THREE.CanvasTexture(c);
  t.anisotropy = 4;
  return t;
}

/** Red: open cracks; green: ash and soot. */
function coalTexture() {
  const crack = cells(5, 33);
  const small = cells(13, 8);
  const p = paintPixels(192, 192, (u, v, out) => {
    const wob = (fbm(u, v, 5, 5, 3, 2) - 0.5) * 0.12;
    const wide = Math.max(0, 1 - crack(u + wob, v + wob)[1] / 0.16);
    const thin = Math.max(0, 1 - small(u, v)[1] / 0.16) * 0.5;
    out[0] = 255 * Math.min(1, Math.max(wide, thin * fbm(u, v, 4, 4, 2, 9) * 1.6));
    out[1] = 255 * fbm(u, v, 12, 12, 3, 17);
  });
  return dataTex(p.canvas, true);
}

/** Light thrown about inside a cut stone: every facet shows another piece of it, and it jumps as you look round. */
const FACETS = `vec3 flatN = normalize(cross(dFdx(P), dFdy(P)));
       vec3 bent = reflect(-V, flatN);
       float spark = pow(0.5 + 0.5 * sin(dot(bent, vec3(9.0, 5.0, 11.0)) + P.x * 14.0 + P.z * 9.0), 3.0);`;

const physical = (o: THREE.MeshPhysicalMaterialParameters) =>
  new THREE.MeshPhysicalMaterial({ roughness: 0.07, metalness: 0, ior: 1.6, clearcoat: 1, clearcoatRoughness: 0.04, envMapIntensity: 1.7, ...o });

const MATERIAL: Record<GemId, () => THREE.MeshPhysicalMaterial> = {
  'gem-emerald': gemMaterial,
  'gem-ruby': () =>
    within(
      physical({ color: '#b00c1c', emissive: '#4c0208', emissiveIntensity: 0.75, envMapIntensity: 1.9, ior: 1.76 }),
      'ruby',
      // the fire sits deep in the round end
      `float deep = exp(-dot(P.xz + V.xz * 0.05 - vec2(0.0, -0.04), P.xz + V.xz * 0.05 - vec2(0.0, -0.04)) * 90.0);
       totalEmissiveRadiance += vec3(1.0, 0.05, 0.07) * (0.06 + 0.75 * pow(inside, 4.0) * (0.35 + deep));`,
    ),
  'gem-amber': () =>
    within(
      physical({ color: '#b04c04', emissive: '#4c1a00', emissiveIntensity: 0.5, roughness: 0.16, envMapIntensity: 1.1 }),
      'amber',
      `// follow the line of sight down to the plane where the thing lies; resin bends it
       vec3 ray = normalize(-V + vec3(0.0, -0.9, 0.0));
       vec2 q = P.xz + ray.xz * (P.y + 0.025) / max(0.25, -ray.y);
       vec2 cell = q / 0.25 + 0.5;
       vec2 ok = step(vec2(0.02), cell) * step(cell, vec2(0.98));
       vec4 lost = texture2D(uInner, (floor(vCell + 0.5) + cell) * 0.5) * ok.x * ok.y * smoothstep(-0.03, 0.03, P.y);
       float thick = smoothstep(0.0, 0.9, inside);
       vec3 honey = mix(vec3(0.42, 0.07, 0.0), vec3(1.0, 0.36, 0.015), thick * thick);
       totalEmissiveRadiance += honey * (0.1 + 0.5 * thick * thick) + vec3(1.0, 0.8, 0.4) * lost.g * 0.5;
       totalEmissiveRadiance *= 1.0 - lost.r * 0.97;
       diffuseColor.rgb *= 1.0 - lost.r * 0.93;`,
      { map: inclusions() },
    ),
  'gem-amethyst': () =>
    within(
      physical({ color: '#6a22ae', vertexColors: true, emissive: '#1c0638', emissiveIntensity: 0.9, roughness: 0.1, ior: 1.55 }),
      'amethyst',
      `${FACETS}
       totalEmissiveRadiance += diffuseColor.rgb * (0.08 + 0.55 * pow(inside, 3.0)) + vec3(0.75, 0.3, 1.0) * spark * 0.5;`,
    ),
  'gem-ice': () =>
    within(
      physical({ color: '#2c86bc', emissive: '#0a3c66', emissiveIntensity: 0.5, roughness: 0.05, ior: 1.6, envMapIntensity: 2.6 }),
      'ice',
      // clear in the thick of it, white frost grown over the tips, a cold light along the ridges
      `${FACETS}
       float far = length(P.xz);
       float frost = smoothstep(0.12, 0.185, far);
       float core = exp(-far * far * 150.0);
       diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.93, 0.98, 1.0), frost * 0.85);
       totalEmissiveRadiance += vec3(0.22, 0.72, 1.0) * (0.04 + 0.85 * spark * (1.0 - frost * 0.6)) + vec3(0.6, 0.9, 1.0) * core * 0.25 * inside;`,
    ),
  'gem-ember': () =>
    within(
      physical({ color: '#1d1614', roughness: 0.82, clearcoat: 0, envMapIntensity: 0.5, emissive: '#000000' }),
      'ember',
      `vec3 N = abs(normalize(cross(dFdx(P), dFdy(P))));
       N = pow(N, vec3(6.0));
       N /= N.x + N.y + N.z;
       vec3 q = P * 3.0;
       vec2 tx = texture2D(uInner, q.zy).rg * N.x + texture2D(uInner, q.xz + 0.37).rg * N.y + texture2D(uInner, q.xy + 0.71).rg * N.z;
       // it breathes: slowly, and not all of it at once
       float breath = 0.78 + 0.22 * sin(uTime * 1.7 + q.x * 5.0 + q.z * 3.0);
       float low = smoothstep(0.13, -0.08, P.y);
       float heat = clamp(tx.r * (0.95 + low * 0.4) + low * 0.42, 0.0, 1.0) * breath;
       float ash = smoothstep(0.6, 0.78, tx.g) * smoothstep(0.03, 0.11, P.y) * (1.0 - tx.r);
       diffuseColor.rgb = mix(diffuseColor.rgb, vec3(0.3, 0.29, 0.29), ash * 0.55);
       totalEmissiveRadiance += vec3(3.0, 0.5, 0.012) * heat * heat + vec3(1.2, 0.7, 0.08) * pow(heat, 5.0);`,
      { map: coalTexture() },
    ),
  'gem-moon': () =>
    within(
      physical({ color: '#b6bfd8', emissive: '#20283c', emissiveIntensity: 0.35, roughness: 0.14, ior: 1.52, envMapIntensity: 1.5 }),
      'moon',
      `// a crescent of light hangs inside the stone and slides as you look round it
       vec2 q = P.xz * 7.0 + V.xz * 0.16;
       float disc = smoothstep(0.84, 0.66, length(q));
       float shade = smoothstep(0.5, 0.82, length(q - vec2(0.34, -0.2)));
       float moon = disc * shade;
       float sheen = exp(-dot(q - V.xz * 0.5, q - V.xz * 0.5) * 2.2);
       totalEmissiveRadiance += (vec3(0.86, 0.93, 1.0) * moon * 0.85 + vec3(0.1, 0.3, 0.95) * sheen * 0.5) * (1.0 - vMetal);
       diffuseColor.rgb = mix(mix(diffuseColor.rgb * vec3(0.5, 0.56, 0.74), vec3(1.0), moon * 0.5), vec3(0.86, 0.85, 0.82), vMetal);`,
      { metal: true },
    ),
};

/** Shades of one look: lightness shifts. */
const SHADES = [0, 0.028, -0.026, 0.012];

/** Everything one side's pile needs; two sides with the same stones share it. */
export function gemKit(id: GemId): GemKit {
  const base = MATERIAL[id]();
  const copy = () => {
    // clone() does not carry the shader hook over, nor what the hook reads
    const m = base.clone() as typeof base & { inner?: THREE.Texture };
    m.onBeforeCompile = base.onBeforeCompile;
    m.customProgramCacheKey = base.customProgramCacheKey;
    m.inner = (base as typeof m).inner;
    return m;
  };
  const mats = SHADES.map((l, k) => {
    const m = copy();
    m.color.offsetHSL((k - 1.5) * 0.008, 0, l);
    return m;
  });
  const hit = copy();
  hit.emissive.set(GEM_LOOKS[id].hit);
  hit.emissiveIntensity = 1.5;
  base.dispose();
  return { id, shapes: gemShapes(id), mats, hit };
}

/** A stone of the pile; its place in the pile decides its shape and shade. */
export function dressGem(m: THREE.Mesh, kit: GemKit, j: number) {
  m.geometry = kit.shapes[j % kit.shapes.length];
  m.material = kit.mats[(j * 7 + (j >> 2)) % kit.mats.length];
}

export function disposeGems(kit: GemKit) {
  kit.shapes.forEach((g) => g.dispose());
  for (const m of [...kit.mats, kit.hit]) {
    (m as typeof m & { inner?: THREE.Texture }).inner?.dispose();
    m.dispose();
  }
}
