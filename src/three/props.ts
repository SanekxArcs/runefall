import * as THREE from 'three';
import { BOWL_INNER_R, FLOOR_Y } from './physics';
import { RELIEF, canvas, colorTex, dataTex, fbm, heightOf, noise2, normalCanvas, paintPixels, plait, rng } from './paint';

// The things on the table, shared by the match (Scene3D), the menu backdrop (HeroScene) and the
// coin toss: the light they reflect, bowls, rune stones, cut gems and the woven centre band.

// ---------- light ----------

/**
 * What polished things mirror: a dark hall with a hearth on one side, a few candles and a cold
 * smoke hole above. `rafters` is the light thrown back from the roof: flat metal seen from above
 * mirrors nothing else. Without all this gold and gems have nothing to reflect and look like plastic.
 */
export function hallEnvironment(renderer: THREE.WebGLRenderer, rafters = { color: '#d8a878', power: 0.42 }) {
  const hall = new THREE.Scene();
  const lit: THREE.Mesh[] = [];
  const glow = (color: string, power: number, w: number, h: number, at: [number, number, number]) => {
    const m = new THREE.Mesh(
      new THREE.PlaneGeometry(w, h),
      new THREE.MeshBasicMaterial({ color: new THREE.Color(color).multiplyScalar(power), side: THREE.DoubleSide }),
    );
    m.position.set(...at);
    m.lookAt(0, 0, 0);
    hall.add(m);
    lit.push(m);
  };
  const shell = new THREE.Mesh(new THREE.SphereGeometry(20, 24, 16), new THREE.MeshBasicMaterial({ color: '#1d1611', side: THREE.BackSide }));
  hall.add(shell);
  lit.push(shell);
  glow('#ff8a3a', 9, 7, 4, [-12, 3, 2]); // hearth
  glow('#ffd9a0', 7, 9, 3, [-3, 13, 6]); // lamp over the table
  glow(rafters.color, rafters.power, 26, 26, [0.01, 15, 0]);
  glow('#9fc0ff', 1.8, 8, 5, [7, 11, -9]); // smoke hole, night sky
  glow('#ffc070', 14, 0.9, 1.6, [10, 4, 7]);
  glow('#ffc070', 14, 0.8, 1.4, [5, 5, 12]);
  glow('#ffb060', 10, 0.8, 1.4, [-6, 6, -12]);
  const gen = new THREE.PMREMGenerator(renderer);
  const target = gen.fromScene(hall, 0.02);
  gen.dispose();
  for (const m of lit) {
    m.geometry.dispose();
    (m.material as THREE.Material).dispose();
  }
  return target;
}

/** Light pool: the table falls off into the dark away from the middle, with a few old stains. */
export function tableShade() {
  const S = 512;
  const [c, x] = canvas(S);
  const r = rng(11);
  for (let i = 0; i < 26; i++) {
    const cx = r() * S;
    const cy = r() * S;
    const rad = 14 + r() * 46;
    const g = x.createRadialGradient(cx, cy, 0, cx, cy, rad);
    g.addColorStop(0, `rgba(12,6,3,${0.05 + r() * 0.09})`);
    g.addColorStop(1, 'rgba(12,6,3,0)');
    x.fillStyle = g;
    x.fillRect(0, 0, S, S);
  }
  const g = x.createRadialGradient(S / 2, S / 2, S * 0.1, S / 2, S / 2, S * 0.5);
  g.addColorStop(0, 'rgba(9,6,5,0)');
  g.addColorStop(0.4, 'rgba(9,6,5,.2)');
  g.addColorStop(0.72, 'rgba(9,6,5,.66)');
  g.addColorStop(1, 'rgba(9,6,5,.94)');
  x.fillStyle = g;
  x.fillRect(0, 0, S, S);
  const m = new THREE.Mesh(
    new THREE.PlaneGeometry(26, 26),
    new THREE.MeshBasicMaterial({ map: colorTex(c), transparent: true, depthWrite: false, toneMapped: false }),
  );
  m.rotation.x = -Math.PI / 2;
  m.position.y = 0.003;
  return m;
}

