// The pictures of the Saga, painted at runtime on a 2D canvas: no image files to load, and they fit
// any shape (a wide chapter banner, a tall phone). Everything hangs on `base`, the ground line, and
// `u`, a unit that follows the smaller side. The same id always gives the same picture.
import { seeded } from '../engine/bot';

export type ArtId =
  | 'home' | 'bowl' | 'fjord' | 'bridge' | 'fire' | 'fair' | 'hall' | 'pass' | 'swamp'
  | 'sea' | 'throne' | 'crack' | 'thaw' | 'thing' | 'roots' | 'table';

/** What drifts over the picture (campaign.css). */
export const ART_AIR: Record<ArtId, 'snow' | 'ember' | 'mote'> = {
  home: 'mote', bowl: 'mote', fjord: 'mote', bridge: 'snow', fire: 'ember', fair: 'ember', hall: 'ember', pass: 'snow',
  swamp: 'mote', sea: 'snow', throne: 'snow', crack: 'snow', thaw: 'mote', thing: 'ember', roots: 'mote', table: 'mote',
};

interface P {
  c: CanvasRenderingContext2D;
  w: number;
  h: number;
  /** Ground line. */
  base: number;
  /** A tenth of the picture's working height. */
  u: number;
  x: number;
  rnd: () => number;
}

// ---------- brushes ----------

function sky({ c, w, h }: P, stops: string[], to = h) {
  const g = c.createLinearGradient(0, 0, 0, to);
  stops.forEach((s, i) => g.addColorStop(i / (stops.length - 1), s));
  c.fillStyle = g;
  c.fillRect(0, 0, w, h);
}

/** Light: adds up with what is under it. */
function glow({ c }: P, x: number, y: number, r: number, rgb: string, a = 1, flat = 1) {
  c.save();
  c.globalCompositeOperation = 'lighter';
  c.translate(x, y);
  c.scale(1, flat);
  const g = c.createRadialGradient(0, 0, 0, 0, 0, r);
  g.addColorStop(0, `rgba(${rgb},${a})`);
  g.addColorStop(0.35, `rgba(${rgb},${a * 0.38})`);
  g.addColorStop(1, `rgba(${rgb},0)`);
  c.fillStyle = g;
  c.fillRect(-r, -r, r * 2, r * 2);
  c.restore();
}

function stars({ c, w, base, rnd, u }: P, n: number, rgb = '255,240,215') {
  for (let i = 0; i < n; i++) {
    const r = (0.006 + rnd() * rnd() * 0.022) * u;
    c.fillStyle = `rgba(${rgb},${0.25 + rnd() * 0.65})`;
    c.beginPath();
    c.arc(rnd() * w, rnd() * base * 0.8, Math.max(0.5, r), 0, 7);
    c.fill();
  }
}

/** A ragged skyline by midpoint displacement, from the left edge to the right. */
function skyline({ w, rnd }: P, y: number, amp: number, rough = 0.52): [number, number][] {
  let pts = [0, 1, 2].map(() => (rnd() - 0.5) * amp);
  for (let k = 0, a = amp * 0.62; k < 7; k++, a *= rough) {
    const next: number[] = [];
    for (let i = 0; i < pts.length - 1; i++) next.push(pts[i], (pts[i] + pts[i + 1]) / 2 + (rnd() - 0.5) * a);
    next.push(pts[pts.length - 1]);
    pts = next;
  }
  return pts.map((v, i) => [(i / (pts.length - 1)) * w, y + v]);
}

/** One range of hills, its foot lost in `fog`; `lit` runs along the crest. */
function ridge(p: P, y: number, amp: number, color: string, fog: string, lit?: string, rough?: number) {
  const { c, w, h, u } = p;
  const pts = skyline(p, y, amp, rough);
  const g = c.createLinearGradient(0, y - amp * 0.6, 0, y + amp * 0.9 + u);
  g.addColorStop(0, color);
  g.addColorStop(1, fog);
  c.fillStyle = g;
  c.beginPath();
  c.moveTo(0, h);
  for (const [x, yy] of pts) c.lineTo(x, yy);
  c.lineTo(w, h);
  c.fill();
  if (!lit) return pts;
  c.strokeStyle = lit;
  c.lineWidth = Math.max(0.8, u * 0.025);
  c.beginPath();
  pts.forEach(([x, yy], i) => (i && pts[i - 1][1] > yy ? c.lineTo(x, yy) : c.moveTo(x, yy)));
  c.stroke();
  return pts;
}

function pines(p: P, pts: [number, number][], n: number, size: number, color: string) {
  const { c, rnd } = p;
  c.fillStyle = color;
  for (let i = 0; i < n; i++) {
    const [x, y] = pts[Math.floor(rnd() * pts.length)];
    const s = size * (0.5 + rnd() * 0.8);
    c.beginPath();
    c.moveTo(x, y - s);
    for (let k = 1; k <= 5; k++) {
      c.lineTo(x + s * 0.055 * k, y - s + (s * k) / 5);
      c.lineTo(x + s * 0.03 * k, y - s + (s * k) / 5);
    }
    for (let k = 5; k >= 1; k--) {
      c.lineTo(x - s * 0.03 * k, y - s + (s * k) / 5);
      c.lineTo(x - s * 0.055 * k, y - s + (s * k) / 5);
    }
    c.fill();
    c.fillRect(x - s * 0.02, y - s * 0.1, s * 0.04, s * 0.4);
  }
}

/** Still water under the ground line: short strokes of light, longer towards the viewer. */
function water(p: P, top: string, deep: string, rgb: string, at = p.x, spread = 1) {
  const { c, w, h, base, u, rnd } = p;
  const g = c.createLinearGradient(0, base, 0, h);
  g.addColorStop(0, top);
  g.addColorStop(1, deep);
  c.fillStyle = g;
  c.fillRect(0, base, w, h - base);
  for (let i = 0; i < 150; i++) {
    const d = rnd() ** 1.6;
    const y = base + d * (h - base);
    const len = u * (0.15 + d * 1.1) * (0.4 + rnd());
    const x = at + (rnd() + rnd() - 1) * u * (0.5 + d * 3.4) * spread;
    c.fillStyle = `rgba(${rgb},${(0.5 - d * 0.35) * rnd()})`;
    c.fillRect(x - len / 2, y, len, Math.max(1, u * 0.02 * (1 + d)));
  }
}

function fog({ c, w, rnd }: P, y: number, thick: number, rgb: string, a: number) {
  for (let i = 0; i < 7; i++) {
    const r = w * (0.2 + rnd() * 0.35);
    c.save();
    c.translate(rnd() * w, y + (rnd() - 0.5) * thick);
    c.scale(1, thick / r);
    const g = c.createRadialGradient(0, 0, 0, 0, 0, r);
    g.addColorStop(0, `rgba(${rgb},${a})`);
    g.addColorStop(1, `rgba(${rgb},0)`);
    c.fillStyle = g;
    c.fillRect(-r, -r, r * 2, r * 2);
    c.restore();
  }
}

