import * as THREE from 'three';
import { BOAR, type CoinId, RAVEN, RAVEN_JAW, WOLF } from './coinLooks';
import { STAVES, canvas, colorTex, dataTex, fbm, rng } from './paint';
import { GRID, Relief, around, mirrored, taper } from './relief';

// The faces of the toss coins. Each coin is sculpted (./relief) and painted from that relief: metal
// is worn bright where it stands out and dark where nobody can rub it. The side called "head" always
// shows a head, the other one always a cross; both have to read on a coin 40 px wide. Everything is
// seeded, so the picture on a button and every repaint are the same coin.

export type CoinSide = 'bust' | 'cross';

type Ctx = CanvasRenderingContext2D;
const C = GRID / 2;
const TAU = Math.PI * 2;
const S = 512;

/** fbm worked out on a small grid and read smoothly from it: a coin has to be ready at once, on a phone too. */
function cloud(cells: number, octaves: number, seed: number, N = 96) {
  const g = new Float32Array(N * N);
  for (let j = 0, i = 0; j < N; j++) for (let k = 0; k < N; k++, i++) g[i] = fbm(k / N, j / N, cells, cells, octaves, seed);
  return (u: number, v: number) => {
    const x = u * N;
    const y = v * N;
    const i = x | 0;
    const j = y | 0;
    const fx = x - i;
    const fy = y - j;
    const a = (j % N) * N;
    const b = ((j + 1) % N) * N;
    const i0 = i % N;
    const i1 = (i + 1) % N;
    return (g[a + i0] * (1 - fx) + g[a + i1] * fx) * (1 - fy) + (g[b + i0] * (1 - fx) + g[b + i1] * fx) * fy;
  };
}
/** Fine grain, one value per cell of a small tile. */
const grit = (() => {
  const r = rng(77);
  const g = Float32Array.from({ length: 128 * 128 }, () => r());
  return (i: number, seed: number) => g[((i % S) + Math.imul((i / S) | 0, 128) + seed * 977) & 16383];
})();
const smooth = (a: number, b: number, x: number) => {
  const t = Math.min(1, Math.max(0, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
};
const dot = (x: Ctx, px: number, py: number, r: number) => {
  x.beginPath();
  x.arc(px, py, r, 0, TAU);
  x.fill();
};
const ring = (x: Ctx, px: number, py: number, r: number, w: number) => {
  x.lineWidth = w;
  x.beginPath();
  x.arc(px, py, r, 0, TAU);
  x.stroke();
};
const path = (x: Ctx, d: string) => x.fill(new Path2D(d));
const lines = (x: Ctx, w: number, d: string) => {
  x.lineWidth = w;
  x.stroke(new Path2D(d));
};
/** Keeps a drawing inside the field of the coin. */
const within = (r: number, draw: (x: Ctx) => void) => (x: Ctx) => {
  x.save();
  x.beginPath();
  x.arc(C, C, r, 0, TAU);
  x.clip();
  draw(x);
  x.restore();
};
/** Cuts only into a shape: nothing spills over its outline. */
const inside = (d: string, draw: (x: Ctx) => void) => (x: Ctx) => {
  x.save();
  x.clip(new Path2D(d));
  draw(x);
  x.restore();
};
/** An Archimedean curl as a stroke. */
const curl = (x: Ctx, px: number, py: number, r: number, turns: number, from: number, w: number, way = 1) => {
  x.lineWidth = w;
  x.beginPath();
  for (let i = 0; i <= 40; i++) {
    const k = i / 40;
    const a = from + way * k * turns * TAU;
    const q = r * (1 - k * 0.88);
    x.lineTo(px + Math.cos(a) * q, py + Math.sin(a) * q);
  }
  x.stroke();
};
const rune = (x: Ctx, k: number, px: number, py: number, size: number, w: number) => {
  x.lineWidth = w;
  for (const l of STAVES[k % STAVES.length]) {
    x.beginPath();
    for (let i = 0; i < l.length; i += 2) x.lineTo(px + (l[i] - 0.5) * size, py + (0.5 - l[i + 1]) * size);
    x.stroke();
  }
};

/** What the painter of one side knows about a pixel. */
interface Pixel {
  i: number;
  u: number;
  v: number;
  /** Distance from the middle, 1 at the edge. */
  r: number;
  /** Height, and how much it stands out from (or lies below) its surroundings: about -1..1. */
  h: number;
  cav: number;
}
/** Writes r, g, b (0..255), roughness and metalness (0..1). */
type Paint = (p: Pixel, out: Float32Array) => void;
interface Face {
  relief: Relief;
  strength: number;
  /** Reach of the wear and the grime, on the 512 grid. */
  reach: number;
  paint: Paint;
}

const mix = (a: number[], b: number[], t: number) => [a[0] + (b[0] - a[0]) * t, a[1] + (b[1] - a[1]) * t, a[2] + (b[2] - a[2]) * t];
const put = (out: Float32Array, c: number[], k: number, rough: number, metal: number) => {
  out[0] = c[0] * k;
  out[1] = c[1] * k;
  out[2] = c[2] * k;
  out[3] = rough;
  out[4] = metal;
};

/** The field of a struck coin is never quite flat. */
const beaten = (r: Relief, seed: number, deep = 0.12, cells = 11) => {
  const at = cloud(cells, 3, seed, 128);
  for (let j = 0, i = 0; j < S; j++) for (let k = 0; k < S; k++, i++) r.h[i] += (at(k / S, j / S) - 0.5) * deep;
};

/** Metal from dark recess to rubbed edge. */
function metalPaint(deep: number[], mid: number[], bright: number[], rough: [worn: number, old: number], seed: number, extra?: (p: Pixel, tone: number, out: Float32Array) => void): Paint {
  const age = cloud(5, 4, seed);
  return (p, out) => {
    const old = age(p.u, p.v);
    const grain = grit(p.i, seed);
    const lift = p.h * 1.15 + p.cav * 1.5 + (old - 0.5) * 0.35;
    const t = smooth(0.02, 0.5, lift);
    const wear = smooth(0.5, 1.15, lift);
    const c = mix(mix(deep, mid, t), bright, wear);
    put(out, c, 0.88 + grain * 0.24, rough[1] + (rough[0] - rough[1]) * (t * 0.5 + wear * 0.5), 0.92);
    extra?.(p, t, out);
  };
}

// ---------- drawings ----------

const SIDES: Record<CoinId, Record<CoinSide, () => Face>> = {
  // a hammered penny: a helmeted king in profile, a long cross to cut it into farthings by
  'coin-silver': (() => {
    const paint = (seed: number): Paint => {
      const age = cloud(5, 4, seed);
      const thumbed = cloud(3, 3, seed + 2);
      return (p, out) => {
        const old = age(p.u, p.v);
        // tarnish stays at the foot of the figures and in the letters; the open field is rubbed grey
        const dark = Math.min(1, smooth(0.02, -0.2, p.cav + (old - 0.5) * 0.1) + smooth(0.55, 0.75, old) * 0.28 + smooth(0.78, 1, p.r) * 0.22);
        const wear = smooth(0.16, 0.8, p.h * 0.3 + p.cav * 1.7 + (thumbed(p.u, p.v) - 0.5) * 0.3);
        const c = mix(mix([176, 182, 190], [44, 46, 52], dark), [250, 252, 255], wear);
        // not all metal: a mirror lying flat in a dark hall would be black
        put(out, c, 0.94 + grit(p.i, seed) * 0.12, 0.44 - wear * 0.16 + dark * 0.2, 0.62 + wear * 0.2);
      };
    };
    const border = (r: Relief, from: number, skip: number) => {
      r.add((x) => around(x, 60, (y) => dot(y, C, 19, 5.5)), { r: 6, h: 0.5 });
      r.add((x) => ring(x, C, C, 192, 5), { r: 3, h: 0.35 });
      r.add((x) => {
        for (let i = 0; i < 20; i++) {
          if (i % skip === 0) continue;
          x.save();
          x.translate(C, C);
          x.rotate((i / 20) * TAU);
          rune(x, i * 5 + from, 0, -213, 25, 5);
          x.restore();
        }
      }, { r: 3, h: 0.45 });
    };
    return {
      bust: () => {
        const r = new Relief(S);
        border(r, 1, 21);
        const field = (draw: (x: Ctx) => void) => within(189, draw);
        const HELM = 'M166 206C162 132 210 90 266 90C328 90 366 138 364 222C300 197 232 191 166 206Z';
        // the cloak, its folds running to the brooch
        r.add(field((x) => path(x, 'M70 480C84 410 136 374 206 356L330 336C392 356 430 404 442 480Z')), { r: 44, h: 0.5 });
        r.add(field((x) => {
          for (const [x0, y0, x1, y1, x2, y2, w] of [[226, 404, 176, 404, 112, 440, 20], [228, 416, 196, 426, 152, 470, 20], [240, 420, 232, 440, 212, 476, 18], [256, 416, 296, 424, 330, 476, 22], [260, 404, 330, 398, 392, 452, 24], [262, 392, 340, 372, 408, 410, 20]])
            taper(x, [[x0, y0], [x1, y1], [x2, y2]], [7, w, w * 0.7]);
        }), { r: 10, h: 0.3 });
        // neck, and the hair that falls from under the helmet
        r.add(field((x) => path(x, 'M232 300L344 250C340 300 346 340 364 366L250 392C236 366 236 330 232 300Z')), { r: 40, h: 0.62, over: true });
        r.add(field((x) => {
          for (let k = 0; k < 5; k++) taper(x, [[316 + k * 11, 214], [318 + k * 14, 270 + k * 3], [306 + k * 20, 322 - k * 2], [322 + k * 20, 372 - k * 12]], [14, 19, 18, 4]);
        }), { r: 9, h: 0.84, over: true });
        // the face: forehead, a long nose, lips, then the jaw under the beard
        r.add((x) => path(x, 'M178 190C176 206 178 214 174 224C166 240 154 250 148 262C146 269 153 273 163 272C158 278 156 283 162 287C156 292 158 299 165 302C168 324 196 342 228 342C268 342 306 312 322 270L330 190Z'), { r: 62, h: 0.9, over: true });
        r.add((x) => taper(x, [[184, 212], [172, 236], [157, 262]], [10, 15, 17]), { r: 9, h: 0.2 });
        r.add((x) => dot(x, 226, 258, 34), { r: 34, h: 0.16 });
        // the eye lies in its socket, under a heavy brow
        r.add((x) => path(x, 'M182 226C196 214 222 216 240 232C226 246 198 248 182 236Z'), { r: 13, h: -0.34 });
        r.add((x) => path(x, 'M186 232C196 222 212 223 224 234C212 241 196 241 186 232Z'), { r: 7, h: 0.26 });
        r.add((x) => dot(x, 198, 232, 4), { r: 3, h: -0.26 });
        r.add((x) => taper(x, [[178, 217], [204, 207], [246, 222]], [9, 14, 4]), { r: 7, h: 0.3 });
        r.add((x) => (dot(x, 168, 264, 4.5), lines(x, 4, 'M178 250C186 258 186 266 180 272')), { r: 4, h: -0.26 });
        // the beard in long locks, the moustache over it
        r.add(field((x) => {
          const root = [[170, 300], [184, 312], [202, 320], [222, 324], [244, 322], [266, 312], [286, 296], [300, 274]];
          root.forEach(([a, b], k) => taper(x, [[a + 6, b - 14], [a - 4 + k, b + 22], [a + 6 - k * 3, b + 52 - Math.abs(k - 3) * 2], [a - 8 - k * 5, b + 84 - k * 7]], [13, 23, 18, 3]));
        }), { r: 10, h: 1.02, over: true });
        r.add((x) => taper(x, [[164, 281], [188, 282], [214, 296], [226, 322]], [7, 18, 16, 3]), { r: 8, h: 0.3 });
        r.add((x) => lines(x, 4, 'M162 291C170 294 178 295 184 297'), { r: 3, h: -0.35 });
        // the helmet: dome, ridge and bands riveted over it, a guard over the cheek
        r.add((x) => path(x, 'M262 196C290 198 318 204 338 212C336 246 322 280 296 300C284 288 276 272 274 252C272 232 268 212 262 196Z'), { r: 12, h: 1.06, over: true });
        r.add((x) => lines(x, 4, 'M276 210C296 211 312 215 324 220C321 246 311 268 296 284C288 272 284 250 276 210Z'), { r: 3, h: -0.22 });
        r.add((x) => path(x, HELM), { r: 58, h: 1.2, over: true });
        r.add(inside(HELM, (x) => (lines(x, 30, 'M166 206C162 132 210 90 266 90C328 90 366 138 364 222'), lines(x, 17, 'M258 88C250 120 248 160 250 200'))), { r: 7, h: 0.17 });
        r.add((x) => lines(x, 19, 'M170 205C232 191 300 197 361 220'), { r: 8, h: 0.24 });
        r.add((x) => [[190, 201], [220, 197], [250, 197], [280, 200], [310, 206], [340, 214], [252, 122], [249, 148], [249, 174], [180, 168], [196, 132], [226, 107]].forEach(([a, b]) => dot(x, a, b, 4.5)), { r: 4, h: 0.22 });
        r.add((x) => dot(x, 266, 83, 11), { r: 11, h: 0.9, over: true });
        // the brooch that holds the cloak
        r.add(field((x) => dot(x, 244, 408, 21)), { r: 9, h: 0.85, over: true });
        r.add(field((x) => (ring(x, 244, 408, 12, 4), dot(x, 244, 408, 3.5))), { r: 3, h: -0.3 });
        beaten(r, 31);
        return { relief: r, strength: 11, reach: 14, paint: paint(31) };
      },
      cross: () => {
        const r = new Relief(S);
        border(r, 4, 5);
        // a double line to the very rim: cut along it for change
        r.add((x) => around(x, 4, (y) => lines(y, 11, 'M244 250L244 22M268 250L268 22')), { r: 7, h: 0.7, over: true });
        r.add((x) => dot(x, C, C, 30), { r: 18, h: 0.9, over: true });
        r.add((x) => ring(x, C, C, 17, 5), { r: 3, h: -0.3 });
        r.add((x) => around(x, 4, (y) => (dot(y, C, 126, 15), dot(y, 237, 158, 15), dot(y, 275, 158, 15)), Math.PI / 4), { r: 14, h: 0.7 });
        beaten(r, 34);
        return { relief: r, strength: 11, reach: 14, paint: paint(34) };
      },
    };
  })(),

  // Bronze Age: the horned helmet and the sun wheel, green from three thousand years in a bog
  'coin-bronze': (() => {
    const paint = (seed: number) => {
      const bloom = cloud(6, 4, seed + 9);
      const crust = cloud(40, 2, seed, 128);
      return metalPaint([74, 48, 24], [168, 98, 42], [255, 190, 112], [0.3, 0.6], seed, (p, t, out) => {
        const green = smooth(0.4, 0.62, bloom(p.u, p.v) + (0.3 - t) * 0.3);
        const pale = 0.6 + crust(p.u, p.v) * 0.8;
        out[0] += (58 * pale - out[0]) * green;
        out[1] += (98 * pale - out[1]) * green;
        out[2] += (76 * pale - out[2]) * green;
        out[3] += (0.85 - out[3]) * green;
        out[4] *= 1 - green * 0.85;
      });
    };
    const border = (r: Relief) => r.add((x) => around(x, 44, (y) => taper(y, [[250, 20], [256, 29], [266, 38]], [5, 13, 5])), { r: 6, h: 0.5 });
    return {
      bust: () => {
        const r = new Relief(S);
        border(r);
        r.add((x) => mirrored(x, (y) => taper(y, [[206, 196], [150, 202], [104, 178], [98, 124], [134, 92], [152, 74]], [40, 38, 30, 22, 15, 12])), { r: 17, h: 0.75 });
        r.add((x) => mirrored(x, (y) => dot(y, 155, 72, 13)), { r: 13, h: 0.8, over: true });
        // beard under the helmet, in strands
        r.add((x) => mirrored(x, (y) => [0, 1, 2, 3].forEach((k) => taper(y, [[250 - k * 22, 330], [246 - k * 23, 376], [250 - k * 17, 446 - k * 21]], [25, 24, 5]))), { r: 11, h: 0.5 });
        r.add((x) => path(x, 'M162 300C150 212 190 146 256 146C322 146 362 212 350 300C348 330 334 352 306 362L286 330C276 318 236 318 226 330L206 362C178 352 164 330 162 300Z'), { r: 44, h: 0.72, over: true });
        r.add((x) => mirrored(x, (y) => taper(y, [[250, 256], [226, 212], [176, 230]], [16, 22, 8])), { r: 9, h: 0.24 });
        r.add((x) => path(x, 'M244 218L268 218L276 312L256 332L236 312Z'), { r: 14, h: 0.3 });
        r.add((x) => mirrored(x, (y) => dot(y, 210, 262, 21)), { r: 10, h: -0.55 });
        r.add((x) => mirrored(x, (y) => dot(y, 210, 262, 10)), { r: 10, h: 0.55 });
        r.add((x) => lines(x, 9, 'M256 148L256 204'), { r: 5, h: 0.2 });
        r.add((x) => mirrored(x, (y) => [0, 1, 2].forEach((k) => dot(y, 232 - k * 22, 178 + k * 9, 5))), { r: 5, h: 0.2 });
        beaten(r, 4);
        return { relief: r, strength: 11, reach: 15, paint: paint(4) };
      },
      cross: () => {
        const r = new Relief(S);
        border(r);
        r.add((x) => ring(x, C, C, 178, 24), { r: 12, h: 0.6 });
        r.add((x) => around(x, 4, (y) => path(y, 'M241 250L238 86L274 86L271 250Z')), { r: 15, h: 0.75, over: true });
        r.add((x) => around(x, 4, (y) => {
          curl(y, 314, 198, 31, 1.7, Math.PI * 0.75, 8);
        }), { r: 5, h: 0.45 });
        r.add((x) => around(x, 4, (y) => lines(y, 5, 'M256 104L256 206')), { r: 4, h: -0.22 });
        r.add((x) => dot(x, C, C, 42), { r: 24, h: 0.9, over: true });
        r.add((x) => (ring(x, C, C, 27, 6), dot(x, C, C, 8)), { r: 4, h: -0.3 });
        beaten(r, 7);
        return { relief: r, strength: 11, reach: 15, paint: paint(7) };
      },
    };
  })(),

  // forged, not struck: a boar like those on the helmets, and four axe blades for a cross
  'coin-iron': (() => {
    const paint = (seed: number): Paint => {
      const base = metalPaint([40, 41, 45], [86, 90, 97], [206, 212, 218], [0.34, 0.7], seed);
      const stain = cloud(7, 4, seed + 11);
      const crust = cloud(40, 2, 5, 128);
      return (p, out) => {
        base(p, out);
        const rust = smooth(0.52, 0.72, stain(p.u, p.v) + (p.r - 0.6) * 0.25 - Math.max(0, p.cav) * 0.5);
        const k = 0.55 + crust(p.u, p.v) * 0.9;
        out[0] += (112 * k - out[0]) * rust;
        out[1] += (52 * k - out[1]) * rust;
        out[2] += (26 * k - out[2]) * rust;
        out[3] += (0.92 - out[3]) * rust;
        out[4] *= 1 - rust * 0.8;
      };
    };
    return {
      bust: () => {
        const r = new Relief(S);
        r.add((x) => {
          // bristles along the back
          for (let k = 0; k < 15; k++) {
            const a = -1.22 + k * 0.105;
            const bx = 268 + Math.cos(a) * 148;
            const by = 316 + Math.sin(a) * 176;
            taper(x, [[bx - Math.cos(a) * 30, by - Math.sin(a) * 30], [bx, by], [bx + Math.cos(a + 0.25) * 44, by + Math.sin(a + 0.25) * 44]], [24, 20, 3]);
          }
        }, { r: 8, h: 0.5 });
        r.add(within(212, (x) => path(x, BOAR)), { r: 50, h: 0.85, over: true });
        r.add((x) => path(x, 'M258 176C262 140 268 116 276 96C296 114 310 138 314 168C300 186 276 190 258 176Z'), { r: 16, h: 0.28 });
        r.add((x) => path(x, 'M276 168C276 146 278 132 282 122C292 136 298 150 300 168Z'), { r: 9, h: -0.3 });
        r.add((x) => lines(x, 9, 'M112 282C140 294 172 304 206 300'), { r: 5, h: -0.5 });
        r.add((x) => (dot(x, 104, 232, 7), lines(x, 5, 'M124 214C132 236 132 256 124 276')), { r: 5, h: -0.35 });
        r.add((x) => path(x, 'M210 208C220 194 238 190 252 198C244 212 226 218 210 208Z'), { r: 7, h: -0.5 });
        r.add((x) => dot(x, 232, 204, 6), { r: 6, h: 0.4 });
        r.add(inside(BOAR, (x) => {
          for (let k = 0; k < 26; k++) {
            const px = 268 + (k % 5) * 32 + (Math.floor(k / 5) % 2) * 16;
            const py = 232 + Math.floor(k / 5) * 38;
            lines(x, 4.5, `M${px} ${py}C${px + 3} ${py + 10} ${px + 9} ${py + 20} ${px + 18} ${py + 26}`);
          }
        }), { r: 3, h: -0.26 });
        r.add((x) => {
          taper(x, [[178, 310], [150, 292], [138, 262], [148, 226]], [28, 24, 17, 2]);
          taper(x, [[206, 304], [190, 288], [184, 268], [190, 248]], [20, 17, 12, 2]);
        }, { r: 11, h: 0.75 });
        beaten(r, 3, 0.34);
        return { relief: r, strength: 12, reach: 14, paint: paint(12) };
      },
      cross: () => {
        const r = new Relief(S);
        r.add((x) => around(x, 4, (y) => path(y, 'M238 256L240 176C236 134 214 104 176 82C226 54 286 54 336 82C298 104 276 134 272 176L274 256Z')), { r: 24, h: 0.85 });
        // the ground edge of every blade
        r.add((x) => around(x, 4, (y) => lines(y, 6, 'M196 94C234 76 278 76 316 94')), { r: 4, h: -0.35 });
        r.add((x) => around(x, 4, (y) => lines(y, 5, 'M244 196L268 196M244 184L268 184')), { r: 3, h: -0.3 });
        r.add((x) => {
          x.translate(C, C);
          x.rotate(Math.PI / 4);
          x.fillRect(-35, -35, 70, 70);
        }, { r: 14, h: 0.95, over: true });
        r.add((x) => dot(x, C, C, 17), { r: 17, h: 0.4 });
        r.add((x) => around(x, 4, (y) => dot(y, C, 88, 13), Math.PI / 4), { r: 13, h: 0.55 });
        beaten(r, 5, 0.34);
        return { relief: r, strength: 12, reach: 14, paint: paint(15) };
      },
    };
  })(),

  // blackened silver, rubbed back to the metal: one of Odin's two, and a cross of its feathers
  'coin-raven': (() => {
    const paint = (seed: number): Paint => {
      const base = metalPaint([44, 42, 66], [74, 72, 108], [216, 218, 236], [0.26, 0.5], seed);
      return (p, out) => {
        base(p, out);
        // the blue and violet of a raven's back, only on the half-worn parts
        const sheen = smooth(0.1, 0.35, p.h) * smooth(0.95, 0.5, p.h);
        const a = Math.sin((p.u + p.v * 0.6) * 9 + p.h * 5) * 0.5 + 0.5;
        out[0] += sheen * 26 * a;
        out[2] += sheen * (20 + 24 * (1 - a));
      };
    };
    const border = (r: Relief) =>
      r.add((x) => around(x, 36, (y) => path(y, 'M236 20C236 32 246 42 256 46C266 42 276 32 276 20Z')), { r: 7, h: 0.5, over: true });
    return {
      bust: () => {
        const r = new Relief(S);
        border(r);
        r.add(within(208, (x) => path(x, RAVEN_JAW)), { r: 13, h: 0.5 });
        r.add(within(208, (x) => path(x, RAVEN)), { r: 46, h: 0.85, over: true });
        // the beak is smooth, with a ridge; bristles cover its root
        r.add((x) => lines(x, 6, 'M222 196C174 206 132 224 104 246'), { r: 4, h: 0.16 });
        r.add((x) => [0, 1, 2, 3, 4].forEach((k) => taper(x, [[252, 184 + k * 13], [222, 190 + k * 12], [186 + k * 3, 206 + k * 9]], [11, 9, 1])), { r: 5, h: 0.22 });
        r.add((x) => lines(x, 5, 'M234 254C196 248 150 250 110 266'), { r: 4, h: -0.4 });
        r.add((x) => dot(x, 282, 202, 21), { r: 9, h: -0.5 });
        r.add((x) => dot(x, 282, 202, 12), { r: 12, h: 0.75 });
        // feathers lie in rows down the neck
        r.add(inside(RAVEN, (x) => {
          for (let row = 0; row < 8; row++)
            for (let k = 0; k < 9; k++) {
              const a = -0.95 + k * 0.27 + (row % 2) * 0.13;
              const q = 74 + row * 30;
              const px = 292 + Math.sin(a + 0.35) * q * 0.9;
              const py = 206 + Math.cos(a) * q;
              if (py < 236 || (px < 244 && py < 320)) continue;
              x.save();
              x.translate(px, py);
              x.rotate(-a * 0.7);
              lines(x, 5, 'M-13 -12C-13 6 -6 16 0 21C6 16 13 6 13 -12M0 -8L0 14');
              x.restore();
            }
        }), { r: 3, h: -0.3 });
        beaten(r, 22);
        return { relief: r, strength: 11, reach: 13, paint: paint(22) };
      },
      cross: () => {
        const r = new Relief(S);
        border(r);
        const vane = 'M256 232C222 214 204 166 214 116C220 84 240 62 264 50C288 70 304 106 302 148C300 190 282 220 256 232Z';
        r.add((x) => around(x, 4, (y) => path(y, vane)), { r: 22, h: 0.7 });
        r.add((x) => around(x, 4, inside(vane, (y) => {
          // barbs, and the places where the vane has split
          for (let k = 0; k < 12; k++) lines(y, 2.6, `M256 ${240 - k * 14}L196 ${192 - k * 14}M257 ${240 - k * 14}L312 ${196 - k * 14}`);
          lines(y, 9, 'M202 146L240 178M308 118L272 148M206 108L236 130');
        })), { r: 4, h: -0.3 });
        r.add((x) => around(x, 4, (y) => taper(y, [[256, 262], [254, 170], [258, 66]], [13, 9, 3])), { r: 5, h: 0.35 });
        r.add((x) => dot(x, C, C, 34), { r: 20, h: 0.9, over: true });
        r.add((x) => around(x, 3, (y) => curl(y, 256, 243, 11, 1.1, Math.PI / 2, 4)), { r: 3, h: -0.35 });
        r.add((x) => around(x, 4, (y) => (dot(y, C, 112, 9), dot(y, C, 148, 6)), Math.PI / 4), { r: 8, h: 0.5 });
        beaten(r, 25);
        return { relief: r, strength: 11, reach: 13, paint: paint(25) };
      },
    };
  })(),

  // a runestone small enough to pocket: cut back round the figures, painted with red ochre
  'coin-rune': (() => {
    const paint = (seed: number): Paint => {
      const clouded = cloud(5, 4, seed);
      const rubbed = cloud(9, 3, seed + 5);
      return (p, out) => {
        const big = clouded(p.u, p.v);
        const fleck = grit(p.i, 3);
        const mica = grit(p.i, 8) > 0.94 ? 0.2 : 0;
        const t = 0.84 + (big - 0.5) * 0.5 + (fleck - 0.5) * 0.34 + mica;
        const up = smooth(0.1, 0.42, p.h);
        const paintLeft = (1 - up) * (0.72 + 0.28 * smooth(0.66, 0.5, rubbed(p.u, p.v))) * smooth(0.95, 0.88, p.r);
        const c = mix([172, 172, 168], [146, 34, 20], paintLeft);
        const soot = smooth(0, -0.35, p.cav) * 0.45;
        put(out, c, t * (1 - soot), 0.86, 0);
      };
    };
    const chipped = (r: Relief, seed: number) => beaten(r, seed, 0.18, 24);
    return {
      bust: () => {
        const r = new Relief(S);
        const flat = { r: 7, h: 0.6 };
        r.add((x) => ring(x, C, C, 226, 17), flat);
        // the mask: brows and nose in one band, staring eyes, a moustache, a plaited beard
        r.add((x) => mirrored(x, (y) => {
          taper(y, [[250, 300], [246, 210], [214, 138], [146, 136], [104, 184], [116, 232], [150, 226]], [30, 24, 30, 30, 27, 21, 12]);
          ring(y, 190, 206, 27, 11);
          dot(y, 190, 206, 11);
          taper(y, [[250, 322], [212, 312], [160, 322], [124, 292], [96, 286], [84, 306], [100, 318]], [18, 30, 32, 24, 18, 15, 9]);
        }), flat);
        r.add((x) => path(x, 'M228 276C232 262 280 262 284 276L294 300C284 314 228 314 218 300Z'), flat);
        r.add((x) => lines(x, 12, 'M212 346C232 358 280 358 300 346'), flat);
        r.add((x) => mirrored(x, (y) => taper(y, [[204, 366], [232, 380], [272, 404], [274, 430], [250, 448]], [18, 19, 19, 17, 8])), flat);
        r.add((x) => mirrored(x, (y) => taper(y, [[176, 352], [170, 384], [194, 412]], [17, 19, 6])), flat);
        r.add((x) => lines(x, 6, 'M222 384C236 392 260 404 272 416'), { r: 3, h: -0.3 });
        r.add((x) => dot(x, C, 92, 12), flat);
        chipped(r, 31);
        return { relief: r, strength: 9, reach: 10, paint: paint(33) };
      },
      cross: () => {
        const r = new Relief(S);
        const flat = { r: 7, h: 0.6 };
        // the ribbon with runes runs round the cross
        r.add((x) => ring(x, C, C, 207, 52), flat);
        r.add((x) => around(x, 18, (y, k) => rune(y, k * 5 + 2, C, 49, 31, 6.5)), { r: 4, h: -0.6 });
        r.add((x) => around(x, 4, (y) => path(y, 'M244 256L240 176L204 120C236 98 276 98 308 120L272 176L268 256Z')), flat);
        r.add((x) => ring(x, C, C, 72, 17), { ...flat, over: true });
        r.add((x) => around(x, 4, (y) => lines(y, 6, 'M256 232L256 176M256 176L228 128M256 176L284 128')), { r: 3, h: -0.45 });
        r.add((x) => dot(x, C, C, 24), { r: 8, h: 0.75, over: true });
        r.add((x) => dot(x, C, C, 8), { r: 6, h: -0.6 });
        chipped(r, 35);
        return { relief: r, strength: 9, reach: 10, paint: paint(36) };
      },
    };
  })(),

  // cold white steel: Fenrir inside the chain that holds him, and a cross of his fangs
  'coin-wolf': (() => {
    const paint = (seed: number) => metalPaint([52, 66, 94], [122, 136, 160], [246, 250, 255], [0.2, 0.5], seed);
    const chain = (r: Relief) => {
      r.add((x) => around(x, 20, (y) => {
        y.lineWidth = 8;
        y.beginPath();
        y.ellipse(C, 33, 25, 11, 0, 0, TAU);
        y.stroke();
      }), { r: 4, h: 0.45 });
      r.add((x) => around(x, 20, (y) => lines(y, 9, 'M240 34L272 34'), TAU / 40), { r: 5, h: 0.5, over: true });
    };
    return {
      bust: () => {
        const r = new Relief(S);
        chain(r);
        const teeth = 'M122 258L130 292L142 260ZM148 262L154 282L162 262ZM168 263L173 280L181 263Z';
        r.add((x) => (path(x, teeth), path(x, 'M132 312L144 274L156 314ZM164 312L170 292L180 308Z')), { r: 6, h: 0.55 });
        r.add(within(204, (x) => path(x, WOLF)), { r: 48, h: 0.85, over: true });
        r.add((x) => path(x, teeth), { r: 6, h: 0.25 });
        r.add((x) => path(x, 'M264 132L268 84C286 100 298 120 302 140Z'), { r: 12, h: -0.35 });
        r.add((x) => path(x, 'M330 140L348 110C354 130 354 146 352 158Z'), { r: 8, h: -0.3 });
        r.add((x) => path(x, 'M206 206C214 188 236 178 256 184C246 202 226 212 206 206Z'), { r: 8, h: -0.55 });
        r.add((x) => dot(x, 232, 195, 7), { r: 7, h: 0.6 });
        r.add((x) => taper(x, [[196, 190], [226, 168], [266, 168]], [4, 14, 6]), { r: 6, h: 0.25 });
        r.add((x) => (dot(x, 106, 220, 9), lines(x, 5, 'M148 212C160 222 176 222 190 214M142 228C156 238 176 236 192 228')), { r: 5, h: -0.3 });
        // the ruff: long locks swept back
        r.add(inside(WOLF, (x) => {
          for (let k = 0; k < 13; k++) {
            const px = 262 + (k % 4) * 42 + (k > 7 ? 10 : 0);
            const py = 216 + Math.floor(k / 4) * 62 + (k % 2) * 20;
            lines(x, 5.5, `M${px} ${py}C${px + 6} ${py + 24} ${px + 20} ${py + 42} ${px + 40} ${py + 52}`);
          }
        }), { r: 3, h: -0.32 });
        beaten(r, 42);
        return { relief: r, strength: 12, reach: 13, paint: paint(42) };
      },
      cross: () => {
        const r = new Relief(S);
        chain(r);
        r.add((x) => around(x, 4, (y) => taper(y, [[256, 236], [250, 190], [252, 130], [268, 66]], [58, 62, 40, 2])), { r: 28, h: 0.9 });
        r.add((x) => around(x, 4, (y) => lines(y, 4, 'M240 210C236 180 240 150 248 122M262 214C262 184 262 156 264 128')), { r: 3, h: -0.2 });
        // bound at the roots
        r.add((x) => dot(x, C, C, 47), { r: 14, h: 0.95, over: true });
        r.add((x) => (ring(x, C, C, 33, 7), around(x, 4, (y) => lines(y, 6, 'M256 250L256 232'), Math.PI / 4)), { r: 4, h: -0.4 });
        r.add((x) => around(x, 4, (y) => {
          // a paw print in every quarter
          path(y, 'M256 128C244 128 234 140 236 150C240 160 250 154 256 154C262 154 272 160 276 150C278 140 268 128 256 128Z');
          for (const [dx, dy] of [[-22, 124], [-8, 110], [8, 110], [22, 124]]) dot(y, C + dx, dy, 7);
        }, Math.PI / 4), { r: 7, h: 0.42 });
        beaten(r, 45);
        return { relief: r, strength: 12, reach: 13, paint: paint(45) };
      },
    };
  })(),

  // a slice of antler, polished by pockets; the picture is scratched in and rubbed with soot
  'coin-bone': (() => {
    /** Ink lies where the relief is cut, so the same drawing makes both. */
    const paint = (seed: number): Paint => {
      const clouded = cloud(4, 4, seed);
      const spongy = cloud(64, 1, 6, 128);
      return (p, out) => {
        const ink = smooth(-0.06, -0.3, p.h);
        const age = clouded(p.u, p.v);
        // the spongy core shows as a ring of pores, the bark of the antler as a brown edge
        const pore = spongy(p.u, p.v) > 0.72 ? 1 : 0;
        const core = smooth(0.26, 0.4, age) * smooth(0.72, 0.8, p.r) * smooth(0.9, 0.84, p.r) * pore;
        const bark = smooth(0.88, 0.99, p.r + (age - 0.5) * 0.06);
        const c = mix(mix([238, 222, 184], [196, 152, 92], smooth(0.45, 0.8, age) * 0.6 + bark * 0.9), [38, 22, 14], Math.min(1, ink * 0.95 + core * 0.35));
        put(out, c, 0.94 + (age - 0.5) * 0.16, 0.3 + ink * 0.45, 0);
      };
    };
    const frame = (r: Relief) => r.add((x) => (ring(x, C, C, 236, 4), ring(x, C, C, 212, 4), around(x, 48, (y) => lines(y, 4, 'M248 42L264 22'))), { r: 3, h: -0.5 });
    return {
      bust: () => {
        const r = new Relief(S);
        frame(r);
        const cut = { r: 4, h: -0.55 };
        r.add((x) => mirrored(x, (y) => {
          // antlers
          taper(y, [[238, 232], [206, 204], [150, 188], [110, 146], [112, 96]], [24, 22, 19, 16, 3]);
          taper(y, [[204, 206], [196, 160], [210, 112]], [17, 14, 3]);
          taper(y, [[158, 192], [154, 146], [162, 84]], [16, 13, 3]);
          taper(y, [[216, 214], [206, 236], [176, 246]], [12, 9, 3]);
          taper(y, [[126, 166], [96, 168], [78, 148]], [13, 10, 3]);
          // ears
          path(y, 'M214 262C186 248 150 254 128 276C156 296 192 296 216 284Z');
        }), cut);
        // the long face: dark flanks, a pale blaze down the middle
        r.add((x) => path(x, 'M256 228C286 228 306 246 304 278C302 316 288 346 284 378C282 410 272 430 256 430C240 430 230 410 228 378C224 346 210 316 208 278C206 246 226 228 256 228Z'), cut);
        r.add((x) => path(x, 'M256 246C268 246 276 262 274 290C272 322 268 346 266 372L246 372C244 346 240 322 238 290C236 262 244 246 256 246Z'), { r: 4, h: 0.55 });
        r.add((x) => mirrored(x, (y) => (path(y, 'M216 288C222 278 234 282 236 294C228 300 220 298 216 288Z'), lines(y, 4, 'M176 272C188 268 200 270 210 274M234 410L246 404'))), { r: 3, h: 0.55 });
        r.add((x) => lines(x, 4, 'M250 264L250 340M262 264L262 340'), { r: 3, h: -0.4 });
        // two small ring-and-dots where the field is empty
        r.add((x) => mirrored(x, (y) => (ring(y, 138, 344, 20, 6), dot(y, 138, 344, 6), ring(y, 178, 394, 12, 5), dot(y, 178, 394, 4))), cut);
        return { relief: r, strength: 7, reach: 8, paint: paint(52) };
      },
      cross: () => {
        const r = new Relief(S);
        frame(r);
        const cut = { r: 4, h: -0.55 };
        r.add((x) => around(x, 4, (y) => path(y, 'M230 256L222 172L206 88C236 74 276 74 306 88L290 172L282 256Z')), cut);
        // left standing in the dark arms: ring-and-dot, as on bone combs
        for (const [q, w, h] of [[21, 10, 0.55], [7, 0, 0.55]]) r.add((x) => around(x, 4, (y) => [[112, 1.15], [158, 0.95], [198, 0.75]].forEach(([py, k]) => (w ? ring(y, C, py, q * k, w * 0.8 * k) : dot(y, C, py, q * k)))), { r: 3, h });
        r.add((x) => ring(x, C, C, 25, 9), { r: 3, h: 0.55 });
        // compass arcs between the arms
        r.add((x) => around(x, 4, (y) => {
          for (const q of [34, 46, 58]) {
            y.lineWidth = 5;
            y.beginPath();
            y.arc(C, 66, q, Math.PI * 0.14, Math.PI * 0.86);
            y.stroke();
          }
          dot(y, C, 78, 9);
        }, Math.PI / 4), { r: 3, h: -0.5 });
        return { relief: r, strength: 7, reach: 8, paint: paint(55) };
      },
    };
  })(),

  // a king's gold: garnets in the crown, and a cross of garnets in gold cells
  'coin-gold': (() => {
    const paint = (seed: number, gem: Float32Array): Paint => {
      const base = metalPaint([206, 138, 34], [244, 182, 58], [255, 226, 130], [0.2, 0.42], seed);
      return (p, out) => {
        base(p, out);
        // as on the penny: a field that is all mirror turns brown in a dark hall
        out[4] = 0.66;
        const g = gem[p.i];
        if (!g) return;
        // foil under the stone: a fine waffle that sparkles through
        const foil = 0.7 + 0.5 * Math.abs(Math.sin(p.u * 190) * Math.sin(p.v * 190));
        const deep = 0.5 + 0.6 * smooth(0, 0.5, p.h);
        out[0] += (196 * foil * deep - out[0]) * g;
        out[1] += (14 * foil * deep - out[1]) * g;
        out[2] += (26 * foil * deep - out[2]) * g;
        out[3] += (0.08 - out[3]) * g;
        out[4] += (0.35 - out[4]) * g;
      };
    };
    const border = (r: Relief) => {
      r.add((x) => around(x, 64, (y) => dot(y, C, 27, 9.5)), { r: 9, h: 0.55 });
      r.add((x) => ring(x, C, C, 211, 6), { r: 3, h: 0.35 });
    };
    return {
      bust: () => {
        const r = new Relief(S);
        border(r);
        // hair falls in two plaits
        r.add((x) => mirrored(x, (y) => {
          for (let k = 0; k < 6; k++) taper(y, [[176 - k * 2, 226 + k * 32], [154 - k * 2, 242 + k * 32], [146 + k, 262 + k * 32]], [14, 27, 8]);
          for (let k = 0; k < 6; k++) taper(y, [[132 - k, 224 + k * 32], [150 - k, 244 + k * 32], [160 - k, 256 + k * 32]], [8, 24, 8]);
        }), { r: 12, h: 0.5 });
        r.add((x) => path(x, 'M178 214C174 172 334 172 334 214L330 290C324 340 292 368 256 368C220 368 188 340 182 290Z'), { r: 46, h: 0.72, over: true });
        // beard
        r.add((x) => mirrored(x, (y) => [0, 1, 2, 3].forEach((k) => taper(y, [[248 - k * 20, 330 - k * 9], [240 - k * 21, 372 - k * 9], [246 - k * 15, 436 - k * 22]], [24, 23, 4]))), { r: 10, h: 0.85, over: true });
        r.add((x) => mirrored(x, (y) => taper(y, [[254, 308], [226, 312], [196, 326], [186, 310]], [13, 22, 14, 3])), { r: 9, h: 0.3 });
        r.add((x) => lines(x, 7, 'M238 330C248 336 264 336 274 330'), { r: 4, h: -0.3 });
        r.add((x) => path(x, 'M247 222L265 222L276 290C270 302 242 302 236 290Z'), { r: 14, h: 0.3 });
        r.add((x) => mirrored(x, (y) => taper(y, [[246, 232], [220, 218], [190, 232]], [9, 13, 4])), { r: 6, h: 0.22 });
        r.add((x) => mirrored(x, (y) => path(y, 'M196 252C206 238 228 238 238 254C226 266 208 266 196 252Z')), { r: 8, h: -0.3 });
        r.add((x) => mirrored(x, (y) => dot(y, 218, 252, 8)), { r: 8, h: 0.45 });
        // crown
        r.add((x) => path(x, 'M164 214L150 112L198 158L220 92L256 148L292 92L314 158L362 112L348 214C300 196 212 196 164 214Z'), { r: 15, h: 0.95, over: true });
        r.add((x) => (dot(x, C, 86, 0.1), mirrored(x, (y) => (dot(y, 150, 106, 11), dot(y, 220, 86, 11)))), { r: 11, h: 0.95, over: true });
        r.add((x) => lines(x, 5, 'M170 192C212 176 300 176 342 192'), { r: 3, h: -0.3 });
        const gem = r.add((x) => (path(x, 'M256 152L272 168L256 184L240 168Z'), mirrored(x, (y) => (dot(y, 204, 172, 11), dot(y, 168, 172, 8)))), { r: 10, h: 0.25 });
        beaten(r, 62);
        return { relief: r, strength: 12, reach: 14, paint: paint(62, gem) };
      },
      cross: () => {
        const r = new Relief(S);
        border(r);
        const arm = 'M238 236L222 150L190 84C232 62 280 62 322 84L290 150L274 236Z';
        r.add((x) => around(x, 4, (y) => path(y, arm)), { r: 7, h: 0.75 });
        // cells: the garnets sit a little lower than the gold walls between them
        const cell = (x: Ctx) =>
          around(x, 4, (y) => path(y, 'M247 226L236 168L276 168L265 226ZM252 156L233 156L206 96C220 89 236 86 252 85ZM260 156L279 156L306 96C292 89 276 86 260 85Z'));
        const gem = r.add(cell, { r: 9, h: -0.26 });
        r.add((x) => dot(x, C, C, 40), { r: 9, h: 0.9, over: true });
        const heart = r.add((x) => dot(x, C, C, 27), { r: 20, h: 0.25 });
        for (let i = 0; i < gem.length; i++) gem[i] = Math.max(heart[i], r.h[i] > 0.8 ? 0 : gem[i]);
        // filigree: two curls and a few grains in every quarter
        r.add((x) => around(x, 4, (y) => {
          curl(y, 234, 120, 21, 1.5, 0, 6.5);
          curl(y, 278, 120, 21, 1.5, Math.PI, 6.5, -1);
          lines(y, 6.5, 'M256 120L256 172');
        }, Math.PI / 4), { r: 4, h: 0.42 });
        r.add((x) => around(x, 4, (y) => (dot(y, C, 84, 9), dot(y, 240, 178, 7), dot(y, 272, 178, 7), dot(y, C, 190, 7)), Math.PI / 4), { r: 8, h: 0.5 });
        beaten(r, 65);
        return { relief: r, strength: 12, reach: 12, paint: paint(65, gem) };
      },
    };
  })(),
};

// ---------- painting ----------

interface Painted {
  map: HTMLCanvasElement;
  normal: HTMLCanvasElement;
  /** Green: roughness, blue: metalness, as three.js reads them. */
  orm: HTMLCanvasElement;
  /** The face by lamplight, for the flat pictures on the buttons. */
  picture: HTMLCanvasElement;
}

/** Paints one face; stops now and then, so it can also be done in small steps between frames. */
function* paintFace(id: CoinId, side: CoinSide): Generator<void, Painted> {
  const { relief, strength, reach, paint } = SIDES[id][side]();
  yield;
  const cav = relief.cavity(reach);
  yield;
  const normal = relief.normals(strength);
  const nrm = normal.getContext('2d')!.getImageData(0, 0, S, S).data;
  yield;
  const made = [0, 1, 2].map(() => canvas(S));
  const img = made.map(([, x]) => x.createImageData(S, S));
  const out = new Float32Array(5);
  const p: Pixel = { i: 0, u: 0, v: 0, r: 0, h: 0, cav: 0 };
  for (let j = 0, i = 0; j < S; j++) {
    if (j && j % 64 === 0) yield;
    for (let k = 0; k < S; k++, i++) {
      p.i = i;
      p.u = k / S;
      p.v = j / S;
      p.r = Math.hypot(p.u - 0.5, p.v - 0.5) * 2;
      // off the coin; a few pixels more, for the smaller copies of the texture
      if (p.r > 1.04) continue;
      p.h = relief.h[i];
      p.cav = cav[i];
      paint(p, out);
      const o = i * 4;
      // lamp from the upper left
      const nx = nrm[o] / 127.5 - 1;
      const ny = nrm[o + 1] / 127.5 - 1;
      const nz = nrm[o + 2] / 127.5 - 1;
      const lit = Math.max(0, nx * -0.45 + ny * 0.55 + nz * 0.7);
      const shine = Math.pow(Math.max(0, nx * -0.25 + ny * 0.3 + nz * 0.92), 24) * (1 - out[3]) * 90;
      for (let c = 0; c < 3; c++) {
        img[0].data[o + c] = out[c];
        img[2].data[o + c] = out[c] * (0.3 + lit * 1.05) + shine * (out[c] / 255 + 0.15);
      }
      img[1].data[o + 1] = out[3] * 255;
      img[1].data[o + 2] = out[4] * 255;
      for (const m of img) m.data[o + 3] = 255;
    }
  }
  made.forEach(([, x], k) => x.putImageData(img[k], 0, 0));
  return { map: made[0][0], orm: made[1][0], picture: made[2][0], normal };
}

/** The last coin stays painted: the buttons, the toss and the table show the same one in a row. */
let kept: { id: CoinId; sides: Partial<Record<CoinSide, Painted>>; begun: Partial<Record<CoinSide, Generator<void, Painted>>> } | null = null;
function keep(id: CoinId) {
  if (kept?.id !== id) kept = { id, sides: {}, begun: {} };
  return kept;
}
/** One more step of a face; true when it is painted. */
function step(k: NonNullable<typeof kept>, side: CoinSide): boolean {
  if (k.sides[side]) return true;
  const r = (k.begun[side] ??= paintFace(k.id, side)).next();
  if (r.done) k.sides[side] = r.value;
  return !!r.done;
}
export function coinFace(id: CoinId, side: CoinSide): Painted {
  const k = keep(id);
  while (!step(k, side));
  return k.sides[side]!;
}

/** Paints both faces ahead of the toss, a step at a time while the page is idle. Returns a stop. */
export function prepareCoin(id: CoinId): () => void {
  const idle = typeof requestIdleCallback === 'function';
  const later = (f: () => void) => (idle ? requestIdleCallback(f, { timeout: 120 }) : window.setTimeout(f, 30));
  const k = keep(id);
  const work = () => {
    // another coin took its place meanwhile
    if (kept !== k || (step(k, 'bust') && step(k, 'cross'))) return;
    at = later(work);
  };
  let at = later(work);
  return () => (idle ? cancelIdleCallback(at) : clearTimeout(at));
}

/** The material of one face; its textures belong to the caller. */
export function coinFaceMaterial(id: CoinId, side: CoinSide) {
  const f = coinFace(id, side);
  const orm = dataTex(f.orm);
  return new THREE.MeshStandardMaterial({ map: colorTex(f.map), normalMap: dataTex(f.normal), roughnessMap: orm, metalnessMap: orm, roughness: 1, metalness: 1 });
}