/** Soft dark disc: contact shadow under a thing that sits on the table. */
export function contactShadowTexture() {
  const S = 256;
  const [c, x] = canvas(S);
  const g = x.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  g.addColorStop(0, 'rgba(0,0,0,1)');
  g.addColorStop(0.62, 'rgba(0,0,0,.92)');
  g.addColorStop(0.78, 'rgba(0,0,0,.42)');
  g.addColorStop(0.9, 'rgba(0,0,0,.12)');
  g.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, S, S);
  return colorTex(c);
}

// ---------- centre band ----------

/** Tablet-woven wool band laid across the middle of the table: it splits the two sides. */
export function wovenBand(length: number, width: number) {
  const W = 512;
  const H = 128;
  const [c, x] = canvas(W, H);
  const [hc, hx] = canvas(W, H);
  x.fillStyle = '#571a16';
  x.fillRect(0, 0, W, H);
  hx.fillStyle = '#6a6a6a';
  hx.fillRect(0, 0, W, H);
  const stripe = (y: number, h: number, col: string, hv: string) => {
    x.fillStyle = col;
    hx.fillStyle = hv;
    for (const yy of [y, H - y - h]) {
      x.fillRect(0, yy, W, h);
      hx.fillRect(0, yy, W, h);
    }
  };
  stripe(0, 9, '#2a2320', '#505050');
  stripe(9, 5, '#b98a3c', '#9a9a9a');
  stripe(14, 4, '#2a2320', '#505050');
  const cols = ['#d3a24a', '#c9b48c', '#b5822f'];
  plait(x, W, H / 2, 24, 4, [
    { width: 19, style: '#260b09' },
    { width: 12, style: (s) => cols[s] },
    { width: 4, style: 'rgba(255,236,190,.28)' },
  ]);
  plait(hx, W, H / 2, 24, 4, RELIEF(12));
  // the weave: slanted stitches over everything
  for (let yy = 0; yy < H; yy += 4)
    for (let xx = 0; xx < W; xx += 4) {
      const on = (((yy / 4) & 1 ? xx + yy : xx - yy) / 4) & 1;
      x.fillStyle = on ? 'rgba(0,0,0,.2)' : 'rgba(255,235,210,.05)';
      x.fillRect(xx, yy, 4, 4);
      hx.fillStyle = on ? 'rgba(0,0,0,.3)' : 'rgba(255,255,255,.1)';
      hx.fillRect(xx, yy, 4, 4);
    }
  const map = colorTex(c, true);
  const normalMap = dataTex(normalCanvas(heightOf(hx, W, H), W, H, 1.6), true);
  const n = Math.round(length / (width * 4));
  map.repeat.set(n, 1);
  normalMap.repeat.set(n, 1);
  const m = new THREE.Mesh(new THREE.PlaneGeometry(length, width), new THREE.MeshStandardMaterial({ map, normalMap, roughness: 0.95, envMapIntensity: 0.3 }));
  m.rotation.x = -Math.PI / 2;
  m.position.y = 0.012;
  m.receiveShadow = true;
  return m;
}

// ---------- bowl ----------

/** A slab of ash wood seen from the side of the grain; the bowl is "turned" out of it. */
function slab() {
  const S = 512;
  const p = paintPixels(S, S, (u, v, out) => {
    // rings of a trunk cut lengthwise: long ovals stretched along u
    const warp = fbm(u, v, 2, 4, 4, 3) * 0.32;
    const d = Math.hypot((u - 0.42) * 0.42, v - 0.55 + warp * 0.5);
    const ring = (d * 24 + warp * 3) % 1;
    const late = Math.pow(ring, 3.2);
    const fibre = noise2(u, v, 10, 220, 5) * 0.6 + noise2(u, v, 24, 250, 9) * 0.4;
    const pore = noise2(u, v, 40, 250, 13) > 0.8 ? 0.16 : 0;
    const tone = 0.9 - late * 0.27 + (fibre - 0.5) * 0.24 - pore + (fbm(u, v, 3, 3, 3, 21) - 0.5) * 0.3;
    out[0] = 158 * tone;
    out[1] = 108 * tone;
    out[2] = 68 * tone;
    out[3] = 0.5 + (fibre - 0.5) * 0.3 - late * 0.08 - pore * 0.6;
  });
  return { map: colorTex(p.canvas, true), normalMap: dataTex(normalCanvas(p.height, S, S, 1.3), true) };
}