function aurora(p: P, y: number, rgb: [string, string], a = 0.5) {
  const { c, w, u, rnd } = p;
  c.save();
  c.globalCompositeOperation = 'lighter';
  for (const [k, col] of rgb.entries()) {
    const f = rnd() * 6;
    for (let x = -4; x < w; x += 3) {
      const t = x / w;
      const yy = y + Math.sin(t * 5 + f) * u * 0.9 + Math.sin(t * 13 + f * 2) * u * 0.3 + k * u * 0.7;
      const tall = u * (1.6 + 1.3 * Math.abs(Math.sin(t * 19 + f)) + rnd() * 0.5);
      const g = c.createLinearGradient(0, yy - tall, 0, yy);
      g.addColorStop(0, `rgba(${col},0)`);
      g.addColorStop(0.8, `rgba(${col},${a * 0.45 * (0.5 + 0.5 * Math.sin(t * 7 + f))})`);
      g.addColorStop(1, `rgba(${col},0)`);
      c.fillStyle = g;
      c.fillRect(x, yy - tall, 4, tall);
    }
  }
  c.restore();
}

/** A turf-roofed house; `win` is its lit window. */
function house(p: P, x: number, y: number, s: number, color: string, win?: string) {
  const { c } = p;
  c.fillStyle = color;
  c.beginPath();
  c.moveTo(x - s * 0.75, y);
  c.lineTo(x - s * 0.62, y - s * 0.32);
  c.lineTo(x - s * 0.82, y - s * 0.28);
  c.quadraticCurveTo(x - s * 0.3, y - s * 0.6, x, y - s * 0.95);
  c.quadraticCurveTo(x + s * 0.3, y - s * 0.6, x + s * 0.82, y - s * 0.28);
  c.lineTo(x + s * 0.62, y - s * 0.32);
  c.lineTo(x + s * 0.75, y);
  c.fill();
  c.strokeStyle = color;
  c.lineWidth = s * 0.05;
  c.beginPath();
  c.moveTo(x + s * 0.13, y - s * 1.1);
  c.lineTo(x - s * 0.04, y - s * 0.88);
  c.moveTo(x - s * 0.13, y - s * 1.1);
  c.lineTo(x + s * 0.04, y - s * 0.88);
  c.stroke();
  if (!win) return;
  glow(p, x, y - s * 0.24, s * 0.9, '255,150,60', 0.5);
  c.fillStyle = win;
  c.fillRect(x - s * 0.13, y - s * 0.34, s * 0.11, s * 0.17);
  c.fillRect(x + s * 0.02, y - s * 0.34, s * 0.11, s * 0.17);
}

// ---------- people, seen against the light ----------

/** Someone in a cloak, `s` tall, standing at (x, y). */
function cloak({ c }: P, x: number, y: number, s: number, color: string, o: { stick?: number; braid?: number; stoop?: number; hood?: boolean } = {}) {
  const lean = (o.stoop ?? 0) * s;
  c.fillStyle = color;
  c.beginPath();
  c.moveTo(x - s * 0.24, y);
  c.quadraticCurveTo(x - s * 0.2, y - s * 0.5, x - s * 0.13 + lean * 0.6, y - s * 0.78);
  c.quadraticCurveTo(x + lean * 0.8, y - s * 0.88, x + s * 0.13 + lean * 0.8, y - s * 0.78);
  c.quadraticCurveTo(x + s * 0.2, y - s * 0.5, x + s * 0.24, y);
  c.fill();
  c.beginPath();
  c.ellipse(x + lean, y - s * 0.89, s * 0.085, s * 0.11, 0, 0, 7);
  c.fill();
  if (o.hood) {
    c.beginPath();
    c.moveTo(x + lean - s * 0.15, y - s * 0.74);
    c.quadraticCurveTo(x + lean - s * 0.13, y - s * 1.02, x + lean + s * 0.02, y - s * 1.03);
    c.quadraticCurveTo(x + lean + s * 0.14, y - s * 0.98, x + lean + s * 0.13, y - s * 0.74);
    c.fill();
  }
  c.strokeStyle = color;
  c.lineCap = 'round';
  if (o.stick) {
    c.lineWidth = s * 0.03;
    c.beginPath();
    c.moveTo(x + o.stick * s * 0.34 + lean, y);
    c.lineTo(x + o.stick * s * 0.3 + lean, y - s * 0.82);
    c.stroke();
  }
  if (o.braid) {
    c.lineWidth = s * 0.06;
    c.beginPath();
    c.moveTo(x + o.braid * s * 0.04, y - s * 0.94);
    c.quadraticCurveTo(x + o.braid * s * 0.2, y - s * 0.78, x + o.braid * s * 0.16, y - s * 0.42);
    c.stroke();
  }
}

function raven({ c }: P, x: number, y: number, s: number, color = '#07060a') {
  c.fillStyle = color;
  c.beginPath();
  c.moveTo(x - s * 0.95, y + s * 0.34);
  c.quadraticCurveTo(x - s * 0.2, y - s * 0.34, x + s * 0.2, y - s * 0.42);
  c.quadraticCurveTo(x + s * 0.3, y - s * 0.66, x + s * 0.52, y - s * 0.56);
  c.lineTo(x + s * 0.88, y - s * 0.4);
  c.lineTo(x + s * 0.55, y - s * 0.36);
  c.quadraticCurveTo(x + s * 0.5, y + s * 0.12, x - s * 0.06, y + s * 0.26);
  c.fill();
  c.fillRect(x + s * 0.02, y + s * 0.15, s * 0.05, s * 0.32);
  c.fillRect(x + s * 0.16, y + s * 0.1, s * 0.05, s * 0.37);
}

function wolf({ c }: P, x: number, y: number, s: number, dir: number, color: string) {
  c.save();
  c.translate(x, y);
  c.scale(dir * s, s);
  c.fillStyle = color;
  c.beginPath();
  // sitting, the muzzle up
  c.moveTo(-0.45, 0);
  c.quadraticCurveTo(-0.42, -0.5, -0.08, -0.66);
  c.lineTo(-0.02, -0.96);
  c.lineTo(0.06, -0.9);
  c.lineTo(0.27, -1.2);
  c.lineTo(0.32, -1.14);
  c.lineTo(0.2, -0.82);
  c.quadraticCurveTo(0.24, -0.5, 0.18, -0.3);
  c.lineTo(0.2, 0);
  c.lineTo(0.06, 0);
  c.lineTo(0.05, -0.22);
  c.lineTo(-0.06, 0);
  c.quadraticCurveTo(-0.7, 0.04, -0.72, -0.16);
  c.quadraticCurveTo(-0.55, -0.02, -0.45, 0);
  c.fill();
  c.restore();
}

// ---------- things ----------

const FUTHARK = ['ᚨ', 'ᛋ', 'ᛏ', 'ᚱ', 'ᛁ', 'ᛞ'];

