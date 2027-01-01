import * as THREE from 'three';
import { coinFace } from './coinArt';
import type { CoinId } from './coinLooks';
import type { FaceKind } from '../engine/data';
import { ICON } from '../ui/gameIcons';
import { DICE_SKINS, DiceSkin, DiceSkinId } from './diceSkins';
import { type Aurora, setAurora } from './aurora';
import { canvas as paintCanvas, colorTex, dataTex, fbm, heightOf, noise2, normalCanvas, paintPixels, rng } from './paint';

// All textures are painted on canvases at runtime: no image assets to ship.

const GLYPH: Record<FaceKind, string> = {
  axe: ICON.axe,
  arrow: ICON.arrow,
  helm: ICON.helm,
  shield: ICON.shield,
  hand: ICON.hand,
};

function canvas(w: number, h = w) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d')!] as const;
}

function noise(ctx: CanvasRenderingContext2D, w: number, h: number, alpha: number, n = 9000, size = 2) {
  for (let i = 0; i < n; i++) {
    const v = Math.random() < 0.5 ? 0 : 255;
    ctx.fillStyle = `rgba(${v},${v},${v},${Math.random() * alpha})`;
    ctx.fillRect(Math.random() * w, Math.random() * h, size, size);
  }
}

const tex = (c: HTMLCanvasElement) => {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
};

// ---------- dice skins ----------

export { DICE_SKINS } from './diceSkins';
export type { DiceSkin, DiceSkinId } from './diceSkins';

/** A star with four thin rays. */
function star(x: CanvasRenderingContext2D, cx: number, cy: number, r: number) {
  x.fillStyle = '#f4fbff';
  x.beginPath();
  for (let k = 0; k < 8; k++) {
    const q = k % 2 ? r * 0.2 : r;
    x.lineTo(cx + Math.cos((k * Math.PI) / 4) * q, cy + Math.sin((k * Math.PI) / 4) * q);
  }
  x.fill();
}

function dieSurface(x: CanvasRenderingContext2D, S: number, s: DiceSkin) {
  const g = x.createRadialGradient(S * 0.35, S * 0.3, 10, S / 2, S / 2, S * 0.75);
  g.addColorStop(0, s.base[0]);
  g.addColorStop(0.6, s.base[1]);
  g.addColorStop(1, s.base[2]);
  x.fillStyle = g;
  x.fillRect(0, 0, S, S);
  const R = Math.random;
  switch (s.pattern) {
    case 'pores': {
      noise(x, S, S, 0.08, 5000, 2);
      const dark = s.ink.startsWith('#f');
      for (let i = 0; i < 90; i++) {
        x.fillStyle = dark ? `rgba(30,5,2,${0.12 + R() * 0.12})` : `rgba(110,80,40,${0.08 + R() * 0.1})`;
        x.beginPath();
        x.arc(R() * S, R() * S, 1 + R() * 1.6, 0, Math.PI * 2);
        x.fill();
      }
      break;
    }
    case 'ivory': {
      // dentine: soft parallel striations with a slight wave, and a couple of hairline cracks
      for (let i = 0; i < 40; i++) {
        const y0 = R() * S;
        x.strokeStyle = R() < 0.5 ? `rgba(160,130,80,${0.05 + R() * 0.07})` : `rgba(255,255,255,${0.08 + R() * 0.1})`;
        x.lineWidth = 1 + R() * 3;
        x.beginPath();
        for (let xx = 0; xx <= S; xx += 16) {
          const yy = y0 + Math.sin(xx / 40 + y0) * 4;
          if (xx === 0) x.moveTo(xx, yy);
          else x.lineTo(xx, yy);
        }
        x.stroke();
      }
      for (let i = 0; i < 3; i++) {
        let px = R() * S;
        let py = R() * S;
        x.strokeStyle = 'rgba(90,65,30,.25)';
        x.lineWidth = 1;
        x.beginPath();
        x.moveTo(px, py);
        for (let k = 0; k < 6; k++) x.lineTo((px += (R() - 0.5) * 30), (py += 6 + R() * 10));
        x.stroke();
      }
      noise(x, S, S, 0.05, 3000, 2);
      break;
    }
    case 'brushed': {
      for (let i = 0; i < 700; i++) {
        const yy = R() * S;
        const xx = R() * S;
        x.strokeStyle = R() < 0.5 ? `rgba(255,255,255,${R() * 0.12})` : `rgba(0,0,0,${R() * 0.14})`;
        x.lineWidth = 1;
        x.beginPath();
        x.moveTo(xx, yy);
        x.lineTo(xx + 30 + R() * 120, yy);
        x.stroke();
      }
      // a few pits
      for (let i = 0; i < 40; i++) {
        x.fillStyle = `rgba(20,16,12,${0.1 + R() * 0.15})`;
        x.beginPath();
        x.arc(R() * S, R() * S, 0.8 + R() * 1.4, 0, Math.PI * 2);
        x.fill();
      }
      break;
    }
    case 'amber': {
      // clouded resin: brighter pools and tiny trapped bubbles
      for (let i = 0; i < 8; i++) {
        const cx = R() * S;
        const cy = R() * S;
        const r = 20 + R() * 60;
        const gg = x.createRadialGradient(cx, cy, 0, cx, cy, r);
        gg.addColorStop(0, R() < 0.6 ? 'rgba(255,230,140,.35)' : 'rgba(120,50,0,.3)');
        gg.addColorStop(1, 'rgba(0,0,0,0)');
        x.fillStyle = gg;
        x.fillRect(cx - r, cy - r, r * 2, r * 2);
      }
      for (let i = 0; i < 30; i++) {
        const cx = R() * S;
        const cy = R() * S;
        const r = 1 + R() * 3;
        x.strokeStyle = 'rgba(255,245,210,.5)';
        x.lineWidth = 1;
        x.beginPath();
        x.arc(cx, cy, r, 0, Math.PI * 2);
        x.stroke();
      }
      break;
    }
    case 'glass': {
      // volcanic glass: a diagonal sheen and faint shell-like ripples
      const sh = x.createLinearGradient(0, 0, S, S);
      sh.addColorStop(0.25, 'rgba(255,255,255,0)');
      sh.addColorStop(0.4, 'rgba(200,190,230,.12)');
      sh.addColorStop(0.55, 'rgba(255,255,255,0)');
      x.fillStyle = sh;
      x.fillRect(0, 0, S, S);
      for (let i = 0; i < 5; i++) {
        const cx = R() * S;
        const cy = R() * S;
        for (let r = 10; r < 70; r += 9) {
          x.strokeStyle = `rgba(160,150,190,${0.06 - r * 0.0006})`;
          x.lineWidth = 1.5;
          x.beginPath();
          x.arc(cx, cy, r, R() * 3, R() * 3 + 2);
          x.stroke();
        }
      }
      break;
    }
    case 'crackle': {
      // ice: rime in the corners and white cracks
      for (const [cx, cy] of [
        [0, 0],
        [S, 0],
        [0, S],
        [S, S],
      ]) {
        const gg = x.createRadialGradient(cx, cy, 0, cx, cy, S * 0.45);
        gg.addColorStop(0, 'rgba(255,255,255,.55)');
        gg.addColorStop(1, 'rgba(255,255,255,0)');
        x.fillStyle = gg;
        x.fillRect(0, 0, S, S);
      }
      for (let i = 0; i < 9; i++) {
        let px = R() * S;
        let py = R() * S;
        let a = R() * Math.PI * 2;
        x.strokeStyle = `rgba(255,255,255,${0.35 + R() * 0.3})`;
        x.lineWidth = 0.8 + R();
        x.beginPath();
        x.moveTo(px, py);
        for (let k = 0; k < 6; k++) {
          a += (R() - 0.5) * 1.2;
          x.lineTo((px += Math.cos(a) * 18), (py += Math.sin(a) * 18));
        }
        x.stroke();
      }
      noise(x, S, S, 0.05, 2000, 2);
      break;
    }
    case 'nacre': {
      // mother-of-pearl: soft pink, green and blue sheen
      const tints = ['rgba(255,180,210,.22)', 'rgba(170,240,210,.2)', 'rgba(170,200,255,.24)'];
      for (let i = 0; i < 12; i++) {
        const cx = R() * S;
        const cy = R() * S;
        const r = 30 + R() * 80;
        const gg = x.createRadialGradient(cx, cy, 0, cx, cy, r);
        gg.addColorStop(0, tints[i % 3]);
        gg.addColorStop(1, 'rgba(255,255,255,0)');
        x.fillStyle = gg;
        x.fillRect(cx - r, cy - r, r * 2, r * 2);
      }
      for (let i = 0; i < 18; i++) {
        x.strokeStyle = 'rgba(255,255,255,.18)';
        x.lineWidth = 2;
        x.beginPath();
        x.arc(S / 2, S * 1.4, S * 0.6 + i * 14, Math.PI * 1.2, Math.PI * 1.8);
        x.stroke();
      }
      break;
    }
    case 'stars': {
      // a clear night: dust of small stars, a few big ones with rays
      for (let i = 0; i < 70; i++) {
        x.fillStyle = `rgba(215,235,255,${0.25 + R() * 0.6})`;
        x.beginPath();
        x.arc(R() * S, R() * S, 0.5 + R() * 0.9, 0, Math.PI * 2);
        x.fill();
      }
      for (let i = 0; i < 4; i++) star(x, R() * S, R() * S, 4 + R() * 4);
      break;
    }
    case 'hammered': {
      for (let i = 0; i < 160; i++) {
        const cx = R() * S;
        const cy = R() * S;
        const r = 5 + R() * 9;
        const gg = x.createRadialGradient(cx - r * 0.3, cy - r * 0.3, 0, cx, cy, r);
        gg.addColorStop(0, 'rgba(255,250,220,.22)');
        gg.addColorStop(0.7, 'rgba(120,80,10,.08)');
        gg.addColorStop(1, 'rgba(0,0,0,0)');
        x.fillStyle = gg;
        x.fillRect(cx - r, cy - r, r * 2, r * 2);
      }
      break;
    }
  }
}

