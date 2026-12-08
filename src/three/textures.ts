import * as THREE from 'three';
import type { FaceKind } from '../engine/data';
import { ICON } from '../ui/gameIcons';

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

const faceCache = new Map<string, THREE.Texture>();
/** Bone die face with an engraved glyph; gilded faces get a gold border. */
export function dieFaceTexture(kind: FaceKind, gold: boolean) {
  const key = `${kind}${gold}`;
  const hit = faceCache.get(key);
  if (hit) return hit;
  const S = 256;
  const [c, x] = canvas(S);
  const g = x.createRadialGradient(S * 0.35, S * 0.3, 10, S / 2, S / 2, S * 0.75);
  g.addColorStop(0, '#f6ecd4');
  g.addColorStop(0.6, '#e2d0a8');
  g.addColorStop(1, '#bfa77a');
  x.fillStyle = g;
  x.fillRect(0, 0, S, S);
  noise(x, S, S, 0.08, 5000, 2);
  // bone pores
  for (let i = 0; i < 90; i++) {
    x.fillStyle = `rgba(110,80,40,${0.08 + Math.random() * 0.1})`;
    x.beginPath();
    x.arc(Math.random() * S, Math.random() * S, 1 + Math.random() * 1.6, 0, Math.PI * 2);
    x.fill();
  }
  if (gold) {
    const b = 20;
    const gg = x.createLinearGradient(0, 0, S, S);
    gg.addColorStop(0, '#fff0a8');
    gg.addColorStop(0.35, '#d9a032');
    gg.addColorStop(0.7, '#f4cf63');
    gg.addColorStop(1, '#8a5d12');
    x.strokeStyle = gg;
    x.lineWidth = b;
    x.strokeRect(b / 2 + 4, b / 2 + 4, S - b - 8, S - b - 8);
    x.strokeStyle = '#5a3a08';
    x.lineWidth = 2;
    x.strokeRect(b + 6, b + 6, S - 2 * b - 12, S - 2 * b - 12);
    x.strokeRect(5, 5, S - 10, S - 10);
    // brick-like notches on the border, as on gilded tokens
    x.fillStyle = '#7a520e88';
    for (let k = 0; k < 12; k++) {
      const p = 14 + k * ((S - 28) / 12);
      x.fillRect(p, 8, 2, b - 2);
      x.fillRect(p, S - b - 6, 2, b - 2);
      x.fillRect(8, p, b - 2, 2);
      x.fillRect(S - b - 6, p, b - 2, 2);
    }
  }
  // engraved glyph: dark ink with a light lower edge
  x.save();
  const k = (S * 0.74) / 512;
  x.translate(S * 0.13, S * 0.13);
  x.scale(k, k);
  const p = new Path2D(GLYPH[kind]);
  x.save();
  x.translate(4, 6);
  x.fillStyle = 'rgba(255,250,235,.6)';
  x.fill(p);
  x.restore();
  x.fillStyle = '#2b1a0c';
  x.fill(p);
  x.restore();
  const t = tex(c);
  faceCache.set(key, t);
  return t;
}

/** Gold square token face with a looped-square ornament and a stitched border. */
export function tokenTexture() {
  const S = 256;
  const [c, x] = canvas(S);
  const g = x.createLinearGradient(0, 0, S, S);
  g.addColorStop(0, '#ffe58a');
  g.addColorStop(0.45, '#d6a030');
  g.addColorStop(1, '#a06c14');
  x.fillStyle = g;
  x.fillRect(0, 0, S, S);
  noise(x, S, S, 0.1, 3000, 2);
  x.strokeStyle = '#7a4f0a';
  x.lineWidth = 6;
  x.strokeRect(14, 14, S - 28, S - 28);
  x.setLineDash([10, 8]);
  x.lineWidth = 4;
  x.strokeStyle = '#8a5d12';
  x.strokeRect(30, 30, S - 60, S - 60);
  x.setLineDash([]);
  // looped square knot
  x.save();
  x.translate(S / 2, S / 2);
  x.lineWidth = 12;
  x.strokeStyle = '#6b4408';
  x.lineCap = 'round';
  const r = 26;
  const d = 30;
  for (const [sx, sy] of [
    [-1, -1],
    [1, -1],
    [1, 1],
    [-1, 1],
  ]) {
    x.beginPath();
    x.arc(sx * d, sy * d, r, 0, Math.PI * 2);
    x.stroke();
  }
  x.strokeRect(-d, -d, d * 2, d * 2);
  x.strokeStyle = '#ffe9a0';
  x.lineWidth = 3;
  x.globalAlpha = 0.5;
  x.strokeRect(-d + 2, -d + 2, d * 2, d * 2);
  x.restore();
  return tex(c);
}