/** A turned wooden bowl, runes along its rim; the first `lit` of them glow. */
function bowl(p: P, x: number, y: number, r: number, lit = -1) {
  const { c, rnd } = p;
  c.fillStyle = '#0006';
  c.beginPath();
  c.ellipse(x, y + r * 0.66, r * 1.05, r * 0.2, 0, 0, 7);
  c.fill();
  const side = c.createLinearGradient(x - r, y, x + r, y);
  side.addColorStop(0, '#6b4424');
  side.addColorStop(0.28, '#b67d46');
  side.addColorStop(0.6, '#7d5029');
  side.addColorStop(1, '#2c190b');
  c.fillStyle = side;
  c.beginPath();
  c.moveTo(x - r, y);
  c.bezierCurveTo(x - r * 0.96, y + r * 0.55, x - r * 0.5, y + r * 0.72, x, y + r * 0.72);
  c.bezierCurveTo(x + r * 0.5, y + r * 0.72, x + r * 0.96, y + r * 0.55, x + r, y);
  c.fill();
  c.save();
  c.clip();
  for (let i = 0; i < 26; i++) {
    c.strokeStyle = `rgba(${rnd() < 0.5 ? '30,14,4' : '235,180,120'},${0.06 + rnd() * 0.12})`;
    c.lineWidth = Math.max(0.6, r * 0.012);
    c.beginPath();
    const k = i / 26;
    c.ellipse(x, y + r * 0.72 * k, r * Math.sqrt(1 - k * k * 0.85), r * 0.24, 0, 0.1, 3.04);
    c.stroke();
  }
  c.restore();
  const inside = c.createRadialGradient(x - r * 0.2, y + r * 0.08, r * 0.1, x, y, r);
  inside.addColorStop(0, '#54331a');
  inside.addColorStop(1, '#1b0e05');
  c.fillStyle = inside;
  c.beginPath();
  c.ellipse(x, y, r, r * 0.27, 0, 0, 7);
  c.fill();
  c.strokeStyle = '#d9a165';
  c.lineWidth = r * 0.035;
  c.stroke();
  if (lit < 0) return;
  c.font = `700 ${r * 0.27}px serif`;
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  const at = (i: number): [number, number, number] => {
    const a = (i - 2.5) / 2.5;
    return [x + a * r * 0.68, y + r * (0.47 - a * a * 0.11), a];
  };
  // all the light first, so no rune is washed out by its neighbour's
  for (let i = 0; i < lit; i++) glow(p, at(i)[0], at(i)[1], r * 0.34, '255,140,40', 0.42);
  FUTHARK.forEach((ch, i) => {
    const [rx, ry, a] = at(i);
    const on = i < lit;
    c.save();
    c.translate(rx, ry);
    c.scale(1 - Math.abs(a) * 0.2, 1);
    c.shadowColor = '#ff8a1e';
    c.shadowBlur = on ? r * 0.12 : 0;
    c.fillStyle = on ? '#fff0c0' : '#1e100640';
    if (on) c.fillText(ch, 0, 0);
    else {
      // worn smooth: only a dent is left
      c.beginPath();
      c.ellipse(0, 0, r * 0.05, r * 0.1, 0, 0, 7);
      c.fill();
    }
    c.restore();
  });
}

function dice({ c, rnd }: P, x: number, y: number, s: number, n: number) {
  for (let i = 0; i < n; i++) {
    c.save();
    c.translate(x + (i - (n - 1) / 2) * s * 1.5, y + (rnd() - 0.5) * s * 0.5);
    c.rotate((rnd() - 0.5) * 0.7);
    c.fillStyle = '#9c8157';
    c.fillRect(-s * 0.5, -s * 0.34, s, s);
    c.fillStyle = '#efe0bb';
    c.fillRect(-s * 0.5, -s * 0.55, s, s * 0.9);
    c.fillStyle = '#6b4a22';
    c.fillRect(-s * 0.05, -s * 0.35, s * 0.1, s * 0.5);
    c.fillRect(-s * 0.2, -s * 0.25, s * 0.4, s * 0.1);
    c.restore();
  }
}

function flames(p: P, x: number, y: number, s: number) {
  const { c, rnd } = p;
  glow(p, x, y - s * 0.3, s * 3.2, '255,110,30', 0.5);
  glow(p, x, y - s * 0.3, s * 1.4, '255,170,70', 0.6);
  c.save();
  c.globalCompositeOperation = 'lighter';
  for (let i = 0; i < 46; i++) {
    const k = rnd() * 2 - 1;
    const tall = s * (1.5 - Math.abs(k)) * (0.45 + rnd() * 0.75);
    const fx = x + k * s * 0.7;
    const sway = (rnd() - 0.5) * s * 0.4;
    c.fillStyle = `rgba(${rnd() < 0.4 ? '255,200,90' : '255,96,20'},${0.1 + rnd() * 0.2})`;
    c.beginPath();
    c.moveTo(fx - s * 0.13, y);
    c.quadraticCurveTo(fx - s * 0.17 + sway, y - tall * 0.5, fx + sway, y - tall);
    c.quadraticCurveTo(fx + s * 0.17 + sway * 0.4, y - tall * 0.5, fx + s * 0.13, y);
    c.fill();
  }
  c.restore();
}

/** Crossed timbers with axe heads among them. */
function pyre({ c }: P, x: number, y: number, s: number) {
  c.strokeStyle = '#120804';
  c.lineCap = 'round';
  for (const [a, b, axe] of [[-0.9, 0.5, 1], [0.95, -0.45, 1], [-0.55, 0.9, 0], [0.5, -0.85, 1], [0.1, -0.1, 1]] as const) {
    c.lineWidth = s * 0.1;
    c.beginPath();
    c.moveTo(x + a * s, y + s * 0.1);
    const tx = x + b * s;
    const ty = y - s * 0.95;
    c.lineTo(tx, ty);
    c.stroke();
    if (!axe) continue;
    const d = Math.sign(b - a) || 1;
    c.fillStyle = '#1c130e';
    c.beginPath();
    c.moveTo(tx - d * s * 0.06, ty - s * 0.04);
    c.quadraticCurveTo(tx + d * s * 0.2, ty - s * 0.06, tx + d * s * 0.36, ty - s * 0.22);
    c.quadraticCurveTo(tx + d * s * 0.46, ty + s * 0.08, tx + d * s * 0.3, ty + s * 0.32);
    c.quadraticCurveTo(tx + d * s * 0.16, ty + s * 0.14, tx - d * s * 0.06, ty + s * 0.14);
    c.fill();
  }
}

/** Planks in perspective: a floor or a table top. */
function planks({ c, w, h, x }: P, y: number, near: string, far: string, line = '#0005') {
  const g = c.createLinearGradient(0, y, 0, h);
  g.addColorStop(0, far);
  g.addColorStop(1, near);
  c.fillStyle = g;
  c.fillRect(0, y, w, h - y);
  c.strokeStyle = line;
  c.lineWidth = 1.5;
  c.beginPath();
  for (let i = -14; i <= 14; i++) {
    c.moveTo(x + (i * w) / 16, y);
    c.lineTo(x + (i * w) / 4.5, h);
  }
  c.stroke();
}