function rimMaps() {
  const W = 512;
  const H = 128;
  const [hc, hx] = canvas(W, H);
  void hc;
  hx.fillStyle = '#4a4a4a';
  hx.fillRect(0, 0, W, H);
  hx.fillStyle = '#e0e0e0';
  hx.fillRect(0, 0, W, 13);
  hx.fillRect(0, H - 13, W, 13);
  plait(hx, W, H / 2, 27, 4, RELIEF(14));
  const height = heightOf(hx, W, H);
  // colour follows the relief: worn bright on top, dark patina in the grooves
  const p = paintPixels(W, H, (u, v, out) => {
    const h = height[Math.min(H - 1, Math.floor(v * H)) * W + Math.min(W - 1, Math.floor(u * W))];
    const wear = 0.75 + fbm(u, v, 8, 2, 4, 31) * 0.5;
    const k = (0.16 + h * h * 0.95) * wear;
    out[0] = Math.min(255, 214 * k);
    out[1] = Math.min(255, 158 * k);
    out[2] = Math.min(255, 84 * k);
    out[3] = h;
  });
  return { map: colorTex(p.canvas, true), normalMap: dataTex(normalCanvas(height, W, H, 3), true) };
}

export interface BowlKit {
  wood: THREE.MeshStandardMaterial;
  bronze: THREE.MeshStandardMaterial;
}
export function bowlKit(): BowlKit {
  const w = slab();
  const rim = rimMaps();
  rim.map.repeat.set(9, 1);
  rim.normalMap.repeat.set(9, 1);
  return {
    wood: new THREE.MeshStandardMaterial({ ...w, roughness: 0.52, vertexColors: true, side: THREE.DoubleSide, envMapIntensity: 0.6 }),
    bronze: new THREE.MeshStandardMaterial({ ...rim, metalness: 0.95, roughness: 0.38, envMapIntensity: 2.6 }),
  };
}

/** Turned bowl with a bronze band let into its rim. Its inside matches the physics walls. */
export function buildBowl(kit: BowlKit, seed = 0) {
  const g = new THREE.Group();
  const R = BOWL_INNER_R;
  const ca = Math.cos(seed * 0.5);
  const sa = Math.sin(seed * 0.5);
  const v = (r: number, y: number) => new THREE.Vector2(r, y);
  /** Lathe whose texture is projected from above (one slab of wood) and darkened by `shade(y, r)`. */
  const turned = (pts: THREE.Vector2[], shade: (y: number, r: number) => number) => {
    const geo = new THREE.LatheGeometry(new THREE.SplineCurve(pts).getPoints(20), 96);
    const pos = geo.attributes.position as THREE.BufferAttribute;
    const uv = geo.attributes.uv as THREE.BufferAttribute;
    const col = new Float32Array(pos.count * 3);
    for (let i = 0; i < pos.count; i++) {
      const x = pos.getX(i);
      const y = pos.getY(i);
      const z = pos.getZ(i);
      // stays inside one slab (its grain does not tile); each bowl is cut at another angle
      uv.setXY(i, (x * ca - z * sa) * 0.26 + 0.5, (x * sa + z * ca) * 0.26 + y * 0.2 + 0.5);
      col.fill(shade(y, Math.hypot(x, z)), i * 3, i * 3 + 3);
    }
    geo.setAttribute('color', new THREE.BufferAttribute(col, 3));
    return geo;
  };
  // the floor and the wall are one curve; corners and the foot of the wall sit in shade
  const inside = turned(
    [v(0.001, FLOOR_Y), v(R * 0.45, FLOOR_Y), v(R * 0.84, FLOOR_Y + 0.002), v(R - 0.04, FLOOR_Y + 0.05), v(R + 0.045, 0.3), v(R + 0.1, 0.585)],
    (y, r) => {
      const wall = Math.min(1, Math.max(0, (y - FLOOR_Y) / 0.45));
      const corner = Math.exp(-Math.pow((r - R) / 0.24, 2)) * (1 - wall);
      return 0.92 - corner * 0.62 - (wall > 0 ? 0.12 * (1 - wall) : 0);
    },
  );
  const outside = turned(
    [v(R + 0.265, 0.575), v(R + 0.3, 0.46), v(R + 0.27, 0.27), v(R + 0.14, 0.09), v(R - 0.02, 0.03), v(R - 0.05, 0)],
    (y) => 0.38 + 0.6 * Math.min(1, y / 0.45),
  );
  const lip = new THREE.LatheGeometry([v(R + 0.268, 0.572), v(R + 0.255, 0.612), v(R + 0.112, 0.612), v(R + 0.1, 0.58)], 96);
  // the ornament belongs on the flat top only: stretch it there, plain edge on the sides
  const uv = lip.attributes.uv as THREE.BufferAttribute;
  const pos = lip.attributes.position as THREE.BufferAttribute;
  for (let i = 0; i < uv.count; i++) {
    const r = Math.hypot(pos.getX(i), pos.getZ(i));
    uv.setY(i, Math.min(1, Math.max(0, (r - (R + 0.105)) / 0.157)));
  }
  for (const [geo, mat] of [
    [inside, kit.wood],
    [outside, kit.wood],
    [lip, kit.bronze],
  ] as const) {
    const m = new THREE.Mesh(geo, mat);
    m.castShadow = true;
    m.receiveShadow = true;
    g.add(m);
  }
  return g;
}