/** Felt cloth for the table. */
export function clothTexture() {
  const S = 1024;
  const [c, x] = canvas(S);
  x.fillStyle = '#5a6a63';
  x.fillRect(0, 0, S, S);
  for (let i = 0; i < 26000; i++) {
    const l = 30 + Math.random() * 40;
    x.strokeStyle = `hsla(${150 + Math.random() * 30},${8 + Math.random() * 10}%,${l}%,${0.05 + Math.random() * 0.08})`;
    x.lineWidth = 1;
    const px = Math.random() * S;
    const py = Math.random() * S;
    const a = Math.random() * Math.PI;
    x.beginPath();
    x.moveTo(px, py);
    x.lineTo(px + Math.cos(a) * 6, py + Math.sin(a) * 6);
    x.stroke();
  }
  // faint, mostly light blotches; drawn wrapped so the tiles join without seams
  // (dark blotches read as stray shadows on the table)
  for (let i = 0; i < 30; i++) {
    const r = 60 + Math.random() * 140;
    const cx = Math.random() * S;
    const cy = Math.random() * S;
    const tone = Math.random() < 0.3 ? '20,30,25' : '200,210,190';
    const alpha = tone === '20,30,25' ? 0.035 : 0.05;
    for (const ox of [-S, 0, S])
      for (const oy of [-S, 0, S]) {
        const gx = cx + ox;
        const gy = cy + oy;
        if (gx + r < 0 || gx - r > S || gy + r < 0 || gy - r > S) continue;
        const gr = x.createRadialGradient(gx, gy, 0, gx, gy, r);
        gr.addColorStop(0, `rgba(${tone},${alpha})`);
        gr.addColorStop(1, 'rgba(0,0,0,0)');
        x.fillStyle = gr;
        x.fillRect(gx - r, gy - r, r * 2, r * 2);
      }
  }
  const t = tex(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  t.repeat.set(3, 3);
  return t;
}

/** Wood with grain along v, and a carved knot band (used on the bowl's outer wall). */
export function woodTexture(carved: boolean) {
  const W = 1024;
  const H = 512;
  const [c, x] = canvas(W, H);
  x.fillStyle = '#6b4126';
  x.fillRect(0, 0, W, H);
  for (let i = 0; i < 260; i++) {
    const px = Math.random() * W;
    x.strokeStyle = `rgba(${Math.random() < 0.5 ? '40,20,8' : '150,95,55'},${0.1 + Math.random() * 0.2})`;
    x.lineWidth = 1 + Math.random() * 3;
    x.beginPath();
    x.moveTo(px, 0);
    for (let y = 0; y <= H; y += 32) x.lineTo(px + Math.sin(y * 0.02 + i) * 6, y);
    x.stroke();
  }
  noise(x, W, H, 0.08, 8000, 2);
  if (carved) {
    const y0 = H * 0.42;
    const h = H * 0.2;
    x.fillStyle = 'rgba(30,12,4,.35)';
    x.fillRect(0, y0 - 6, W, 4);
    x.fillRect(0, y0 + h + 2, W, 4);
    x.lineWidth = 6;
    for (let k = 0; k < 24; k++) {
      const cx = (k + 0.5) * (W / 24);
      x.strokeStyle = 'rgba(25,10,3,.55)';
      x.beginPath();
      x.moveTo(cx - 20, y0 + h / 2);
      x.lineTo(cx, y0 + 4);
      x.lineTo(cx + 20, y0 + h / 2);
      x.lineTo(cx, y0 + h - 4);
      x.closePath();
      x.stroke();
      x.strokeStyle = 'rgba(210,150,95,.35)';
      x.lineWidth = 2;
      x.beginPath();
      x.moveTo(cx - 18, y0 + h / 2 + 2);
      x.lineTo(cx, y0 + h - 2);
      x.lineTo(cx + 18, y0 + h / 2 + 2);
      x.stroke();
      x.lineWidth = 6;
    }
  }
  const t = tex(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** Inner floor of the bowl: end-grain rings. */
export function ringsTexture() {
  const S = 512;
  const [c, x] = canvas(S);
  const g = x.createRadialGradient(S / 2, S / 2, 0, S / 2, S / 2, S / 2);
  g.addColorStop(0, '#8a5532');
  g.addColorStop(1, '#5a3218');
  x.fillStyle = g;
  x.fillRect(0, 0, S, S);
  for (let r = 6; r < S / 2; r += 5 + Math.random() * 7) {
    x.strokeStyle = `rgba(40,18,6,${0.12 + Math.random() * 0.15})`;
    x.lineWidth = 1 + Math.random() * 2;
    x.beginPath();
    x.ellipse(S / 2 + Math.random() * 3, S / 2 + Math.random() * 3, r, r * 0.97, Math.random(), 0, Math.PI * 2);
    x.stroke();
  }
  noise(x, S, S, 0.08, 4000, 2);
  return tex(c);
}

/** Carved clay tablet face: one big, bright rune in a recessed arch (readable on phones; the name lives in the HUD card). */
export function tabletTexture(rune: string, hue: number) {
  const W = 360;
  const H = 560;
  const [c, x] = canvas(W, H);
  const g = x.createLinearGradient(0, 0, W, H);
  g.addColorStop(0, '#b0533a');
  g.addColorStop(0.5, '#8e3b27');
  g.addColorStop(1, '#6a2a1a');
  x.fillStyle = g;
  x.fillRect(0, 0, W, H);
  noise(x, W, H, 0.12, 9000, 2);
  // recessed arch, almost the whole face
  x.save();
  x.beginPath();
  x.moveTo(30, 520);
  x.lineTo(30, 175);
  x.arc(W / 2, 175, W / 2 - 30, Math.PI, 0);
  x.lineTo(W - 30, 520);
  x.closePath();
  x.fillStyle = 'rgba(28,8,4,.62)';
  x.fill();
  x.lineWidth = 7;
  x.strokeStyle = 'rgba(30,8,4,.7)';
  x.stroke();
  x.lineWidth = 2.5;
  x.strokeStyle = 'rgba(255,190,150,.35)';
  x.stroke();
  x.restore();
  // rune: light glyph with a dark outline and a soft coloured glow
  x.font = 'bold 300px "Segoe UI Symbol", "Noto Sans Runic", serif';
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  x.lineJoin = 'round';
  const cy = 330;
  x.save();
  x.shadowColor = `hsl(${hue} 90% 55%)`;
  x.shadowBlur = 28;
  x.fillStyle = `hsl(${hue} 85% 70%)`;
  x.fillText(rune, W / 2, cy);
  x.restore();
  x.lineWidth = 14;
  x.strokeStyle = 'rgba(20,5,2,.9)';
  x.strokeText(rune, W / 2, cy);
  x.fillStyle = `hsl(${hue} 90% 80%)`;
  x.fillText(rune, W / 2, cy);
  // a carved notch at the top of the arch
  x.strokeStyle = 'rgba(40,12,6,.55)';
  x.lineWidth = 5;
  x.beginPath();
  x.arc(W / 2, 40, 11, 0, Math.PI * 2);
  x.stroke();
  return tex(c);
}

/** Soft ring painted white (tint it with the material colour); used for the "your side" marker. */
export function ringGlowTexture() {
  const S = 256;
  const [c, x] = canvas(S);
  const g = x.createRadialGradient(S / 2, S / 2, S * 0.3, S / 2, S / 2, S / 2);
  g.addColorStop(0, 'rgba(255,255,255,0)');
  g.addColorStop(0.55, 'rgba(255,255,255,.9)');
  g.addColorStop(0.7, 'rgba(255,255,255,.45)');
  g.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = g;
  x.fillRect(0, 0, S, S);
  return tex(c);
}

/** Soft-edged white strip (tint with the material colour); sits under a kept-dice row. */
export function stripGlowTexture() {
  const W = 512;
  const H = 64;
  const [c, x] = canvas(W, H);
  const gy = x.createLinearGradient(0, 0, 0, H);
  gy.addColorStop(0, 'rgba(255,255,255,0)');
  gy.addColorStop(0.5, 'rgba(255,255,255,1)');
  gy.addColorStop(1, 'rgba(255,255,255,0)');
  x.fillStyle = gy;
  x.fillRect(0, 0, W, H);
  // fade the ends
  x.globalCompositeOperation = 'destination-in';
  const gx = x.createLinearGradient(0, 0, W, 0);
  gx.addColorStop(0, 'rgba(0,0,0,0)');
  gx.addColorStop(0.12, 'rgba(0,0,0,1)');
  gx.addColorStop(0.88, 'rgba(0,0,0,1)');
  gx.addColorStop(1, 'rgba(0,0,0,0)');
  x.fillStyle = gx;
  x.fillRect(0, 0, W, H);
  return tex(c);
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

/** Colour and bump maps for one face of the coin. */
export function coinFaceTextures(side: 'bust' | 'cross') {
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

export type TableKind = 'cloth' | 'oak' | 'wool' | 'leather' | 'stone';

export interface Surface {
  map: THREE.Texture;
  bump?: THREE.Texture;
  bumpScale?: number;
  roughness: number;
  color: string;
  /** How many times the texture repeats across the 40x40 table. */
  repeat: number;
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
              : { map: clothTexture(), roughness: 0.95, color: '#b9bba8', repeat: 8 };
    s.map.repeat.set(s.repeat, s.repeat);
    s.bump?.repeat.set(s.repeat, s.repeat);
    surfaces.set(kind, s);
  }
  return s;
}