/** Blocks and shards of ice, lit from inside by the names frozen in them. */
function iceWall(p: P, x0: number, x1: number, top: number, tone: string, names: number) {
  const { c, base, rnd, u } = p;
  for (let x = x0; x < x1; ) {
    const bw = u * (0.5 + rnd() * 0.7);
    const y = top + rnd() * u * 1.4;
    const g = c.createLinearGradient(x, y, x + bw, base);
    g.addColorStop(0, tone);
    g.addColorStop(0.5, '#16344a');
    g.addColorStop(1, '#0a1a28');
    c.fillStyle = g;
    c.beginPath();
    c.moveTo(x, base + u * 0.3);
    c.lineTo(x, y + u * 0.5 * rnd());
    c.lineTo(x + bw * (0.3 + rnd() * 0.4), y - u * 0.4 * rnd());
    c.lineTo(x + bw, y + u * 0.5 * rnd());
    c.lineTo(x + bw, base + u * 0.3);
    c.fill();
    c.strokeStyle = '#bfe8ff3a';
    c.lineWidth = 1;
    c.stroke();
    x += bw * 0.94;
  }
  c.textAlign = 'center';
  c.textBaseline = 'middle';
  for (let i = 0; i < names; i++) {
    const x = x0 + rnd() * (x1 - x0);
    const y = top + u * 1.3 + rnd() * Math.max(u, base - top - u * 1.5);
    const s = u * (0.13 + rnd() * 0.16);
    glow(p, x, y, s * 2.4, '120,210,255', 0.28);
    c.font = `700 ${s}px serif`;
    c.fillStyle = `rgba(215,245,255,${0.45 + rnd() * 0.5})`;
    c.fillText(Array.from({ length: 3 + Math.floor(rnd() * 3) }, () => String.fromCharCode(0x16a0 + Math.floor(rnd() * 60))).join(''), x, y);
  }
}

function throne({ c }: P, x: number, y: number, s: number, seated: boolean) {
  const g = c.createLinearGradient(x, y - s * 2.3, x, y);
  g.addColorStop(0, '#a9dcf2');
  g.addColorStop(0.5, '#3d7594');
  g.addColorStop(1, '#0d2233');
  c.fillStyle = g;
  c.beginPath();
  c.moveTo(x - s * 0.85, y);
  for (const [a, b] of [[-0.8, -0.9], [-0.66, -1.0], [-0.62, -1.9], [-0.44, -1.55], [-0.3, -2.25], [-0.12, -1.8], [0.02, -2.6], [0.16, -1.85], [0.32, -2.3], [0.44, -1.5], [0.64, -1.95], [0.66, -1.0], [0.8, -0.9], [0.85, 0]])
    c.lineTo(x + a * s, y + b * s);
  c.fill();
  c.strokeStyle = '#e4f8ff66';
  c.lineWidth = 1.2;
  c.stroke();
  if (!seated) {
    c.fillStyle = '#071521aa';
    c.fillRect(x - s * 0.42, y - s * 1.2, s * 0.84, s * 0.75);
    return;
  }
  // broad shoulders, a beard of ash
  c.fillStyle = '#081019';
  c.beginPath();
  c.moveTo(x - s * 0.62, y);
  c.quadraticCurveTo(x - s * 0.66, y - s * 0.95, x - s * 0.18, y - s * 1.08);
  c.lineTo(x + s * 0.18, y - s * 1.08);
  c.quadraticCurveTo(x + s * 0.66, y - s * 0.95, x + s * 0.62, y);
  c.fill();
  c.beginPath();
  c.ellipse(x, y - s * 1.2, s * 0.17, s * 0.21, 0, 0, 7);
  c.fill();
  c.fillStyle = '#8c8580';
  c.beginPath();
  c.moveTo(x - s * 0.15, y - s * 1.16);
  c.quadraticCurveTo(x - s * 0.2, y - s * 0.75, x, y - s * 0.55);
  c.quadraticCurveTo(x + s * 0.2, y - s * 0.75, x + s * 0.15, y - s * 1.16);
  c.quadraticCurveTo(x, y - s * 1.06, x - s * 0.15, y - s * 1.16);
  c.fill();
}

function ship({ c }: P, x: number, y: number, s: number, color: string, sail: string) {
  c.fillStyle = sail;
  c.beginPath();
  c.moveTo(x - s * 0.52, y - s * 1.32);
  c.quadraticCurveTo(x, y - s * 1.24, x + s * 0.52, y - s * 1.32);
  c.quadraticCurveTo(x + s * 0.66, y - s * 0.85, x + s * 0.5, y - s * 0.4);
  c.quadraticCurveTo(x, y - s * 0.3, x - s * 0.5, y - s * 0.4);
  c.quadraticCurveTo(x - s * 0.36, y - s * 0.85, x - s * 0.52, y - s * 1.32);
  c.fill();
  c.fillStyle = '#0003';
  for (const k of [-0.34, -0.02, 0.3]) c.fillRect(x + k * s, y - s * 1.28, s * 0.13, s * 0.92);
  c.fillStyle = color;
  c.fillRect(x - s * 0.025, y - s * 1.45, s * 0.05, s * 1.4);
  c.beginPath();
  c.moveTo(x - s * 1.12, y - s * 0.62);
  c.quadraticCurveTo(x - s * 0.98, y - s * 0.1, x - s * 0.62, y - s * 0.12);
  c.lineTo(x + s * 0.62, y - s * 0.12);
  c.quadraticCurveTo(x + s * 0.98, y - s * 0.1, x + s * 1.12, y - s * 0.66);
  c.quadraticCurveTo(x + s * 1.28, y - s * 0.72, x + s * 1.3, y - s * 0.58);
  c.quadraticCurveTo(x + s * 1.1, y + s * 0.1, x + s * 0.66, y + s * 0.16);
  c.lineTo(x - s * 0.66, y + s * 0.16);
  c.quadraticCurveTo(x - s * 1.08, y + s * 0.1, x - s * 1.12, y - s * 0.62);
  c.fill();
  c.strokeStyle = color;
  c.lineWidth = s * 0.022;
  c.beginPath();
  for (let i = -4; i <= 4; i++) {
    // one oar is missing
    if (i === 2) continue;
    c.moveTo(x + i * s * 0.14, y - s * 0.02);
    c.lineTo(x + i * s * 0.14 - s * 0.12, y + s * 0.3);
  }
  c.stroke();
}

/** Roots reaching down from the top edge. */
function roots(p: P, n: number, color: string, reach: number) {
  const { c, w, u, rnd } = p;
  c.strokeStyle = color;
  c.lineCap = 'round';
  for (let i = 0; i < n; i++) {
    let x = ((i + rnd()) / n) * w;
    let y = -u * 0.3;
    let a = Math.PI / 2 + (rnd() - 0.5) * 0.6;
    const side = Math.abs(x - p.x) / (w / 2);
    const len = reach * (0.35 + side * 0.9) * (0.6 + rnd() * 0.5);
    const steps = 26;
    for (let k = 0; k < steps; k++) {
      const nx = x + Math.cos(a) * (len / steps);
      const ny = y + Math.sin(a) * (len / steps);
      c.lineWidth = Math.max(0.8, u * 0.34 * (1 - k / steps) ** 1.4);
      c.beginPath();
      c.moveTo(x, y);
      c.lineTo(nx, ny);
      c.stroke();
      if (rnd() < 0.2) {
        c.lineWidth *= 0.35;
        c.beginPath();
        c.moveTo(nx, ny);
        c.quadraticCurveTo(nx + (rnd() - 0.5) * u, ny + u * 0.3, nx + (rnd() - 0.5) * u * 1.6, ny + u * (0.4 + rnd() * 0.7));
        c.stroke();
      }
      x = nx;
      y = ny;
      a += (rnd() - 0.5) * 0.5 + (Math.PI / 2 - a) * 0.08;
    }
  }
}

// ---------- the pictures ----------

