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