export interface FaceMaps {
  map: THREE.Texture;
  normalMap: THREE.Texture;
  /** Roughness (green) and metalness (blue): the gilded border is real metal on any body. */
  orm: THREE.Texture;
}
const faceCache = new Map<string, FaceMaps>();
/** Drops the cached die faces (their textures were freed with a scene). */
export const clearFaceCache = () => faceCache.clear();

/** Die face with a carved glyph in the given skin; gilded faces get an inlaid metal border. */
export function dieFaceMaps(kind: FaceKind, gold: boolean, skinId: DiceSkinId = 'bone'): FaceMaps {
  const key = `${skinId}:${kind}${gold}`;
  const hit = faceCache.get(key);
  if (hit) return hit;
  const skin = DICE_SKINS[skinId] ?? DICE_SKINS.bone;
  const S = 256;
  const [c, x] = canvas(S);
  dieSurface(x, S, skin);
  const [, hx] = paintCanvas(S);
  hx.fillStyle = '#b0b0b0';
  hx.fillRect(0, 0, S, S);
  const [oc, ox] = canvas(S);
  const orm = (rough: number, metal: number) => `rgb(0,${Math.round(rough * 255)},${Math.round(metal * 255)})`;
  ox.fillStyle = orm(skin.roughness, skin.metalness);
  ox.fillRect(0, 0, S, S);
  // handling: grime gathers toward the edges, the corners are rubbed bright
  for (const [x0, y0, x1, y1] of [
    [0, 0, 34, 0],
    [S, 0, S - 34, 0],
    [0, 0, 0, 34],
    [0, S, 0, S - 34],
  ]) {
    const g = x.createLinearGradient(x0, y0, x1, y1);
    g.addColorStop(0, 'rgba(255,250,235,.1)');
    g.addColorStop(0.3, 'rgba(40,22,8,.2)');
    g.addColorStop(1, 'rgba(40,22,8,0)');
    x.fillStyle = g;
    x.fillRect(0, 0, S, S);
  }
  if (gold) {
    const b = 19;
    const at = 13;
    const mid = at + b / 2;
    const len = S - 2 * mid;
    const gg = x.createLinearGradient(0, 0, S, S);
    gg.addColorStop(0, skin.gild[0]);
    gg.addColorStop(0.35, skin.gild[1]);
    gg.addColorStop(0.7, skin.gild[2]);
    gg.addColorStop(1, skin.gild[3]);
    // dark seat first, so the band reads as a separate inlay even on a golden body
    x.strokeStyle = skin.gildEdge;
    x.lineWidth = b + 9;
    x.strokeRect(mid, mid, len, len);
    x.strokeStyle = gg;
    x.lineWidth = b;
    x.strokeRect(mid, mid, len, len);
    ox.strokeStyle = orm(0.32, 0.72);
    ox.lineWidth = b;
    ox.strokeRect(mid, mid, len, len);
    hx.strokeStyle = '#4a4a4a';
    hx.lineWidth = b + 9;
    hx.strokeRect(mid, mid, len, len);
    for (const [lw, col] of [
      [b, '#9a9a9a'],
      [b * 0.7, '#cccccc'],
      [b * 0.36, '#f0f0f0'],
    ] as const) {
      hx.strokeStyle = col;
      hx.lineWidth = lw;
      hx.strokeRect(mid, mid, len, len);
    }
    // twisted wire: slanted nicks all round
    x.save();
    x.strokeStyle = skin.gildLine;
    x.globalAlpha = 0.4;
    x.lineWidth = 1.6;
    hx.strokeStyle = 'rgba(70,70,70,.55)';
    hx.lineWidth = 3;
    const nick = (px: number, py: number) => {
      for (const k of [x, hx]) {
        k.beginPath();
        k.moveTo(px - 5, py + 8);
        k.lineTo(px + 5, py - 8);
        k.stroke();
      }
    };
    for (let k = 0; k <= 16; k++) {
      const p = mid + (len * k) / 16;
      nick(p, mid);
      nick(p, S - mid);
      nick(mid, p);
      nick(S - mid, p);
    }
    x.restore();
  }
  // the glyph is cut into the face: dark ink in the groove, light on its lower lip
  const k = (S * (gold ? 0.66 : 0.74)) / 512;
  const o = (S - k * 512) / 2;
  const p = new Path2D(GLYPH[kind]);
  const glyph = (ctx: CanvasRenderingContext2D, dx: number, dy: number, fill: string, blur = 0) => {
    ctx.save();
    if (blur) ctx.filter = `blur(${blur}px)`;
    ctx.translate(o + dx, o + dy);
    ctx.scale(k, k);
    ctx.fillStyle = fill;
    ctx.fill(p);
    ctx.restore();
  };
  glyph(x, 1.6, 2.4, skin.inkEdge);
  glyph(x, 0, 0, skin.ink);
  glyph(hx, 0, 0, '#6a6a6a', 2.2);
  glyph(hx, 0, 0, '#3c3c3c');
  glyph(ox, 0, 0, orm(Math.min(1, skin.roughness + 0.3), 0));
  const maps = { map: tex(c), normalMap: dataTex(normalCanvas(heightOf(hx, S, S), S, S, 2.2)), orm: dataTex(oc) };
  faceCache.set(key, maps);
  return maps;
}