const PAINT: Record<ArtId, (p: P, lit: number) => void> = {
  home(p) {
    const { c, w, base, u, x } = p;
    sky(p, ['#140b06', '#2c190c', '#1a0e07']);
    c.strokeStyle = '#0006';
    c.lineWidth = 2;
    for (let y = u * 0.2; y < base + u * 2; y += u * 0.95) {
      c.beginPath();
      c.moveTo(0, y);
      c.lineTo(w, y + u * 0.03);
      c.stroke();
    }
    // the window: two lights on the sill used to be enough to see it from the pier
    const wx = x - u * 1.9;
    const wy = base - u * 5;
    const g = c.createLinearGradient(0, wy, 0, wy + u * 2.1);
    g.addColorStop(0, '#16233c');
    g.addColorStop(1, '#5a6f8c');
    c.fillStyle = g;
    c.fillRect(wx, wy, u * 1.7, u * 2.1);
    c.fillStyle = '#dfe9f4cc';
    c.beginPath();
    c.arc(wx + u * 1.15, wy + u * 0.6, u * 0.2, 0, 7);
    c.fill();
    c.fillStyle = '#1a0d05';
    c.fillRect(wx - u * 0.12, wy - u * 0.12, u * 1.94, u * 0.14);
    c.fillRect(wx - u * 0.16, wy + u * 2.06, u * 2.02, u * 0.18);
    c.fillRect(wx + u * 0.8, wy, u * 0.1, u * 2.1);
    c.fillRect(wx - u * 0.12, wy, u * 0.12, u * 2.1);
    c.fillRect(wx + u * 1.7, wy, u * 0.12, u * 2.1);
    glow(p, x + u * 1.9, base - u * 2.1, u * 5.2, '255,140,50', 0.42);
    // the shelf with the two bowls
    c.fillStyle = '#4a2c14';
    c.fillRect(x - u * 3.1, base - u * 0.62, u * 6.2, u * 0.3);
    c.fillStyle = '#8a5a2c';
    c.fillRect(x - u * 3.1, base - u * 0.66, u * 6.2, u * 0.07);
    bowl(p, x - u * 1.25, base - u * 1.45, u * 1.05);
    bowl(p, x + u * 1.25, base - u * 1.45, u * 1.05, 0);
    // a candle
    const cx = x + u * 2.75;
    c.fillStyle = '#e8d3a2';
    c.fillRect(cx - u * 0.1, base - u * 1.35, u * 0.2, u * 0.7);
    glow(p, cx, base - u * 1.6, u * 1.5, '255,190,90', 0.8);
    c.fillStyle = '#fff0c0';
    c.beginPath();
    c.ellipse(cx, base - u * 1.55, u * 0.06, u * 0.17, 0, 0, 7);
    c.fill();
  },
  bowl(p, lit) {
    const { c, w, h, base, u, x } = p;
    sky(p, ['#120a06', '#24140a', '#0d0704']);
    planks(p, base - u * 0.4, '#120903', '#3a220f');
    glow(p, x, base - u * 1.6, u * 5.5, '255,140,50', 0.4);
    bowl(p, x, base - u * 2.1, u * 2.35, lit);
    c.fillStyle = '#0002';
    c.fillRect(0, 0, w, h);
  },
  fjord(p) {
    const { c, base, u, x } = p;
    sky(p, ['#20304a', '#5c6378', '#c98a5c', '#f0b978'], base);
    glow(p, x + u * 1.6, base - u * 1.1, u * 5, '255,170,90', 0.7);
    ridge(p, base - u * 2.5, u * 2.6, '#6d7288', '#c79472', '#ffe2b855');
    ridge(p, base - u * 1.3, u * 2, '#454d63', '#9a7768');
    const near = ridge(p, base - u * 0.35, u * 1.1, '#232b38', '#2c2f38')!;
    pines(p, near, 60, u * 0.75, '#161c25');
    water(p, '#a88068', '#131a24', '255,214,160', x + u * 1.4);
    house(p, x - u * 2.9, base + u * 0.15, u * 1.15, '#140f0e', '#ffd27a');
    house(p, x - u * 1.4, base + u * 0.1, u * 0.8, '#171212', '#ffc060');
    // the pier and a boat with a net
    c.fillStyle = '#120d0b';
    c.fillRect(0, base + u * 0.42, x - u * 0.1, u * 0.12);
    for (let i = 0; i < 9; i++) c.fillRect(x - u * (0.3 + i * 0.75), base + u * 0.3, u * 0.09, u * 1);
    c.beginPath();
    c.moveTo(x + u * 0.5, base + u * 0.75);
    c.quadraticCurveTo(x + u * 1.5, base + u * 1.5, x + u * 2.7, base + u * 0.7);
    c.quadraticCurveTo(x + u * 1.5, base + u * 1, x + u * 0.5, base + u * 0.75);
    c.fill();
    cloak(p, x + u * 1.35, base + u * 1, u * 1.15, '#120d0b', { stoop: 0.12 });
  },
  bridge(p) {
    const { c, base, u, x, h, w } = p;
    sky(p, ['#1b2436', '#46506a', '#a98a78'], base);
    glow(p, x, base - u * 1.9, u * 4.4, '255,190,130', 0.5);
    ridge(p, base - u * 2.7, u * 3, '#59617a', '#9c8880', '#fff3df44');
    ridge(p, base - u * 1, u * 2.4, '#323a4d', '#5d5a62');
    fog(p, base + u * 0.9, u * 1.2, '190,185,190', 0.3);
    c.fillStyle = '#14161c';
    for (const d of [-1, 1]) {
      c.beginPath();
      c.moveTo(d < 0 ? 0 : w, h);
      c.lineTo(d < 0 ? 0 : w, base - u * 0.9);
      c.quadraticCurveTo(x + d * u * 3.6, base - u * 0.5, x + d * u * 2.9, base + u * 0.3);
      c.quadraticCurveTo(x + d * u * 2.7, base + u * 2.4, x + d * u * 3.3, h);
      c.fill();
    }
    c.beginPath();
    c.moveTo(x - u * 3.3, base + u * 0.2);
    c.quadraticCurveTo(x, base - u * 0.65, x + u * 3.3, base + u * 0.2);
    c.lineTo(x + u * 3.3, base + u * 0.48);
    c.quadraticCurveTo(x, base - u * 0.3, x - u * 3.3, base + u * 0.48);
    c.fill();
    for (let i = -6; i <= 6; i++) c.fillRect(x + i * u * 0.48, base - u * 0.85 + i * i * u * 0.02, u * 0.07, u * 0.8);
    cloak(p, x, base - u * 0.2, u * 2, '#0c0d12', { stick: 1.4 });
    // her shield
    c.fillStyle = '#6a4222';
    c.beginPath();
    c.arc(x - u * 0.32, base - u * 0.95, u * 0.58, 0, 7);
    c.fill();
    c.strokeStyle = '#b98b4a';
    c.lineWidth = u * 0.07;
    c.stroke();
    c.fillStyle = '#c9a260';
    c.beginPath();
    c.arc(x - u * 0.32, base - u * 0.95, u * 0.15, 0, 7);
    c.fill();
  },
  fire(p) {
    const { c, base, u, x } = p;
    sky(p, ['#0c0910', '#241318', '#5a2412'], base);
    stars(p, 70);
    glow(p, x, base - u, u * 6.5, '255,100,30', 0.4);
    ridge(p, base - u * 0.5, u * 1.5, '#1b1016', '#2c140c');
    c.fillStyle = '#0c0705';
    c.fillRect(0, base, p.w, p.h);
    glow(p, x, base + u * 0.3, u * 4, '255,110,40', 0.45, 0.3);
    for (const [d, s] of [[-3.2, 1.9], [-2.35, 2.2], [2.4, 2.3], [3.3, 1.8]]) cloak(p, x + d * u, base + u * 0.5, s * u, '#080404', { hood: d > 3 });
    flames(p, x, base + u * 0.1, u * 1.9);
    pyre(p, x, base + u * 0.2, u * 1.35);
    flames(p, x, base + u * 0.25, u * 0.9);
  },
  fair(p) {
    const { c, base, u, x, rnd } = p;
    sky(p, ['#1d1830', '#4b3346', '#b0653c'], base);
    stars(p, 40);
    ridge(p, base - u * 1.9, u * 1.8, '#3a2c3f', '#7d4c3a');
    for (const [d, s] of [[-3.6, 1.9], [-1.2, 1.5], [1.3, 1.7], [3.6, 2.1]]) house(p, x + d * u, base, s * u, '#1a1012', '#ffc566');
    c.fillStyle = '#120a08';
    c.fillRect(0, base, p.w, p.h);
    // stalls with striped awnings
    for (const [d, a] of [[-2.7, '#8a2f22'], [0, '#a8742c'], [2.7, '#3f5a52']] as const) {
      const sx = x + d * u;
      glow(p, sx, base - u * 0.3, u * 1.8, '255,160,70', 0.55);
      c.fillStyle = '#1b0f08';
      c.fillRect(sx - u * 1, base - u * 1.5, u * 0.09, u * 2);
      c.fillRect(sx + u * 0.92, base - u * 1.5, u * 0.09, u * 2);
      c.fillRect(sx - u * 1.05, base + u * 0.05, u * 2.1, u * 0.45);
      for (let i = 0; i < 6; i++) {
        c.fillStyle = i % 2 ? '#d9c08c' : a;
        c.beginPath();
        c.moveTo(sx - u * 0.9 + (i * u * 1.8) / 6, base - u * 1.95);
        c.lineTo(sx - u * 0.9 + ((i + 1) * u * 1.8) / 6, base - u * 1.95);
        c.lineTo(sx - u * 1.15 + ((i + 1) * u * 2.3) / 6, base - u * 1.35);
        c.arc(sx - u * 1.15 + ((i + 0.5) * u * 2.3) / 6, base - u * 1.35, u * 0.19, 0, Math.PI);
        c.fill();
      }
      cloak(p, sx + (rnd() - 0.5) * u, base + u * 0.15, u * 1.2, '#0d0706');
    }
    for (let i = 0; i < 9; i++) cloak(p, x + (i - 4) * u * 1.15 + rnd() * u * 0.4, base + u * (0.9 + rnd() * 0.4), u * (1.2 + rnd() * 0.3), '#090504', { hood: rnd() < 0.3 });
    // the one who counts sits aside, in grey
    cloak(p, x + u * 1.35, base + u * 0.95, u * 1.15, '#6f6a68', { hood: true, stoop: 0.08, stick: 1 });
  },
  hall(p) {
    const { c, base, u, x } = p;
    sky(p, ['#0e0704', '#2b150a', '#50260f'], base);
    glow(p, x, base - u * 0.5, u * 6, '255,130,45', 0.5);
    c.strokeStyle = '#120804';
    c.lineCap = 'butt';
    for (let i = 4; i >= 1; i--) {
      const r = u * (1.5 + i * 1.05);
      c.lineWidth = u * 0.13 * i;
      c.strokeStyle = `rgb(${34 - i * 5},${17 - i * 3},${8 - i})`;
      c.beginPath();
      c.moveTo(x - r, base + u);
      c.lineTo(x - r, base - u * (1 + i * 0.5));
      c.lineTo(x, base - u * (3 + i * 0.85));
      c.lineTo(x + r, base - u * (1 + i * 0.5));
      c.lineTo(x + r, base + u);
      c.stroke();
    }
    for (const d of [-2.1, -1.05, 1.05, 2.1]) {
      c.fillStyle = d % 2 ? '#7a2c1e' : '#3d5650';
      c.beginPath();
      c.arc(x + d * u, base - u * 2.2, u * 0.38, 0, 7);
      c.fill();
      c.strokeStyle = '#b98b4a';
      c.lineWidth = u * 0.05;
      c.stroke();
    }
    planks(p, base + u * 0.3, '#0c0603', '#38200f');
    flames(p, x, base + u * 0.2, u * 1.05);
    for (const d of [-3.1, -2.2, 2.3, 3.2]) cloak(p, x + d * u, base + u * 0.7, u * 1.7, '#0b0503');
    // the skald, his back to the fire, with the harp
    cloak(p, x - u * 0.2, base + u * 1, u * 2, '#0a0402');
    c.strokeStyle = '#c99a50';
    c.lineWidth = u * 0.07;
    c.beginPath();
    c.moveTo(x + u * 0.25, base + u * 0.2);
    c.quadraticCurveTo(x + u * 0.3, base - u * 0.7, x + u * 0.85, base - u * 0.85);
    c.quadraticCurveTo(x + u * 0.95, base - u * 0.2, x + u * 0.25, base + u * 0.2);
    c.stroke();
  },
  pass(p) {
    const { base, u, x } = p;
    sky(p, ['#070b18', '#14203a', '#3a4c6c'], base);
    stars(p, 130, '220,232,255');
    glow(p, x + u * 1.5, base - u * 4, u * 4, '190,215,255', 0.5);
    p.c.fillStyle = '#eef4ff';
    p.c.beginPath();
    p.c.arc(x + u * 1.5, base - u * 4, u * 0.72, 0, 7);
    p.c.fill();
    ridge(p, base - u * 2, u * 4, '#33456a', '#55698c', '#dbe8ff66', 0.56);
    const mid = ridge(p, base - u * 0.9, u * 2, '#1c2a46', '#33456a', '#aac4ee33')!;
    pines(p, mid, 90, u * 0.7, '#111b30');
    fog(p, base - u * 0.2, u * 0.7, '150,175,215', 0.28);
    const near = ridge(p, base + u * 0.45, u * 0.9, '#0a1120', '#05080f')!;
    const at = (k: number) => near.reduce((a, b) => (Math.abs(b[0] - k) < Math.abs(a[0] - k) ? b : a));
    for (const [d, s, dir] of [[-2.4, 1.15, 1], [-1.2, 1.5, 1], [2.7, 1.2, -1]]) {
      const [wx, wy] = at(x + d * u);
      wolf(p, wx, wy + u * 0.12, s * u, dir, '#05080f');
    }
    pines(p, near.filter(([k]) => Math.abs(k - x) > u * 3.2), 16, u * 2.6, '#05080f');
  },
  swamp(p) {
    const { c, base, u, x, rnd } = p;
    sky(p, ['#0c1513', '#26403a', '#6f8a68'], base);
    glow(p, x, base - u * 1.4, u * 4.5, '190,220,150', 0.4);
    ridge(p, base - u * 0.8, u * 1, '#2b443e', '#5d7a62');
    c.strokeStyle = '#0c1614';
    c.lineCap = 'round';
    for (let i = 0; i < 9; i++) {
      // dead birches
      let y = base + u * 0.3;
      let tx = x + (i - 4) * u * 1.15 + rnd() * u * 0.4;
      if (Math.abs(tx - x) < u * 1.3) continue;
      for (let k = 0; k < 9; k++) {
        const nx = tx + (rnd() - 0.5) * u * 0.28;
        c.lineWidth = u * 0.16 * (1 - k / 10);
        c.beginPath();
        c.moveTo(tx, y);
        c.lineTo(nx, y - u * 0.55);
        c.stroke();
        if (k > 2) {
          c.lineWidth *= 0.4;
          c.beginPath();
          c.moveTo(nx, y - u * 0.5);
          c.lineTo(nx + (rnd() - 0.5) * u * 1.7, y - u * (0.8 + rnd() * 0.4));
          c.stroke();
        }
        tx = nx;
        y -= u * 0.5;
      }
    }
    water(p, '#4c6652', '#070d0b', '200,225,160');
    fog(p, base + u * 0.05, u * 0.9, '180,205,170', 0.34);
    cloak(p, x, base + u * 0.55, u * 2.1, '#08100e', { hood: true, stick: -1.2, stoop: -0.05 });
    for (let i = 0; i < 6; i++) glow(p, x + (rnd() - 0.5) * u * 7, base - rnd() * u * 1.6, u * 0.4, '190,255,170', 0.8);
  },
  sea(p) {
    const { base, u, x } = p;
    sky(p, ['#060a16', '#101f38', '#28506a'], base);
    stars(p, 110, '220,235,255');
    aurora(p, base - u * 2.9, ['70,255,170', '90,130,255'], 0.6);
    // the far glow over the Ice Throne
    glow(p, x + u * 2.3, base - u * 0.1, u * 3.2, '130,215,255', 0.75, 0.6);
    ridge(p, base - u * 0.25, u * 0.9, '#31586f', '#6fa6bb', '#d8f6ff66', 0.6);
    water(p, '#28566c', '#050a14', '150,235,220', x + u * 1.2, 1.5);
    ship(p, x - u * 0.7, base + u * 0.75, u * 1.75, '#06080e', '#70332a');
    raven(p, x - u * 0.68, base - u * 2.05, u * 0.42);
  },
  throne(p) {
    const { c, base, u, x, w } = p;
    sky(p, ['#081522', '#153a52', '#2e6d86'], base);
    glow(p, x, base - u * 2.2, u * 5.5, '120,205,240', 0.55);
    iceWall(p, 0, x - u * 1.6, base - u * 5.4, '#4d8ba8', 26);
    iceWall(p, x + u * 1.6, w, base - u * 5.4, '#4d8ba8', 26);
    planks(p, base, '#061018', '#2c6078', '#bfeaff22');
    glow(p, x, base + u * 0.4, u * 3, '140,220,255', 0.4, 0.3);
    throne(p, x, base + u * 0.35, u * 1.75, true);
  },
  crack(p) {
    const { c, base, u, x, w, h, rnd } = p;
    sky(p, ['#0a1420', '#2b4f5c', '#b98a5a'], base);
    glow(p, x, base - u * 1, u * 5.5, '255,190,120', 0.55);
    iceWall(p, 0, x - u * 2, base - u * 4.4, '#5b8fa4', 12);
    iceWall(p, x + u * 2, w, base - u * 4.4, '#5b8fa4', 12);
    water(p, '#3b5a62', '#05090d', '255,215,160', x, 1.4);
    c.strokeStyle = '#eafaffaa';
    for (let i = 0; i < 9; i++) {
      let cx = x + (rnd() - 0.5) * w * 0.9;
      let cy = base - u * (2 + rnd() * 3);
      c.lineWidth = Math.max(1, u * 0.03);
      c.beginPath();
      c.moveTo(cx, cy);
      for (let k = 0; k < 7; k++) c.lineTo((cx += (rnd() - 0.5) * u * 0.8), (cy += u * 0.5 * rnd()));
      c.stroke();
    }
    // names leave like birds
    c.textAlign = 'center';
    for (let i = 0; i < 34; i++) {
      const a = rnd() * 2 - 1;
      const k = rnd();
      const nx = x + a * u * (1 + k * 4);
      const ny = base - u * (0.8 + k * 5);
      if (ny < -u) continue;
      glow(p, nx, ny, u * 0.4, '170,230,255', 0.3);
      c.font = `700 ${u * (0.18 + rnd() * 0.22)}px serif`;
      c.fillStyle = `rgba(235,250,255,${0.5 + rnd() * 0.5})`;
      c.fillText(String.fromCharCode(0x16a0 + Math.floor(rnd() * 60)), nx, ny);
    }
    c.fillStyle = '#0b0e12';
    c.fillRect(x - u * 1.9, base + u * 0.52, u * 3.8, u * 0.16);
    cloak(p, x - u * 0.55, base + u * 0.6, u * 1.9, '#14100f', { hood: true, stoop: 0.08, stick: -1 });
    cloak(p, x + u * 0.75, base + u * 0.6, u * 2.15, '#0e0c0e', { braid: 1 });
    c.fillRect(0, h - 1, w, 1);
  },
  thaw(p) {
    const { c, base, u, x, rnd } = p;
    sky(p, ['#3a4c60', '#8c94a0', '#dcc39a'], base);
    glow(p, x - u * 1.6, base - u * 2.2, u * 4.6, '255,232,180', 0.55);
    ridge(p, base - u * 1.9, u * 2.2, '#8b95a5', '#c9bda6', '#ffffff88');
    const mid = ridge(p, base - u * 0.7, u * 1.2, '#566069', '#8d8a7c')!;
    pines(p, mid, 45, u * 0.8, '#3a443f');
    c.fillStyle = '#3b3225';
    c.fillRect(0, base, p.w, p.h);
    ridge(p, base + u * 0.25, u * 0.4, '#4a3f2c', '#1c160e');
    // old snow and puddles that hold the sky
    for (let i = 0; i < 22; i++) {
      const d = rnd();
      c.fillStyle = rnd() < 0.5 ? '#e6e2d8cc' : '#a9b3b999';
      c.beginPath();
      c.ellipse(rnd() * p.w, base + u * (0.5 + d * 4), u * (0.3 + d), u * (0.05 + d * 0.13), 0, 0, 7);
      c.fill();
    }
    house(p, x - u * 2.6, base + u * 0.3, u * 1.5, '#241b14', '#ffd27a');
    house(p, x + u * 3.2, base + u * 0.2, u * 1.2, '#2a2018');
    // a dug-up axe stuck in the mud
    c.save();
    c.translate(x + u * 0.5, base + u * 1);
    c.rotate(0.28);
    c.fillStyle = '#2b1a0d';
    c.fillRect(-u * 0.07, -u * 1.75, u * 0.14, u * 1.8);
    c.fillStyle = '#7b4a30';
    c.beginPath();
    c.moveTo(-u * 0.1, -u * 1.7);
    c.quadraticCurveTo(u * 0.35, -u * 1.75, u * 0.66, -u * 2);
    c.quadraticCurveTo(u * 0.86, -u * 1.5, u * 0.6, -u * 1);
    c.quadraticCurveTo(u * 0.3, -u * 1.3, -u * 0.1, -u * 1.32);
    c.fill();
    c.restore();
    raven(p, x + u * 0.1, base - u * 0.92, u * 0.5);
  },
  thing(p) {
    const { c, base, u, x, rnd } = p;
    sky(p, ['#1a2133', '#57506a', '#c78758'], base);
    glow(p, x, base - u * 0.9, u * 5, '255,170,90', 0.55);
    ridge(p, base - u * 1, u * 1.4, '#3b3a4f', '#8d6454');
    c.fillStyle = '#15100f';
    c.beginPath();
    c.moveTo(0, p.h);
    c.lineTo(0, base + u * 0.4);
    c.quadraticCurveTo(x, base - u * 1.1, p.w, base + u * 0.4);
    c.lineTo(p.w, p.h);
    c.fill();
    // standing stones, the middle one plated with iron
    for (const d of [-3.4, -2.3, 2.3, 3.4]) {
      c.fillStyle = '#26222a';
      c.beginPath();
      c.moveTo(x + d * u - u * 0.35, base + u * 0.2);
      c.lineTo(x + d * u - u * 0.28, base - u * 1.9);
      c.lineTo(x + d * u + u * 0.1, base - u * 2.3);
      c.lineTo(x + d * u + u * 0.35, base + u * 0.2);
      c.fill();
    }
    const g = c.createLinearGradient(x - u, 0, x + u, 0);
    g.addColorStop(0, '#6d7279');
    g.addColorStop(1, '#2b2d33');
    c.fillStyle = g;
    c.beginPath();
    c.moveTo(x - u * 0.95, base);
    c.lineTo(x - u * 0.9, base - u * 3);
    c.quadraticCurveTo(x, base - u * 3.9, x + u * 0.9, base - u * 3);
    c.lineTo(x + u * 0.95, base);
    c.fill();
    c.font = `700 ${u * 0.34}px serif`;
    c.textAlign = 'center';
    for (let r = 0; r < 6; r++) {
      c.fillStyle = r === 4 ? '#ffb35c' : '#12141a';
      c.fillText(Array.from({ length: 6 }, (_, k) => (r === 5 && k > 1 && k < 5 ? ' ' : String.fromCharCode(0x16a0 + Math.floor(rnd() * 60)))).join(''), x, base - u * 2.75 + r * u * 0.46);
    }
    for (let i = 0; i < 15; i++) {
      const d = i - 7;
      if (Math.abs(d) < 2) continue;
      cloak(p, x + d * u * 0.62, base + u * (0.75 + Math.abs(d) * 0.05 + rnd() * 0.25), u * (1.35 + rnd() * 0.35), '#0b0807', { hood: rnd() < 0.3 });
    }
  },
  roots(p) {
    const { c, base, u, x } = p;
    sky(p, ['#04070a', '#0c1f24', '#1a4a4c'], base);
    glow(p, x, base - u * 1, u * 5, '90,220,200', 0.45);
    roots(p, 26, '#0a100f', base * 0.95);
    water(p, '#1f5552', '#030608', '150,255,230');
    glow(p, x, base + u * 0.2, u * 2.4, '160,255,235', 0.7, 0.35);
    // the table with three bowls, and two who wait
    c.fillStyle = '#0a0d0c';
    c.beginPath();
    c.ellipse(x, base + u * 0.95, u * 3.1, u * 0.6, 0, 0, 7);
    c.fill();
    c.fillStyle = '#33291c';
    c.fillRect(x - u * 1.9, base - u * 0.1, u * 3.8, u * 0.2);
    c.fillRect(x - u * 1.7, base, u * 0.17, u * 0.95);
    c.fillRect(x + u * 1.53, base, u * 0.17, u * 0.95);
    cloak(p, x - u * 2.5, base + u * 0.95, u * 2.3, '#050808', { hood: true });
    cloak(p, x + u * 2.5, base + u * 0.95, u * 2.2, '#050808', { braid: -1 });
    for (const d of [-1.2, 0, 1.2]) bowl(p, x + d * u, base - u * 0.5, u * 0.48);
    glow(p, x, base - u * 0.5, u * 0.9, '255,190,100', 0.5);
  },
  table(p) {
    const { c, base, u, x } = p;
    sky(p, ['#030304', '#0d0a0d', '#1c130f'], base);
    roots(p, 15, '#090708', base * 0.6);
    glow(p, x, base - u * 1.7, u * 5, '255,165,80', 0.62);
    cloak(p, x - u * 0.15, base + u * 0.3, u * 2.9, '#0b0808', { braid: 1 });
    cloak(p, x + u * 2.3, base + u * 0.3, u * 2.3, '#514b48', { hood: true, stoop: -0.08 });
    planks(p, base, '#120904', '#6e4522');
    glow(p, x, base + u * 0.5, u * 3.4, '255,160,70', 0.6, 0.3);
    bowl(p, x - u * 1.25, base + u * 0.45, u * 0.75);
    bowl(p, x + u * 0.95, base + u * 0.45, u * 0.75);
    dice(p, x - u * 0.15, base + u * 1.4, u * 0.3, 6);
    // notched sticks
    for (let i = 0; i < 5; i++) {
      c.save();
      c.translate(x + u * (2.35 + i * 0.12), base + u * (0.5 + i * 0.09));
      c.rotate(-0.12 + i * 0.09);
      c.fillStyle = '#a98352';
      c.fillRect(-u * 0.8, 0, u * 1.6, u * 0.09);
      c.fillStyle = '#2b1707';
      for (let k = 0; k < 12; k++) c.fillRect(-u * 0.72 + k * u * 0.125, 0, u * 0.03, u * 0.06);
      c.restore();
    }
  },
};

