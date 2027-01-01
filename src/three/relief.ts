import { canvas, normalCanvas } from './paint';

// Sculpted relief from flat drawings: a shape is drawn as a silhouette and then swells like struck
// metal or carved stone, by the distance to its own outline. Coins are built from this.

/** All drawings are made on a 512 x 512 grid, whatever the size of the picture. */
export const GRID = 512;
type Ctx = CanvasRenderingContext2D;
type Draw = (x: Ctx) => void;

/** Coverage (0..1) of a white drawing. */
export function maskOf(S: number, draw: Draw) {
  const [, x] = canvas(S);
  x.scale(S / GRID, S / GRID);
  x.fillStyle = x.strokeStyle = '#fff';
  x.lineCap = x.lineJoin = 'round';
  draw(x);
  const d = x.getImageData(0, 0, S, S).data;
  const out = new Float32Array(S * S);
  for (let i = 0; i < out.length; i++) out[i] = d[i * 4 + 3] / 255;
  return out;
}

/** Distance (in pixels) of every covered pixel to the outline, in two passes over the covered part. */
function depthIn(mask: Float32Array, S: number) {
  const d = new Float32Array(S * S);
  let [x0, x1, y0, y1] = [S, 0, S, 0];
  for (let y = 2, i = 0; y < S - 2; y++)
    for (let x = 2; x < S - 2; x++) {
      i = y * S + x;
      const m = mask[i];
      if (!m) continue;
      d[i] = m > 0.5 ? 1e6 : m;
      if (x < x0) x0 = x;
      if (x > x1) x1 = x;
      if (y < y0) y0 = y;
      if (y > y1) y1 = y;
    }
  const B = Math.SQRT2;
  const C = Math.sqrt(5);
  const pass = (i: number, way: number) => {
    if (d[i] <= 1) return;
    const up = i + way * S;
    d[i] = Math.min(d[i], d[i + way] + 1, d[up] + 1, d[up + 1] + B, d[up - 1] + B, d[up + 2] + C, d[up - 2] + C, d[up + way * S + 1] + C, d[up + way * S - 1] + C);
  };
  for (let y = y0; y <= y1; y++) for (let x = x0; x <= x1; x++) pass(y * S + x, -1);
  for (let y = y1; y >= y0; y--) for (let x = x1; x >= x0; x--) pass(y * S + x, 1);
  return d;
}

/** Box blur, twice in each direction: close to a round one and quick at any radius. */
export function soften(src: Float32Array, S: number, r: number, H = S) {
  let a = src;
  const n = r * 2 + 1;
  for (let pass = 0; pass < 2; pass++)
    for (const [step, line, len, count] of [
      [1, S, S, H],
      [S, 1, H, S],
    ]) {
      const b = new Float32Array(S * H);
      for (let l = 0; l < count; l++) {
        const o = l * line;
        const end = o + (len - 1) * step;
        let sum = a[o] * (r + 1);
        for (let k = 1; k <= r; k++) sum += a[o + k * step];
        for (let k = 0; k < len; k++) {
          const i = o + k * step;
          b[i] = sum / n;
          sum += a[k + r + 1 < len ? i + (r + 1) * step : end] - a[k >= r ? i - r * step : o];
        }
      }
      a = b;
    }
  return a;
}

export interface Swell {
  /** How far from its outline a shape keeps rising, on the 512 grid. */
  r: number;
  /** Height added on top of what lies under it; negative carves. */
  h: number;
  /** Straight slopes up to a sharp edge instead of a round swelling. */
  chisel?: boolean;
  /** Lies on the field: takes the place of what is under it where it is higher. */
  over?: boolean;
}

export class Relief {
  readonly h: Float32Array;
  constructor(readonly S: number) {
    this.h = new Float32Array(S * S);
  }
  /** Adds a shape and returns its mask, for the painter. */
  add(draw: Draw, { r, h, chisel, over }: Swell) {
    const { S } = this;
    const mask = maskOf(S, draw);
    const d = depthIn(mask, S);
    const full = (r * S) / GRID;
    for (let i = 0; i < d.length; i++) {
      if (!d[i]) continue;
      const t = Math.min(1, d[i] / full);
      const up = h * (chisel ? t : Math.sqrt(t * (2 - t)));
      this.h[i] = over ? Math.max(this.h[i], up) : this.h[i] + up;
    }
    return mask;
  }
  /** What stands out (positive) and what lies deep (negative) next to its surroundings. */
  cavity(r: number) {
    const s = soften(this.h, this.S, Math.round((r * this.S) / GRID));
    return s.map((v, i) => this.h[i] - v);
  }
  normals(strength: number) {
    return normalCanvas(soften(this.h, this.S, 1), this.S, this.S, strength);
  }
}

/** A stroke through the points whose width changes along the way: horns, tusks, strands of hair. */
export function taper(x: Ctx, pts: [number, number][], widths: number[]) {
  const P = (i: number) => pts[Math.min(pts.length - 1, Math.max(0, i))];
  const left: [number, number][] = [];
  const right: [number, number][] = [];
  const N = (pts.length - 1) * 12;
  const at = (k: number): [number, number] => {
    const t = (k / N) * (pts.length - 1);
    const i = Math.min(pts.length - 2, Math.floor(t));
    const u = t - i;
    return [0, 1].map((c) => {
      const [a, b, d, e] = [P(i - 1)[c], P(i)[c], P(i + 1)[c], P(i + 2)[c]];
      return b + 0.5 * u * (d - a + u * (2 * a - 5 * b + 4 * d - e + u * (3 * (b - d) + e - a)));
    }) as [number, number];
  };
  for (let k = 0; k <= N; k++) {
    const [px, py] = at(k);
    const [ax, ay] = at(Math.max(0, k - 1));
    const [bx, by] = at(Math.min(N, k + 1));
    const len = Math.hypot(bx - ax, by - ay) || 1;
    const w = (k / N) * (widths.length - 1);
    const i = Math.min(widths.length - 2, Math.floor(w));
    const half = (widths[i] + (widths[i + 1] - widths[i]) * (w - i)) / 2;
    left.push([px - ((by - ay) / len) * half, py + ((bx - ax) / len) * half]);
    right.push([px + ((by - ay) / len) * half, py - ((bx - ax) / len) * half]);
  }
  x.beginPath();
  [...left, ...right.reverse()].forEach(([px, py], i) => (i ? x.lineTo(px, py) : x.moveTo(px, py)));
  x.closePath();
  x.fill();
}

/** Draws the left half and its mirror image. */
export function mirrored(x: Ctx, draw: Draw) {
  draw(x);
  x.save();
  x.translate(GRID, 0);
  x.scale(-1, 1);
  draw(x);
  x.restore();
}

/** `n` copies round the middle; the drawing itself points up. */
export function around(x: Ctx, n: number, draw: (x: Ctx, k: number) => void, turn = 0) {
  for (let k = 0; k < n; k++) {
    x.save();
    x.translate(GRID / 2, GRID / 2);
    x.rotate(turn + (k / n) * Math.PI * 2);
    x.translate(-GRID / 2, -GRID / 2);
    draw(x, k);
    x.restore();
  }
}