/** Hack-gold token: a looped square struck in relief inside a beaded border. */
export function tokenMaps() {
  const S = 256;
  const [, h] = paintCanvas(S);
  h.fillStyle = '#5c5c5c';
  h.fillRect(0, 0, S, S);
  const rim = (lw: number, col: string) => {
    h.strokeStyle = col;
    h.lineWidth = lw;
    h.strokeRect(17, 17, S - 34, S - 34);
  };
  rim(26, '#a0a0a0');
  rim(16, '#dcdcdc');
  for (let i = 0; i < 18; i++) {
    const p = 44 + (i * (S - 88)) / 17;
    h.fillStyle = '#c8c8c8';
    for (const [bx, by] of [
      [p, 44],
      [p, S - 44],
      [44, p],
      [S - 44, p],
    ]) {
      h.beginPath();
      h.arc(bx, by, 4, 0, Math.PI * 2);
      h.fill();
    }
  }
  // Saint John's arms: one endless line, looped at the four corners
  const knot = new Path2D();
  const d = 27;
  const r = 19;
  for (const [sx, sy] of [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ]) {
    knot.moveTo(128 + sx * d + r + sx * r * 0.7, 128 + sy * d + sy * r * 0.7);
    knot.arc(128 + sx * d + sx * r * 0.7, 128 + sy * d + sy * r * 0.7, r, 0, Math.PI * 2);
  }
  knot.rect(128 - d, 128 - d, d * 2, d * 2);
  for (const [lw, col] of [
    [17, '#303030'],
    [11, '#a8a8a8'],
    [6, '#eeeeee'],
  ] as const) {
    h.strokeStyle = col;
    h.lineWidth = lw;
    h.stroke(knot);
  }
  const height = heightOf(h, S, S);
  const p = paintPixels(S, S, (u, v, out) => {
    const k = height[Math.floor(v * S) * S + Math.floor(u * S)];
    const t = 0.34 + k * 0.72 + (fbm(u, v, 5, 5, 4, 61) - 0.5) * 0.24;
    out[0] = Math.min(255, 255 * t);
    out[1] = Math.min(255, 190 * t);
    out[2] = Math.min(255, 88 * t);
    out[3] = k + (fbm(u, v, 12, 12, 2, 67) - 0.5) * 0.16;
  });
  return { map: colorTex(p.canvas), normalMap: dataTex(normalCanvas(p.height, S, S, 2.4)) };
}

/** Frees every geometry, material and texture under `root` (plus any extra textures/materials). */
export function disposeTree(root: THREE.Object3D, extra: (THREE.Texture | THREE.Material | THREE.BufferGeometry | null | undefined)[] = []) {
  const geos = new Set<THREE.BufferGeometry>();
  const mats = new Set<THREE.Material>();
  const texs = new Set<THREE.Texture>();
  const addMat = (m: THREE.Material) => {
    mats.add(m);
    for (const v of Object.values(m)) if (v && (v as THREE.Texture).isTexture) texs.add(v as THREE.Texture);
  };
  root.traverse((o) => {
    const m = o as THREE.Mesh;
    if (m.geometry) geos.add(m.geometry);
    if (m.material) (Array.isArray(m.material) ? m.material : [m.material]).forEach(addMat);
  });
  for (const e of extra) {
    if (!e) continue;
    if ((e as THREE.Texture).isTexture) texs.add(e as THREE.Texture);
    else if ((e as THREE.Material).isMaterial) addMat(e as THREE.Material);
    else geos.add(e as THREE.BufferGeometry);
  }
  geos.forEach((g) => g.dispose());
  mats.forEach((m) => m.dispose());
  texs.forEach((t) => t.dispose());
}

/** Soft round particle sprite. */
export function glowTexture(inner: string, outer: string) {
  const S = 128;
  const [c, x] = canvas(S);
  const g = x.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  g.addColorStop(0, inner);
  g.addColorStop(0.35, outer);
  g.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, S, S);
  return tex(c);
}

/** A rune drawn as a glowing sprite. */
export function runeSprite(rune: string, hue: number) {
  const S = 256;
  const [c, x] = canvas(S);
  const g = x.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  g.addColorStop(0, `hsla(${hue},90%,70%,.55)`);
  g.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, S, S);
  x.font = 'bold 150px serif';
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  x.shadowColor = `hsl(${hue} 95% 60%)`;
  x.shadowBlur = 30;
  x.fillStyle = `hsl(${hue} 95% 85%)`;
  x.fillText(rune, S / 2, S / 2 + 6);
  return tex(c);
}

// ---------- silver coin (hammered penny: a bust on one side, a long cross on the other) ----------

type Painter = (x: CanvasRenderingContext2D, S: number) => void;

/** Runes set around the rim, each turned along the circle. */
function rimText(x: CanvasRenderingContext2D, S: number, text: string, r: number, from: number, to: number) {
  const chars = [...text];
  x.save();
  x.font = `700 ${S * 0.07}px "Segoe UI Symbol", "Noto Sans Runic", serif`;
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  chars.forEach((ch, i) => {
    const a = from + ((to - from) * (i + 0.5)) / chars.length;
    x.save();
    x.translate(S / 2 + Math.cos(a) * r, S / 2 + Math.sin(a) * r);
    x.rotate(a + Math.PI / 2);
    x.fillText(ch, 0, 0);
    x.restore();
  });
  x.restore();
}

function rimBeads(x: CanvasRenderingContext2D, S: number) {
  const c = S / 2;
  for (let i = 0; i < 72; i++) {
    const a = (i / 72) * Math.PI * 2;
    x.beginPath();
    x.arc(c + Math.cos(a) * S * 0.465, c + Math.sin(a) * S * 0.465, S * 0.009, 0, Math.PI * 2);
    x.fill();
  }
  x.lineWidth = S * 0.008;
  x.beginPath();
  x.arc(c, c, S * 0.375, 0, Math.PI * 2);
  x.stroke();
}