/** One tile of film grain, shared by all pictures. */
let grainTile: HTMLCanvasElement | null = null;
function grain() {
  if (grainTile) return grainTile;
  grainTile = document.createElement('canvas');
  grainTile.width = grainTile.height = 128;
  const g = grainTile.getContext('2d')!;
  const d = g.createImageData(128, 128);
  const rnd = seeded(77);
  for (let i = 0; i < d.data.length; i += 4) {
    d.data[i] = d.data[i + 1] = d.data[i + 2] = rnd() < 0.5 ? 0 : 255;
    d.data[i + 3] = rnd() * 20;
  }
  g.putImageData(d, 0, 0);
  return grainTile;
}

/**
 * Paints `id` over the whole canvas at its current size. `ground` is the height of the ground line
 * (0-1), `lit` how many runes glow on the bowl.
 */
export function paintArt(cv: HTMLCanvasElement, id: ArtId, ground: number, lit = 0) {
  const c = cv.getContext('2d');
  if (!c) return;
  const { width: w, height: h } = cv;
  const rng = seeded(([...id].reduce((a, ch) => a * 31 + ch.charCodeAt(0), 7) >>> 0) + 11);
  for (let i = 0; i < 9; i++) rng();
  const base = h * ground;
  const p: P = { c, w, h, base, u: Math.min(base / 5.6, w / 7.4), x: w / 2, rnd: rng };
  c.clearRect(0, 0, w, h);
  PAINT[id](p, lit);
  const v = c.createRadialGradient(w / 2, base * 0.75, Math.min(w, h) * 0.3, w / 2, base * 0.75, Math.hypot(w, h) * 0.62);
  v.addColorStop(0, '#0000');
  v.addColorStop(1, '#050302d0');
  c.fillStyle = v;
  c.fillRect(0, 0, w, h);
  const g = c.createPattern(grain(), 'repeat');
  if (g) {
    c.fillStyle = g;
    c.fillRect(0, 0, w, h);
  }
}