// ---------- gems ----------

/** Cut stones: an oval step cut with flat facets, in a few proportions. Rests on y = -0.08. */
export function gemGeometries(n = 5) {
  return Array.from({ length: n }, (_, k) => {
    const r = rng(40 + k);
    const sides = 8 + (k % 2) * 2;
    const ring = (rad: number, y: number, turn: number) =>
      Array.from({ length: sides }, (_, i) => {
        const a = ((i + turn) / sides) * Math.PI * 2;
        const j = 1 + (r() - 0.5) * 0.05;
        return new THREE.Vector3(Math.cos(a) * rad * j, y, Math.sin(a) * rad * 0.8 * j);
      });
    const table = ring(0.085, 0.085, 0.5);
    const crown = ring(0.142, 0.045, 0);
    const girdle = ring(0.168, -0.005, 0.5);
    const foot = ring(0.1, -0.08, 0);
    const tri: number[] = [];
    const push = (...p: THREE.Vector3[]) => p.forEach((q) => tri.push(q.x, q.y, q.z));
    const top = new THREE.Vector3(0, 0.085, 0);
    const base = new THREE.Vector3(0, -0.08, 0);
    // rings are offset by half a step, so the bands between them are triangles
    const band = (a: THREE.Vector3[], b: THREE.Vector3[], shift: number) => {
      for (let i = 0; i < sides; i++) {
        const a0 = a[i];
        const a1 = a[(i + 1) % sides];
        const b0 = b[(i + shift) % sides];
        const b1 = b[(i + shift + 1) % sides];
        push(a0, a1, b0);
        push(b0, a1, b1);
      }
    };
    for (let i = 0; i < sides; i++) push(top, table[(i + 1) % sides], table[i]);
    band(table, crown, 1);
    band(crown, girdle, 0);
    band(girdle, foot, 1);
    for (let i = 0; i < sides; i++) push(base, foot[i], foot[(i + 1) % sides]);
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.Float32BufferAttribute(tri, 3));
    geo.computeVertexNormals();
    return geo;
  });
}