/** A helmeted head in profile, facing left, with a draped bust. Drawn on a 512 grid. */
const bust: Painter = (x, S) => {
  const k = S / 512;
  x.save();
  x.scale(k, k);
  rimBeads(x, 512);
  rimText(x, 512, 'ᚱᚢᚾᛖᚠᚨᛚᛚ+ᛞᚢᛖᛚ+', 216, -Math.PI * 1.08, Math.PI * 0.92);
  // the bust fills the inner field and runs off its lower edge, like a struck penny
  x.save();
  x.beginPath();
  x.arc(256, 256, 190, 0, Math.PI * 2);
  x.clip();
  x.translate(256, 256);
  x.scale(1.2, 1.2);
  x.translate(-256, -250);
  const head = new Path2D(
    'M120 470C130 380 190 352 224 338L227 312C214 306 207 299 204 289L197 282 201 274 193 268 199 260 181 247 197 224C197 200 212 180 238 172C282 160 322 192 324 236C326 270 308 300 292 312L298 344C340 354 396 386 404 470Z',
  );
  x.fill(head);
  // carve details back out of the relief
  x.save();
  x.globalCompositeOperation = 'destination-out';
  x.lineWidth = 4.5;
  x.lineCap = 'round';
  x.beginPath();
  x.ellipse(217, 233, 8, 3.5, -0.15, 0, Math.PI * 2); // eye
  x.moveTo(206, 221);
  x.quadraticCurveTo(216, 216, 228, 222); // brow
  x.moveTo(288, 250);
  x.arc(292, 258, 8, Math.PI * 1.2, Math.PI * 0.6); // ear
  x.moveTo(202, 208);
  x.quadraticCurveTo(262, 196, 322, 222); // helmet band
  x.moveTo(206, 200);
  x.quadraticCurveTo(262, 186, 318, 210);
  for (let i = 0; i < 5; i++) {
    x.moveTo(208 + i * 30, 350 + i * 3);
    x.quadraticCurveTo(246 + i * 26, 384, 226 + i * 38, 440); // drapery folds
  }
  x.moveTo(214, 342);
  x.quadraticCurveTo(262, 360, 300, 346); // collar
  x.stroke();
  x.restore();
  // helmet crest: a fan of strands over the crown
  x.lineWidth = 6;
  x.lineCap = 'round';
  for (let i = 0; i < 15; i++) {
    const a = -Math.PI * 0.98 + i * 0.082;
    const cx = 262;
    const cy = 240;
    x.beginPath();
    x.moveTo(cx + Math.cos(a) * 66, cy + Math.sin(a) * 66);
    x.lineTo(cx + Math.cos(a) * (96 + (i % 2) * 8), cy + Math.sin(a) * (96 + (i % 2) * 8));
    x.stroke();
  }
  x.restore();
  x.restore();
};

/** A voided long cross reaching the rim, pellets in the quarters. */
const cross: Painter = (x, S) => {
  const k = S / 512;
  x.save();
  x.scale(k, k);
  rimBeads(x, 512);
  const q = Math.PI / 2;
  for (let i = 0; i < 4; i++) rimText(x, 512, ['ᚱᚢᚾ', 'ᛖᚠᚨ', 'ᛚᛚᛞ', 'ᚢᛖᛚ'][i], 216, -q * 2 + i * q + 0.16, -q + i * q - 0.16);
  x.lineWidth = 7;
  for (const [dx, dy] of [
    [1, 0],
    [0, 1],
  ]) {
    for (const off of [-11, 11]) {
      x.beginPath();
      x.moveTo(256 - dx * 238 + dy * off, 256 - dy * 238 + dx * off);
      x.lineTo(256 + dx * 238 + dy * off, 256 + dy * 238 + dx * off);
      x.stroke();
    }
  }
  x.beginPath();
  x.arc(256, 256, 22, 0, Math.PI * 2);
  x.fill();
  for (let i = 0; i < 4; i++) {
    const a = Math.PI / 4 + i * q;
    for (const [r, s] of [
      [112, 0],
      [92, -0.17],
      [92, 0.17],
    ]) {
      x.beginPath();
      x.arc(256 + Math.cos(a + s) * r, 256 + Math.sin(a + s) * r, 9, 0, Math.PI * 2);
      x.fill();
    }
  }
  x.restore();
};

function paintLayer(S: number, color: string, painter: Painter) {
  const [c, x] = canvas(S);
  x.fillStyle = color;
  x.strokeStyle = color;
  painter(x, S);
  return c;
}

/**
 * Colour and bump maps for one face of the coin, for the flat pictures too; the sculpted coins
 * (./coinArt) come as a picture in lamplight, since their colour alone says little of the relief.
 */
export function coinFaceTextures(side: 'bust' | 'cross', id: CoinId = 'coin-silver') {
  if (id !== 'coin-silver') return { map: tex(coinFace(id, side).picture), bump: new THREE.Texture() };
  const S = 1024;
  const painter = side === 'bust' ? bust : cross;
  // colour: worn silver with the relief catching light and dark in the recesses
  const [c, x] = canvas(S);
  const g = x.createRadialGradient(S * 0.4, S * 0.35, S * 0.05, S / 2, S / 2, S * 0.55);
  g.addColorStop(0, '#c4c2b9');
  g.addColorStop(0.65, '#8f8d84');
  g.addColorStop(1, '#5e5c54');
  x.fillStyle = g;
  x.fillRect(0, 0, S, S);
  noise(x, S, S, 0.12, 40000, 2);
  x.globalAlpha = 0.9;
  x.drawImage(paintLayer(S, '#2f2e29', painter), S * 0.007, S * 0.007);
  x.globalAlpha = 1;
  x.drawImage(paintLayer(S, '#dcdad2', painter), 0, 0);
  // toning: uneven dark wash over the whole face, like old silver
  for (let i = 0; i < 14; i++) {
    const px = Math.random() * S;
    const py = Math.random() * S;
    const r = S * (0.08 + Math.random() * 0.2);
    const tg = x.createRadialGradient(px, py, 0, px, py, r);
    tg.addColorStop(0, `rgba(${Math.random() < 0.5 ? '35,32,26' : '70,60,45'},${0.15 + Math.random() * 0.2})`);
    tg.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = tg;
    x.fillRect(0, 0, S, S);
  }
  // patina: grime pooled near the rim and scattered scratches
  const rim = x.createRadialGradient(S / 2, S / 2, S * 0.3, S / 2, S / 2, S * 0.5);
  rim.addColorStop(0, 'rgba(40,38,32,0)');
  rim.addColorStop(1, 'rgba(30,28,22,.6)');
  x.fillStyle = rim;
  x.fillRect(0, 0, S, S);
  x.strokeStyle = 'rgba(255,255,255,.12)';
  x.lineWidth = 1;
  for (let i = 0; i < 60; i++) {
    const px = Math.random() * S;
    const py = Math.random() * S;
    const a = Math.random() * Math.PI;
    const l = 10 + Math.random() * 60;
    x.beginPath();
    x.moveTo(px, py);
    x.lineTo(px + Math.cos(a) * l, py + Math.sin(a) * l);
    x.stroke();
  }
  // bump: the same design as raised relief, softened like struck metal
  const [b, y] = canvas(S);
  y.fillStyle = '#3a3a3a';
  y.fillRect(0, 0, S, S);
  y.filter = 'blur(3px)';
  y.drawImage(paintLayer(S, '#ffffff', painter), 0, 0);
  y.filter = 'none';
  noise(y, S, S, 0.25, 30000, 2);
  const bump = new THREE.CanvasTexture(b);
  bump.anisotropy = 8;
  return { map: tex(c), bump };
}

/** Rough hammered edge of the coin. */
export function coinEdgeTexture() {
  const [c, x] = canvas(512, 32);
  x.fillStyle = '#76746c';
  x.fillRect(0, 0, 512, 32);
  for (let i = 0; i < 512; i += 3) {
    x.fillStyle = `rgba(${Math.random() < 0.5 ? '30,30,25' : '255,255,250'},${Math.random() * 0.35})`;
    x.fillRect(i, 0, 2, 32);
  }
  noise(x, 512, 32, 0.2, 1500, 2);
  return tex(c);
}

