import * as THREE from 'three';
import type { FaceKind } from '../engine/data';

// All textures are painted on canvases at runtime: no image assets to ship.

const GLYPH: Record<FaceKind, string[]> = {
  axe: [
    'M38 8h8v86h-8z',
    'M46 16c10 2 22-1 32-8 8 14 10 34 4 52-4 12-14 22-24 26 1-14-2-26-12-32z',
    'M38 18c-8 0-15 3-20 8 4 6 4 14 0 20 5 5 12 8 20 8z',
    'M35 88h14v6H35z',
  ],
  arrow: ['M19 76.5l50-50 5 5-50 50z', 'M84 16L58 24l18 18z', 'M14 70l14 2-6 6zM22 86l-2-14 6 6z', 'M12 64l18 4-4 4zM30 90l-4-18 4 4z'],
  helm: [
    'M16 62C16 30 30 14 50 14s34 16 34 48v8H58l-3 20h-10l-3-20H16zM24 60c4-6 10-8 16-6l-2 8H24zM76 60c-4-6-10-8-16-6l2 8h14z',
  ],
  shield: ['M50 14a36 36 0 1 0 0.01 0zM50 40a10 10 0 1 1-0.01 0z'],
  hand: [
    'M30 90c-6-10-10-22-10-34V36c0-4 6-4 6 0v16h4V22c0-5 7-5 7 0v28h4V16c0-5 7-5 7 0v34h4V22c0-5 7-5 7 0v34h3V40c0-4 6-4 6 0v18c0 14-4 24-10 32z',
  ],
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
  const k = (S * 0.66) / 100;
  x.translate(S * 0.17, S * 0.17);
  x.scale(k, k);
  for (const d of GLYPH[kind]) {
    const p = new Path2D(d);
    x.save();
    x.translate(0.8, 1.2);
    x.fillStyle = 'rgba(255,250,235,.6)';
    x.fill(p, 'evenodd');
    x.restore();
    x.fillStyle = '#2b1a0c';
    x.fill(p, 'evenodd');
  }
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
  // soft blotches
  for (let i = 0; i < 40; i++) {
    const r = 60 + Math.random() * 160;
    const gx = Math.random() * S;
    const gy = Math.random() * S;
    const gr = x.createRadialGradient(gx, gy, 0, gx, gy, r);
    gr.addColorStop(0, `rgba(${Math.random() < 0.5 ? '20,30,25' : '200,210,190'},0.07)`);
    gr.addColorStop(1, 'rgba(0,0,0,0)');
    x.fillStyle = gr;
    x.fillRect(0, 0, S, S);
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

/** Carved clay tablet face: a rune in a recessed arch and a name plate. */
export function tabletTexture(rune: string, name: string, hue: number) {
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
  // recessed arch
  x.save();
  x.beginPath();
  x.moveTo(50, 400);
  x.lineTo(50, 170);
  x.arc(W / 2, 170, W / 2 - 50, Math.PI, 0);
  x.lineTo(W - 50, 400);
  x.closePath();
  x.fillStyle = 'rgba(40,12,6,.35)';
  x.fill();
  x.lineWidth = 6;
  x.strokeStyle = 'rgba(30,8,4,.6)';
  x.stroke();
  x.lineWidth = 2;
  x.strokeStyle = 'rgba(255,190,150,.3)';
  x.stroke();
  x.restore();
  // knotwork corners
  x.strokeStyle = 'rgba(40,12,6,.55)';
  x.lineWidth = 5;
  for (const [cx, cy] of [
    [W / 2, 60],
    [70, 450],
    [W - 70, 450],
  ]) {
    x.beginPath();
    x.arc(cx, cy, 14, 0, Math.PI * 2);
    x.stroke();
  }
  // rune
  x.font = 'bold 190px serif';
  x.textAlign = 'center';
  x.textBaseline = 'middle';
  x.fillStyle = 'rgba(255,220,190,.35)';
  x.fillText(rune, W / 2 + 3, 265 + 4);
  x.fillStyle = `hsl(${hue} 70% 22%)`;
  x.fillText(rune, W / 2, 265);
  // name plate
  x.fillStyle = 'rgba(30,8,4,.45)';
  x.fillRect(30, 470, W - 60, 64);
  x.fillStyle = '#f1d9c4';
  x.font = '600 30px Montserrat, sans-serif';
  const words = name.split(' ');
  if (words.length > 1 && x.measureText(name).width > W - 80) {
    x.font = '600 24px Montserrat, sans-serif';
    x.fillText(words[0], W / 2, 489);
    x.fillText(words.slice(1).join(' '), W / 2, 516);
  } else x.fillText(name, W / 2, 503);
  return tex(c);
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