/** Emerald: mirror facets outside, light that seems to gather inside when you look straight in. */
export function gemMaterial() {
  const m = new THREE.MeshPhysicalMaterial({
    color: '#0a7a4c',
    roughness: 0.06,
    metalness: 0,
    ior: 1.6,
    specularIntensity: 1,
    clearcoat: 1,
    clearcoatRoughness: 0.04,
    emissive: '#06402a',
    emissiveIntensity: 0.6,
    envMapIntensity: 1.7,
    side: THREE.DoubleSide,
  });
  m.onBeforeCompile = (s) => {
    s.fragmentShader = s.fragmentShader.replace(
      '#include <emissivemap_fragment>',
      `#include <emissivemap_fragment>
      { float inside = saturate( dot( normalize( vViewPosition ), normal ) );
        totalEmissiveRadiance += diffuseColor.rgb * ( 0.12 + 1.5 * pow( inside, 5.0 ) ); }`,
    );
  };
  return m;
}

// ---------- rune stones ----------

export const STONE_W = 0.4;

/** Outline of a hand-split standing stone, a little different for each seed. */
export function runeStoneGeometry(seed: number) {
  const r = rng(seed * 101 + 5);
  const w = STONE_W;
  const j = (n: number) => (r() - 0.5) * n;
  const s = new THREE.Shape();
  const lean = j(0.1);
  s.moveTo(-w + 0.03, -0.62);
  s.lineTo(w - 0.05, -0.62 + j(0.02));
  s.lineTo(w, -0.55);
  s.lineTo(w - 0.015 + j(0.03), -0.1 + j(0.2));
  s.lineTo(w - 0.02, 0.26 + j(0.06));
  s.quadraticCurveTo(w - 0.06, 0.48, 0.13 + lean, 0.6);
  s.lineTo(-0.08 + lean, 0.615);
  s.quadraticCurveTo(-w + 0.07, 0.5, -w + 0.01, 0.27 + j(0.06));
  s.lineTo(-w + 0.02 + j(0.03), -0.05 + j(0.2));
  s.lineTo(-w, -0.56);
  s.closePath();
  return new THREE.ExtrudeGeometry(s, { depth: 0.08, bevelEnabled: true, bevelThickness: 0.03, bevelSize: 0.03, bevelSegments: 2, curveSegments: 8 });
}

let stoneBase: ReturnType<typeof paintPixels> | null = null;
const SW = 320;
const SH = 500;
/** Fine-grained slate, shared by every stone. */
function slate() {
  return (stoneBase ??= paintPixels(SW, SH, (u, v, out) => {
    const big = fbm(u, v, 3, 5, 4, 2);
    const grain = fbm(u, v, 48, 75, 3, 8);
    const layer = noise2(u + big * 0.1, v + big * 0.35, 2, 26, 17);
    const lichen = Math.max(0, fbm(u, v, 6, 9, 4, 44) - 0.62) * 2.4;
    const t = 0.62 + big * 0.5 + (grain - 0.5) * 0.4 + (layer - 0.5) * 0.16;
    out[0] = 74 * t + 34 * lichen;
    out[1] = 80 * t + 34 * lichen;
    out[2] = 90 * t + 6 * lichen;
    out[3] = 0.55 + (big - 0.5) * 0.5 + (grain - 0.5) * 0.3 + (layer - 0.5) * 0.25;
  }));
}

