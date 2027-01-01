import * as THREE from 'three';

// Building blocks for painted materials: tileable noise, normal maps made from height canvases
// and the interlace (plait) that is this game's one ornament. Everything is generated at runtime,
// there are no image files.

export function canvas(w: number, h = w) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  return [c, c.getContext('2d', { willReadFrequently: true })!] as const;
}

/** Colour texture (sRGB). */
export function colorTex(c: HTMLCanvasElement, repeat = false) {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** Plain data texture (normals, roughness): stays linear. */
export function dataTex(c: HTMLCanvasElement, repeat = false) {
  const t = new THREE.CanvasTexture(c);
  t.anisotropy = 8;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

/** Small deterministic generator, so a stone keeps its shape between games. */
export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

const LATTICE = (() => {
  const r = rng(7);
  return Float32Array.from({ length: 256 * 256 }, () => r());
})();

/** Value noise on 0..1 coordinates that repeats after `px` by `py` cells (at most 256). */
export function noise2(u: number, v: number, px: number, py: number, seed = 0) {
  const x = u * px;
  const y = v * py;
  const xi = Math.floor(x);
  const yi = Math.floor(y);
  let fx = x - xi;
  let fy = y - yi;
  fx = fx * fx * (3 - 2 * fx);
  fy = fy * fy * (3 - 2 * fy);
  const at = (i: number, j: number) => {
    const a = ((((i % px) + px) % px) + seed * 37) & 255;
    const b = ((((j % py) + py) % py) + seed * 91) & 255;
    return LATTICE[b * 256 + a];
  };
  const top = at(xi, yi) + (at(xi + 1, yi) - at(xi, yi)) * fx;
  const bottom = at(xi, yi + 1) + (at(xi + 1, yi + 1) - at(xi, yi + 1)) * fx;
  return top + (bottom - top) * fy;
}

/** A few octaves of noise2, 0..1, still tileable. */
export function fbm(u: number, v: number, px: number, py: number, octaves = 4, seed = 0) {
  let sum = 0;
  let amp = 0.5;
  let total = 0;
  for (let o = 0; o < octaves; o++) {
    const k = 1 << o;
    if (px * k > 256 || py * k > 256) break;
    sum += amp * noise2(u, v, px * k, py * k, seed + o);
    total += amp;
    amp *= 0.5;
  }
  return sum / total;
}

/**
 * Cell noise on 0..1 coordinates, tileable, `n` cells across: distance to the nearest cell centre
 * (hammer dents) and to the border between two cells (cracks), both in cells.
 */
export function cells(n: number, seed: number) {
  const r = rng(seed);
  const at = Float32Array.from({ length: n * n * 2 }, () => 0.15 + r() * 0.7);
  return (u: number, v: number): [centre: number, border: number] => {
    const x = u * n;
    const y = v * n;
    const xi = Math.floor(x);
    const yi = Math.floor(y);
    let a = 9;
    let b = 9;
    for (let j = yi - 1; j <= yi + 1; j++)
      for (let i = xi - 1; i <= xi + 1; i++) {
        const k = ((((j % n) + n) % n) * n + (((i % n) + n) % n)) * 2;
        const d = Math.hypot(i + at[k] - x, j + at[k + 1] - y);
        if (d < a) {
          b = a;
          a = d;
        } else if (d < b) b = d;
      }
    return [a, b - a];
  };
}

/**
 * Paints colour and height per pixel. `at` gets 0..1 coordinates and writes r, g, b (0..255) and
 * height (0..1) into `out`.
 */
export function paintPixels(w: number, h: number, at: (u: number, v: number, out: Float32Array) => void) {
  const [c, x] = canvas(w, h);
  const img = x.createImageData(w, h);
  const height = new Float32Array(w * h);
  const out = new Float32Array(4);
  for (let j = 0, i = 0; j < h; j++)
    for (let k = 0; k < w; k++, i++) {
      at(k / w, j / h, out);
      img.data[i * 4] = out[0];
      img.data[i * 4 + 1] = out[1];
      img.data[i * 4 + 2] = out[2];
      img.data[i * 4 + 3] = 255;
      height[i] = out[3];
    }
  x.putImageData(img, 0, 0);
  return { canvas: c, ctx: x, height };
}

/** Height (0..1) from the red channel of a grey canvas. */
export function heightOf(ctx: CanvasRenderingContext2D, w: number, h: number) {
  const d = ctx.getImageData(0, 0, w, h).data;
  const out = new Float32Array(w * h);
  for (let i = 0; i < out.length; i++) out[i] = d[i * 4] / 255;
  return out;
}

/** Tangent-space normal map from a height field; edges wrap so tiles join. */
export function normalCanvas(height: Float32Array, w: number, h: number, strength: number) {
  const [c, x] = canvas(w, h);
  const img = x.createImageData(w, h);
  for (let j = 0, i = 0; j < h; j++) {
    const up = ((j + h - 1) % h) * w;
    const dn = ((j + 1) % h) * w;
    for (let k = 0; k < w; k++, i++) {
      const l = height[j * w + ((k + w - 1) % w)];
      const r = height[j * w + ((k + 1) % w)];
      const nx = (l - r) * strength;
      const ny = (height[dn + k] - height[up + k]) * strength;
      const n = 127.5 / Math.sqrt(nx * nx + ny * ny + 1);
      img.data[i * 4] = 127.5 + nx * n;
      img.data[i * 4 + 1] = 127.5 + ny * n;
      img.data[i * 4 + 2] = 127.5 + n;
      img.data[i * 4 + 3] = 255;
    }
  }
  x.putImageData(img, 0, 0);
  return c;
}

/**
 * A three-strand plait running along x, `periods` repeats across the width. Strands really pass
 * over and under each other: each is cut where it changes sides and the lower pieces are drawn
 * first. `pass(width, style)` layers are drawn per piece, widest first.
 */
export function plait(
  x: CanvasRenderingContext2D,
  w: number,
  yc: number,
  amp: number,
  periods: number,
  layers: { width: number; style: string | ((strand: number) => string) }[],
) {
  const T = Math.PI * 2;
  const pieces: { strand: number; from: number; to: number; z: number }[] = [];
  for (let s = 0; s < 3; s++) {
    const ph = (T * s) / 3;
    // z = sin 2t changes sign every quarter turn
    for (let q = -1; q < periods * 4 + 1; q++) {
      const from = (q * T) / 4 - ph;
      const to = from + T / 4;
      pieces.push({ strand: s, from, to, z: Math.sin(from + to + ph * 2) });
    }
    for (const extra of [periods * 4 + 1, periods * 4 + 2]) {
      const from = (extra * T) / 4 - ph;
      pieces.push({ strand: s, from, to: from + T / 4, z: Math.sin(from + from + T / 4 + ph * 2) });
    }
  }
  pieces.sort((a, b) => a.z - b.z);
  x.save();
  x.lineCap = 'butt';
  x.lineJoin = 'round';
  for (const p of pieces) {
    const ph = (T * p.strand) / 3;
    layers.forEach((l, k) => {
      x.strokeStyle = typeof l.style === 'string' ? l.style : l.style(p.strand);
      x.lineWidth = l.width;
      x.beginPath();
      // the fills overlap the neighbouring pieces a touch, the dark outline does not
      const pad = k === 0 ? 0 : 0.06;
      for (let i = 0; i <= 14; i++) {
        const t = p.from - pad + ((p.to - p.from + pad * 2) * i) / 14;
        const px = (t / (T * periods)) * w;
        const py = yc + amp * Math.sin(t + ph);
        if (i === 0) x.moveTo(px, py);
        else x.lineTo(px, py);
      }
      x.stroke();
    });
  }
  x.restore();
}

/** Rounded relief of the same plait, as grey heights. */
export const RELIEF = (w: number) => [
  { width: w * 1.5, style: '#1c1c1c' },
  { width: w, style: '#8a8a8a' },
  { width: w * 0.66, style: '#c4c4c4' },
  { width: w * 0.3, style: '#f2f2f2' },
];

/** Elder Futhark staves as strokes, in a 1 x 1 box (fonts on phones often lack them). */
export const STAVES: number[][][] = [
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