// ---------- table surfaces ----------

export type TableKind = 'cloth' | 'oak' | 'wool' | 'leather' | 'stone' | 'fur' | 'ice' | 'ember' | 'aurora';

export interface Surface {
  map: THREE.Texture;
  bump?: THREE.Texture;
  bumpScale?: number;
  /** Instead of a bump map, where the surface has a painted height field. */
  normal?: THREE.Texture;
  roughness: number;
  color: string;
  /** How many times the texture repeats across the 40x40 table. */
  repeat: number;
  /** Self-lit parts (glowing runes), drawn white-tinted through this map. */
  emissive?: THREE.Texture;
  emissiveIntensity?: number;
  /** Northern lights drift over the surface. */
  aurora?: Aurora;
}

/** Draws with wrap-around so the tile joins seamlessly. */
function wrapped(S: number, cx: number, cy: number, r: number, draw: (ox: number, oy: number) => void) {
  for (const ox of [-S, 0, S])
    for (const oy of [-S, 0, S]) {
      if (cx + ox + r < 0 || cx + ox - r > S || cy + oy + r < 0 || cy + oy - r > S) continue;
      draw(ox, oy);
    }
}

function tiled(c: HTMLCanvasElement) {
  const t = tex(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** Bump maps are plain data: keep them linear. */
function tiledData(c: HTMLCanvasElement) {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.anisotropy = 8;
  return t;
}

/** Weathered oak planks running across the table. */
function oakSurface(): Surface {
  const S = 1024;
  const [c, x] = canvas(S);
  const [bc, b] = canvas(S);
  b.fillStyle = '#888';
  b.fillRect(0, 0, S, S);
  const planks = 6;
  const ph = S / planks;
  for (let p = 0; p < planks; p++) {
    const y0 = p * ph;
    const hue = 26 + Math.random() * 8;
    const light = 24 + Math.random() * 8;
    x.fillStyle = `hsl(${hue},38%,${light}%)`;
    x.fillRect(0, y0, S, ph);
    // grain: long wavy lines, periodic across the tile width
    for (let i = 0; i < 70; i++) {
      const yy = y0 + Math.random() * ph;
      const amp = 2 + Math.random() * 5;
      const f = (Math.PI * 2 * (1 + Math.floor(Math.random() * 3))) / S;
      const ph0 = Math.random() * Math.PI * 2;
      x.strokeStyle = Math.random() < 0.6 ? `rgba(30,14,4,${0.12 + Math.random() * 0.2})` : `rgba(190,130,80,${0.08 + Math.random() * 0.12})`;
      x.lineWidth = 0.8 + Math.random() * 2.2;
      x.beginPath();
      for (let xx = 0; xx <= S; xx += 16) {
        const yv = Math.min(y0 + ph - 2, Math.max(y0 + 2, yy + Math.sin(xx * f + ph0) * amp));
        if (xx === 0) x.moveTo(xx, yv);
        else x.lineTo(xx, yv);
      }
      x.stroke();
    }
    // a knot now and then
    if (Math.random() < 0.7) {
      const kx = Math.random() * S;
      const ky = y0 + ph * (0.3 + Math.random() * 0.4);
      wrapped(S, kx, ky, 40, (ox) => {
        for (let r = 4; r < 26; r += 4) {
          x.strokeStyle = `rgba(25,10,2,${0.35 - r * 0.01})`;
          x.lineWidth = 2;
          x.beginPath();
          x.ellipse(kx + ox, ky, r * 1.8, r * 0.7, 0, 0, Math.PI * 2);
          x.stroke();
        }
      });
    }
    // seam between planks, and the plank ends
    x.fillStyle = 'rgba(12,5,1,.75)';
    x.fillRect(0, y0, S, 3);
    b.fillStyle = '#222';
    b.fillRect(0, y0, S, 4);
    const end = Math.random() * S;
    x.fillRect(end, y0, 3, ph);
    b.fillRect(end, y0, 4, ph);
    // nail heads at the plank ends
    for (const dx of [-14, 14]) {
      x.fillStyle = 'rgba(20,16,12,.8)';
      x.beginPath();
      x.arc((end + dx + S) % S, y0 + ph * 0.3, 4, 0, Math.PI * 2);
      x.arc((end + dx + S) % S, y0 + ph * 0.7, 4, 0, Math.PI * 2);
      x.fill();
    }
  }
  noise(x, S, S, 0.06, 20000, 2);
  noise(b, S, S, 0.2, 30000, 2);
  return { map: tiled(c), bump: tiledData(bc), bumpScale: 2, roughness: 0.75, color: '#ffffff', repeat: 5 };
}

/** A woven wool blanket: warm red plaid with visible twill. */
function woolSurface(): Surface {
  const S = 512;
  const [c, x] = canvas(S);
  const [bc, b] = canvas(S);
  x.fillStyle = '#6e1f18';
  x.fillRect(0, 0, S, S);
  // plaid bands, the same across both directions
  const bands: [number, number, string][] = [
    [0, 40, 'rgba(25,30,22,.55)'],
    [128, 18, 'rgba(25,30,22,.45)'],
    [200, 6, 'rgba(220,170,90,.45)'],
    [256, 40, 'rgba(25,30,22,.55)'],
    [384, 18, 'rgba(25,30,22,.45)'],
    [456, 6, 'rgba(220,170,90,.45)'],
  ];
  for (const [p, w, col] of bands) {
    x.fillStyle = col;
    x.fillRect(0, p, S, w);
    x.fillRect(p, 0, w, S);
  }
  // twill: little diagonal stitches
  b.fillStyle = '#777';
  b.fillRect(0, 0, S, S);
  for (let yy = 0; yy < S; yy += 4)
    for (let xx = 0; xx < S; xx += 4) {
      const on = ((xx + yy) / 4) % 4 < 2;
      x.fillStyle = on ? 'rgba(255,220,200,.06)' : 'rgba(0,0,0,.08)';
      x.fillRect(xx, yy, 4, 4);
      b.fillStyle = on ? '#aaa' : '#555';
      b.fillRect(xx, yy, 4, 4);
    }
  // fuzz
  for (let i = 0; i < 9000; i++) {
    const px = Math.random() * S;
    const py = Math.random() * S;
    const a = Math.random() * Math.PI * 2;
    x.strokeStyle = `rgba(${Math.random() < 0.5 ? '255,200,170' : '30,10,5'},${0.05 + Math.random() * 0.06})`;
    x.lineWidth = 1;
    x.beginPath();
    x.moveTo(px, py);
    x.lineTo(px + Math.cos(a) * 5, py + Math.sin(a) * 5);
    x.stroke();
  }
  return { map: tiled(c), bump: tiledData(bc), bumpScale: 1.2, roughness: 1, color: '#ffffff', repeat: 9 };
}

/** Tanned leather: warm brown with pebbled grain and soft creases. */
function leatherSurface(): Surface {
  const S = 1024;
  const [c, x] = canvas(S);
  const [bc, b] = canvas(S);
  x.fillStyle = '#5a3520';
  x.fillRect(0, 0, S, S);
  b.fillStyle = '#808080';
  b.fillRect(0, 0, S, S);
  for (let i = 0; i < 40; i++) {
    const r = 80 + Math.random() * 200;
    const cx = Math.random() * S;
    const cy = Math.random() * S;
    const light = Math.random() < 0.5;
    wrapped(S, cx, cy, r, (ox, oy) => {
      const g = x.createRadialGradient(cx + ox, cy + oy, 0, cx + ox, cy + oy, r);
      g.addColorStop(0, light ? 'rgba(150,95,55,.18)' : 'rgba(30,15,6,.18)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      x.fillStyle = g;
      x.fillRect(cx + ox - r, cy + oy - r, r * 2, r * 2);
    });
  }
  // pebbled grain
  for (let i = 0; i < 26000; i++) {
    const px = Math.random() * S;
    const py = Math.random() * S;
    const r = 1 + Math.random() * 2.5;
    b.fillStyle = `rgba(${Math.random() < 0.5 ? '40,40,40' : '200,200,200'},.35)`;
    b.beginPath();
    b.arc(px, py, r, 0, Math.PI * 2);
    b.fill();
    x.fillStyle = `rgba(20,10,4,${Math.random() * 0.08})`;
    x.fillRect(px, py, r, r);
  }
  // creases
  for (let i = 0; i < 26; i++) {
    let px = Math.random() * S;
    let py = Math.random() * S;
    let a = Math.random() * Math.PI * 2;
    b.strokeStyle = 'rgba(30,30,30,.5)';
    x.strokeStyle = 'rgba(25,12,5,.18)';
    b.lineWidth = x.lineWidth = 1.5;
    b.beginPath();
    x.beginPath();
    b.moveTo(px, py);
    x.moveTo(px, py);
    for (let k = 0; k < 14; k++) {
      a += (Math.random() - 0.5) * 0.6;
      px += Math.cos(a) * 9;
      py += Math.sin(a) * 9;
      b.lineTo(px, py);
      x.lineTo(px, py);
    }
    b.stroke();
    x.stroke();
  }
  return { map: tiled(c), bump: tiledData(bc), bumpScale: 1.5, roughness: 0.62, color: '#ffffff', repeat: 5 };
}

/** Slate flagstones with dark mortar joints. */
function stoneSurface(): Surface {
  const S = 1024;
  const [c, x] = canvas(S);
  const [bc, b] = canvas(S);
  x.fillStyle = '#2a2722';
  x.fillRect(0, 0, S, S);
  b.fillStyle = '#202020';
  b.fillRect(0, 0, S, S);
  // a running bond of irregular slabs
  const rows = 4;
  const rh = S / rows;
  for (let r = 0; r < rows; r++) {
    const cols = 3;
    const cw = S / cols;
    const shift = r % 2 ? cw / 2 : 0;
    for (let k = -1; k < cols; k++) {
      const x0 = k * cw + shift;
      const g = 6;
      const tone = 30 + Math.random() * 12;
      const hue = 30 + Math.random() * 20;
      for (const ox of [0, S, -S]) {
        const px = x0 + ox + g;
        if (px > S || px + cw < 0) continue;
        x.fillStyle = `hsl(${hue},6%,${tone}%)`;
        x.beginPath();
        x.roundRect(px, r * rh + g, cw - 2 * g, rh - 2 * g, 10);
        x.fill();
        b.fillStyle = '#9a9a9a';
        b.beginPath();
        b.roundRect(px, r * rh + g, cw - 2 * g, rh - 2 * g, 10);
        b.fill();
      }
    }
  }
  // mottling and chips
  for (let i = 0; i < 60; i++) {
    const r = 20 + Math.random() * 70;
    const cx = Math.random() * S;
    const cy = Math.random() * S;
    wrapped(S, cx, cy, r, (ox, oy) => {
      const g = x.createRadialGradient(cx + ox, cy + oy, 0, cx + ox, cy + oy, r);
      g.addColorStop(0, Math.random() < 0.5 ? 'rgba(255,240,220,.06)' : 'rgba(0,0,0,.1)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      x.fillStyle = g;
      x.fillRect(cx + ox - r, cy + oy - r, r * 2, r * 2);
    });
  }
  noise(x, S, S, 0.1, 40000, 2);
  noise(b, S, S, 0.25, 40000, 2);
  return { map: tiled(c), bump: tiledData(bc), bumpScale: 3, roughness: 0.88, color: '#ffffff', repeat: 4 };
}

/** Bear fur: dense short strands that flow in soft swirls, darker at the roots. */
function furSurface(): Surface {
  const S = 512;
  const [c, x] = canvas(S);
  const [bc, b] = canvas(S);
  x.fillStyle = '#3a2416';
  x.fillRect(0, 0, S, S);
  b.fillStyle = '#555';
  b.fillRect(0, 0, S, S);
  // large soft patches of lighter and darker fur
  for (let i = 0; i < 24; i++) {
    const r = 40 + Math.random() * 110;
    const cx = Math.random() * S;
    const cy = Math.random() * S;
    const light = Math.random() < 0.5;
    wrapped(S, cx, cy, r, (ox, oy) => {
      const g = x.createRadialGradient(cx + ox, cy + oy, 0, cx + ox, cy + oy, r);
      g.addColorStop(0, light ? 'rgba(140,95,55,.25)' : 'rgba(15,8,3,.3)');
      g.addColorStop(1, 'rgba(0,0,0,0)');
      x.fillStyle = g;
      x.fillRect(cx + ox - r, cy + oy - r, r * 2, r * 2);
    });
  }
  // strands: the direction follows a smooth periodic field so the tile joins
  const dir = (px: number, py: number) =>
    Math.PI * 0.5 + Math.sin((px / S) * Math.PI * 4) * 0.9 + Math.cos((py / S) * Math.PI * 2) * 0.7;
  for (let i = 0; i < 18000; i++) {
    const px = Math.random() * S;
    const py = Math.random() * S;
    const a = dir(px, py) + (Math.random() - 0.5) * 0.5;
    const len = 6 + Math.random() * 10;
    const tip = Math.random();
    const col = tip < 0.55 ? `rgba(20,10,4,${0.25 + Math.random() * 0.3})` : tip < 0.9 ? `rgba(120,80,45,${0.2 + Math.random() * 0.3})` : `rgba(200,160,110,${0.2 + Math.random() * 0.25})`;
    const ex = Math.cos(a) * len;
    const ey = Math.sin(a) * len;
    wrapped(S, px, py, len, (ox, oy) => {
      x.strokeStyle = col;
      x.lineWidth = 1 + Math.random() * 0.6;
      x.beginPath();
      x.moveTo(px + ox, py + oy);
      x.lineTo(px + ox + ex, py + oy + ey);
      x.stroke();
      b.strokeStyle = tip < 0.55 ? 'rgba(30,30,30,.35)' : 'rgba(220,220,220,.35)';
      b.lineWidth = 1.2;
      b.beginPath();
      b.moveTo(px + ox, py + oy);
      b.lineTo(px + ox + ex, py + oy + ey);
      b.stroke();
    });
  }
  return { map: tiled(c), bump: tiledData(bc), bumpScale: 2.2, roughness: 1, color: '#ffffff', repeat: 6 };
}

/** Frozen lake ice: deep blue with white crack webs, trapped bubbles and rime. */
function iceSurface(): Surface {
  const S = 1024;
  const [c, x] = canvas(S);
  const [bc, b] = canvas(S);
  x.fillStyle = '#28465a';
  x.fillRect(0, 0, S, S);
  b.fillStyle = '#9a9a9a';
  b.fillRect(0, 0, S, S);
  // depth: darker and lighter clouds under the surface
  for (let i = 0; i < 50; i++) {
    const r = 60 + Math.random() * 180;
    const cx = Math.random() * S;
    const cy = Math.random() * S;
    const tone = Math.random() < 0.5 ? 'rgba(170,215,235,.12)' : 'rgba(8,22,34,.18)';
    wrapped(S, cx, cy, r, (ox, oy) => {
      const g = x.createRadialGradient(cx + ox, cy + oy, 0, cx + ox, cy + oy, r);
      g.addColorStop(0, tone);
      g.addColorStop(1, 'rgba(0,0,0,0)');
      x.fillStyle = g;
      x.fillRect(cx + ox - r, cy + oy - r, r * 2, r * 2);
    });
  }
  // crack webs: long white lines with short branches
  const crack = (px: number, py: number, a: number, n: number, w: number) => {
    for (let k = 0; k < n; k++) {
      a += (Math.random() - 0.5) * 0.7;
      const nx = px + Math.cos(a) * 22;
      const ny = py + Math.sin(a) * 22;
      wrapped(S, px, py, 30, (ox, oy) => {
        x.strokeStyle = `rgba(225,245,255,${0.35 + Math.random() * 0.3})`;
        x.lineWidth = w;
        x.beginPath();
        x.moveTo(px + ox, py + oy);
        x.lineTo(nx + ox, ny + oy);
        x.stroke();
        b.strokeStyle = '#333';
        b.lineWidth = w + 1;
        b.beginPath();
        b.moveTo(px + ox, py + oy);
        b.lineTo(nx + ox, ny + oy);
        b.stroke();
      });
      if (w > 1 && Math.random() < 0.18) crack(nx, ny, a + (Math.random() < 0.5 ? 1 : -1) * (0.6 + Math.random()), 3 + Math.floor(Math.random() * 6), w * 0.6);
      px = nx;
      py = ny;
    }
  };
  for (let i = 0; i < 9; i++) crack(Math.random() * S, Math.random() * S, Math.random() * Math.PI * 2, 14 + Math.floor(Math.random() * 16), 2.2);
  // trapped bubbles
  for (let i = 0; i < 260; i++) {
    const px = Math.random() * S;
    const py = Math.random() * S;
    const r = 1.5 + Math.random() * 4;
    x.fillStyle = 'rgba(235,250,255,.25)';
    x.beginPath();
    x.arc(px, py, r, 0, Math.PI * 2);
    x.fill();
    x.fillStyle = 'rgba(255,255,255,.6)';
    x.fillRect(px - r * 0.4, py - r * 0.4, 1.5, 1.5);
  }
  noise(x, S, S, 0.05, 20000, 2);
  noise(b, S, S, 0.12, 20000, 2);
  return { map: tiled(c), bump: tiledData(bc), bumpScale: 1, roughness: 0.28, color: '#ffffff', repeat: 4 };
}

/** Rune staves as strokes in a 0..1 box (no font needed). */
const RUNE_STROKES: [number, number, number, number][][] = [
  // fehu
  [[0.3, 0, 0.3, 1], [0.3, 0.15, 0.75, 0], [0.3, 0.4, 0.75, 0.25]],
  // uruz
  [[0.25, 0, 0.25, 1], [0.25, 0, 0.75, 0.3], [0.75, 0.3, 0.75, 1]],
  // thurisaz
  [[0.3, 0, 0.3, 1], [0.3, 0.3, 0.7, 0.5], [0.7, 0.5, 0.3, 0.7]],
  // ansuz
  [[0.3, 0, 0.3, 1], [0.3, 0, 0.7, 0.25], [0.3, 0.3, 0.7, 0.55]],
  // kenaz
  [[0.7, 0, 0.3, 0.5], [0.3, 0.5, 0.7, 1]],
  // tiwaz
  [[0.5, 0, 0.5, 1], [0.5, 0, 0.2, 0.3], [0.5, 0, 0.8, 0.3]],
  // algiz
  [[0.5, 0, 0.5, 1], [0.5, 0.45, 0.2, 0.1], [0.5, 0.45, 0.8, 0.1]],
  // othala
  [[0.5, 0, 0.8, 0.3], [0.8, 0.3, 0.5, 0.6], [0.5, 0.6, 0.2, 0.3], [0.2, 0.3, 0.5, 0], [0.5, 0.6, 0.15, 1], [0.5, 0.6, 0.85, 1]],
];

/** Black lake ice under a night sky: stars, runes drawn as constellations, northern lights. */
function auroraSurface(): Surface {
  const S = 1024;
  const R = rng(19);
  const base = paintPixels(256, 256, (u, v, out) => {
    const cloud = fbm(u, v, 3, 3, 4, 81);
    const deep = fbm(u, v, 2, 2, 3, 85);
    out[0] = 9 + cloud * 13 + deep * 8;
    out[1] = 15 + cloud * 20;
    out[2] = 33 + cloud * 34 + deep * 12;
  });
  const [c, x] = canvas(S);
  x.drawImage(base.canvas, 0, 0, S, S);
  for (let i = 0; i < 900; i++) {
    x.fillStyle = `rgba(${R() < 0.2 ? '255,225,190' : '205,228,255'},${0.15 + R() * R() * 0.8})`;
    x.beginPath();
    x.arc(R() * S, R() * S, 0.5 + R() * R() * 1.7, 0, Math.PI * 2);
    x.fill();
  }
  // each rune sits in its own field of a 4 x 4 sky, well inside it: nothing crosses the tile edge
  for (let k = 0; k < 16; k++) {
    if (k % 2 === Math.floor(k / 4) % 2) continue;
    const rune = RUNE_STROKES[(k >> 1) % RUNE_STROKES.length];
    const size = 105 + R() * 25;
    const ox = ((k % 4) + 0.5) * (S / 4);
    const oy = (Math.floor(k / 4) + 0.5) * (S / 4);
    const turn = (R() - 0.5) * 0.9;
    const at = (px: number, py: number) => {
      const [a, b] = [(px - 0.5) * size, (py - 0.5) * size];
      return [ox + a * Math.cos(turn) - b * Math.sin(turn), oy + a * Math.sin(turn) + b * Math.cos(turn)] as const;
    };
    x.strokeStyle = 'rgba(170,215,240,.38)';
    x.lineWidth = 1.5;
    for (const [x0, y0, x1, y1] of rune) {
      x.beginPath();
      x.moveTo(...at(x0, y0));
      x.lineTo(...at(x1, y1));
      x.stroke();
    }
    for (const [x0, y0, x1, y1] of rune) for (const p of [at(x0, y0), at(x1, y1)]) star(x, ...p, 9);
  }
  const ice = paintPixels(512, 512, (u, v, out) => {
    out[3] = fbm(u, v, 5, 5, 4, 88) + (noise2(u, v, 120, 120, 3) - 0.5) * 0.03;
  });
  return {
    map: tiled(c),
    normal: dataTex(normalCanvas(ice.height, 512, 512, 1.1), true),
    roughness: 0.24,
    color: '#ffffff',
    repeat: 4,
    aurora: { glow: 0.3, freq: 0.1, fall: 6, self: 0.6 },
  };
}

/** Charred planks with runes burnt in and still glowing like embers. */
function emberSurface(): Surface {
  const S = 1024;
  const [c, x] = canvas(S);
  const [bc, b] = canvas(S);
  const [ec, e] = canvas(S);
  e.fillStyle = '#000';
  e.fillRect(0, 0, S, S);
  b.fillStyle = '#888';
  b.fillRect(0, 0, S, S);
  const planks = 5;
  const ph = S / planks;
  for (let p = 0; p < planks; p++) {
    const y0 = p * ph;
    x.fillStyle = `hsl(${18 + Math.random() * 8},${22 + Math.random() * 10}%,${9 + Math.random() * 5}%)`;
    x.fillRect(0, y0, S, ph);
    // charred grain and alligator cracks
    for (let i = 0; i < 50; i++) {
      const yy = y0 + Math.random() * ph;
      const f = (Math.PI * 2 * (1 + Math.floor(Math.random() * 3))) / S;
      const ph0 = Math.random() * Math.PI * 2;
      x.strokeStyle = Math.random() < 0.7 ? `rgba(0,0,0,${0.2 + Math.random() * 0.3})` : `rgba(120,70,40,${0.08 + Math.random() * 0.1})`;
      x.lineWidth = 1 + Math.random() * 2;
      x.beginPath();
      for (let xx = 0; xx <= S; xx += 16) {
        const yv = Math.min(y0 + ph - 2, Math.max(y0 + 2, yy + Math.sin(xx * f + ph0) * 3));
        if (xx === 0) x.moveTo(xx, yv);
        else x.lineTo(xx, yv);
      }
      x.stroke();
    }
    for (let i = 0; i < 40; i++) {
      const cx = Math.random() * S;
      const cy = y0 + 6 + Math.random() * (ph - 12);
      const w = 10 + Math.random() * 30;
      x.fillStyle = 'rgba(0,0,0,.45)';
      x.fillRect(cx, cy, w, 1.5);
      // a few cracks still smoulder
      if (Math.random() < 0.25) {
        e.fillStyle = `rgba(255,${90 + Math.random() * 60},20,${0.3 + Math.random() * 0.3})`;
        e.fillRect(cx, cy, w, 1.5);
      }
    }
    x.fillStyle = 'rgba(0,0,0,.85)';
    x.fillRect(0, y0, S, 3);
    b.fillStyle = '#222';
    b.fillRect(0, y0, S, 4);
    // burnt-in runes along the plank, glowing from inside
    const n = 3;
    for (let k = 0; k < n; k++) {
      const strokes = RUNE_STROKES[Math.floor(Math.random() * RUNE_STROKES.length)];
      const h = ph * 0.55;
      const w = h * 0.7;
      const rx = (k + 0.2 + Math.random() * 0.6) * (S / n) - w / 2;
      const ry = y0 + (ph - h) / 2;
      const draw = (ctx: CanvasRenderingContext2D, lw: number, style: string) => {
        ctx.strokeStyle = style;
        ctx.lineWidth = lw;
        ctx.lineCap = 'round';
        ctx.beginPath();
        for (const [ax, ay, bx, by] of strokes) {
          ctx.moveTo(rx + ax * w, ry + ay * h);
          ctx.lineTo(rx + bx * w, ry + by * h);
        }
        ctx.stroke();
      };
      draw(x, 14, 'rgba(0,0,0,.7)');
      draw(x, 7, '#c8501a');
      draw(x, 3, '#ffd27a');
      draw(b, 12, '#222');
      draw(e, 16, 'rgba(255,90,20,.35)');
      draw(e, 7, 'rgba(255,140,40,.9)');
      draw(e, 3, '#ffe0a0');
    }
  }
  noise(x, S, S, 0.06, 20000, 2);
  noise(b, S, S, 0.2, 30000, 2);
  const emissive = tiled(ec);
  return { map: tiled(c), bump: tiledData(bc), bumpScale: 2, roughness: 0.85, color: '#ffffff', repeat: 3, emissive, emissiveIntensity: 1.3 };
}

/** Undyed linen: a fine plain weave with slubs, seen as cloth rather than as single threads. */
function linenSurface(): Surface {
  const S = 1024;
  const N = 160;
  const p = paintPixels(S, S, (u, v, out) => {
    const x = u * N;
    const y = v * N;
    const i = Math.floor(x);
    const j = Math.floor(y);
    const up = (i + j) % 2 === 0; // warp thread on top
    const across = (up ? x - i : y - j) * 2 - 1;
    const along = (up ? y - j : x - i) * 2 - 1;
    const round = Math.sqrt(Math.max(0, 1 - across * across * 0.92)) * (1 - along * along * 0.45);
    // every thread has its own shade, thick and thin along its length
    const slub = up ? noise2(u, v, N, 9, 3) : noise2(u, v, 9, N, 4);
    const thick = Math.max(0, slub - 0.74) * 1.7;
    const wash = fbm(u, v, 3, 3, 4, 12) - 0.5;
    const t = 0.72 + round * 0.17 + (slub - 0.5) * 0.13 + thick * 0.13 + wash * 0.4;
    out[0] = 140 * t;
    out[1] = 125 * t;
    out[2] = 105 * t;
    out[3] = round * 0.8 + thick * 0.4;
  });
  return { map: colorTex(p.canvas, true), normal: dataTex(normalCanvas(p.height, S, S, 0.32), true), roughness: 0.95, color: '#ffffff', repeat: 8 };
}

const surfaces = new Map<TableKind, Surface>();
export function tableSurface(kind: TableKind): Surface {
  let s = surfaces.get(kind);
  if (!s) {
    s =
      kind === 'oak'
        ? oakSurface()
        : kind === 'wool'
          ? woolSurface()
          : kind === 'leather'
            ? leatherSurface()
            : kind === 'stone'
              ? stoneSurface()
              : kind === 'fur'
                ? furSurface()
                : kind === 'ice'
                  ? iceSurface()
                  : kind === 'ember'
                    ? emberSurface()
                    : kind === 'aurora'
                      ? auroraSurface()
                      : linenSurface();
    s.map.repeat.set(s.repeat, s.repeat);
    s.bump?.repeat.set(s.repeat, s.repeat);
    s.emissive?.repeat.set(s.repeat, s.repeat);
    s.normal?.repeat.set(s.repeat, s.repeat);
    surfaces.set(kind, s);
  }
  return s;
}

/** Applies a table surface to a standard material (main scene and coin toss). */
export function applySurface(m: THREE.MeshStandardMaterial, s: Surface) {
  m.map = s.map;
  m.bumpMap = s.bump ?? null;
  m.bumpScale = s.bumpScale ?? 1;
  m.normalMap = s.normal ?? null;
  // cloth and planks barely mirror the hall; smooth ice does
  m.envMapIntensity = s.roughness < 0.4 ? 0.9 : 0.35;
  m.roughness = s.roughness;
  m.color.set(s.color);
  m.emissiveMap = s.emissive ?? null;
  m.emissive.set(s.emissive ? '#ffffff' : '#000000');
  m.emissiveIntensity = s.emissiveIntensity ?? 1;
  setAurora(m, s.aurora);
  m.needsUpdate = true;
}