/** Front of a rune stone: slate with the rune cut deep and filled with coloured light. */
export function runeStoneMaterial(rune: string, hue: number) {
  const base = slate();
  const [c, x] = canvas(SW, SH);
  x.drawImage(base.canvas, 0, 0);
  const font = 'bold 290px "Segoe UI Symbol", "Noto Sans Runic", serif';
  const [mc, mx] = canvas(SW, SH);
  const setup = (k: CanvasRenderingContext2D) => {
    k.font = font;
    k.textAlign = 'center';
    k.textBaseline = 'alphabetic';
    k.lineJoin = 'round';
  };
  setup(mx);
  // centre the glyph by what it really covers: runic letters sit differently in every font
  const m = mx.measureText(rune);
  const gx = SW / 2 + (m.actualBoundingBoxLeft - m.actualBoundingBoxRight) / 2;
  const gy = SH * 0.55 + (m.actualBoundingBoxAscent - m.actualBoundingBoxDescent) / 2;
  mx.fillStyle = '#fff';
  mx.strokeStyle = '#fff';
  mx.lineWidth = 9;
  mx.fillText(rune, gx, gy);
  mx.strokeText(rune, gx, gy);
  const cut = heightOf(mx, SW, SH);
  const [bc, bx] = canvas(SW, SH);
  bx.filter = 'blur(4px)';
  bx.drawImage(mc, 0, 0);
  bx.filter = 'none';
  const soft = heightOf(bx, SW, SH);
  void bc;
  const height = base.height.map((h, i) => h * 0.5 + 0.5 - soft[i] * 0.7 * (cut[i] > 0.2 ? 1 : 0.5));
  // chiselled edge: dark cut, lit lower lip
  setup(x);
  x.lineWidth = 22;
  x.strokeStyle = 'rgba(8,8,12,.55)';
  x.strokeText(rune, gx, gy);
  x.lineWidth = 9;
  x.strokeStyle = `hsl(${hue} 45% 26%)`;
  x.strokeText(rune, gx, gy);
  x.fillStyle = `hsl(${hue} 70% 64%)`;
  x.fillText(rune, gx, gy);
  // light comes out of the cut only
  const [ec, ex] = canvas(SW, SH);
  ex.fillStyle = '#000';
  ex.fillRect(0, 0, SW, SH);
  setup(ex);
  ex.save();
  ex.shadowColor = `hsl(${hue} 90% 45%)`;
  ex.shadowBlur = 34;
  ex.fillStyle = `hsl(${hue} 85% 52%)`;
  ex.fillText(rune, gx, gy);
  ex.restore();
  ex.fillStyle = `hsl(${hue} 92% 70%)`;
  ex.fillText(rune, gx, gy);
  const maps = { map: colorTex(c), normalMap: dataTex(normalCanvas(height, SW, SH, 2.4)), emissiveMap: colorTex(ec) };
  for (const t of Object.values(maps)) {
    // the front face carries shape coordinates as uv
    t.repeat.set(1 / (2 * STONE_W + 0.06), 1 / 1.3);
    t.offset.set(0.5, 0.65 / 1.3);
  }
  return new THREE.MeshStandardMaterial({ ...maps, roughness: 0.7, emissive: new THREE.Color('#ffffff'), emissiveIntensity: RUNE_IDLE });
}
/** How brightly a rune burns: waiting, chosen, being cast. */
export const RUNE_IDLE = 0.5;
export const RUNE_CHOSEN = 1.5;
export const RUNE_CAST = 2.2;

/** Rough broken sides of a rune stone. */
export function stoneSideMaterial() {
  return new THREE.MeshStandardMaterial({ color: '#4b5059', roughness: 0.85 });
}

// ---------- air ----------

/** Embers and dust drifting up through the firelight. */
export class Motes {
  readonly points: THREE.Points;
  private seed: Float32Array;
  constructor(
    private n: number,
    private box: THREE.Vector3,
    map: THREE.Texture,
  ) {
    const geo = new THREE.BufferGeometry();
    geo.setAttribute('position', new THREE.BufferAttribute(new Float32Array(n * 3), 3));
    const r = rng(99);
    this.seed = Float32Array.from({ length: n * 4 }, () => r());
    this.points = new THREE.Points(
      geo,
      new THREE.PointsMaterial({ map, size: 0.055, transparent: true, opacity: 0.55, depthWrite: false, blending: THREE.AdditiveBlending, color: '#ffb060' }),
    );
    this.points.frustumCulled = false;
    this.update(0);
  }
  /** `t` in seconds. */
  update(t: number) {
    const p = this.points.geometry.attributes.position as THREE.BufferAttribute;
    const { x, y, z } = this.box;
    for (let i = 0; i < this.n; i++) {
      const a = this.seed[i * 4];
      const b = this.seed[i * 4 + 1];
      const c = this.seed[i * 4 + 2];
      const d = this.seed[i * 4 + 3];
      const up = (c + t * (0.018 + d * 0.03)) % 1;
      p.setXYZ(i, (a - 0.5) * x + Math.sin(t * 0.3 + d * 20) * 0.35, 0.1 + up * y, (b - 0.5) * z + Math.cos(t * 0.24 + a * 20) * 0.35);
    }
    p.needsUpdate = true;
  }
}
