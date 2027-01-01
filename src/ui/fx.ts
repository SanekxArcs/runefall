// Floating numbers over the 3D table (screen-space DOM text).

let layer: HTMLDivElement | null = null;
function getLayer() {
  if (!layer || !document.body.contains(layer)) {
    layer = document.createElement('div');
    layer.className = 'fx-layer';
    document.body.appendChild(layer);
  }
  return layer;
}

const center = (el: Element) => {
  const r = el.getBoundingClientRect();
  return { x: r.left + r.width / 2, y: r.top + r.height / 2 };
};

/** Strong, saturated colours that read on the dark table; `block` is the steel blue of shields. */
const COLORS: Record<string, string> = {
  loss: '#ff4a36',
  gain: '#ffd23f',
  heal: '#3dffa0',
  block: '#8fd0ff',
  muted: '#f3e6cf',
};
// a dark outline from stacked shadows (works on any browser), plus a soft drop shadow
const OUTLINE = [
  '2px 0 0 #120804',
  '-2px 0 0 #120804',
  '0 2px 0 #120804',
  '0 -2px 0 #120804',
  '1.5px 1.5px 0 #120804',
  '-1.5px 1.5px 0 #120804',
  '1.5px -1.5px 0 #120804',
  '-1.5px -1.5px 0 #120804',
  '0 4px 10px rgba(0,0,0,.85)',
].join(',');

/** Kept clear at the top of the screen (toolbar, exit button) and at the left/right edges. */
const SAFE_TOP = 64;
const SAFE_SIDE = 12;
const SAFE_BOTTOM = 8;

/**
 * Moves a float's anchor into the safe central area: the whole word stays on screen inside the
 * side margins, below the toolbar strip, and off the player plates (avatar, name, stats) and the
 * bottom HUD. The text drifts up to ~1.6x its height above the anchor and starts ~0.7x below it.
 */
function safeSpot(x: number, y: number, w: number, h: number) {
  const vw = window.innerWidth;
  const vh = window.innerHeight;
  const half = w / 2;
  const up = h * 1.6;
  const down = h * 0.7;
  let minY = SAFE_TOP + up;
  let maxY = vh - SAFE_BOTTOM - down;
  const left = Math.min(vw - SAFE_SIDE - half, Math.max(SAFE_SIDE + half, x));
  for (const o of document.querySelectorAll('.plate, .hud-foot')) {
    const r = o.getBoundingClientRect();
    if (!r.width || !r.height) continue;
    // only obstacles the word would overlap sideways
    if (r.right < left - half || r.left > left + half) continue;
    if (r.top + r.height / 2 < vh / 2) minY = Math.max(minY, r.bottom + up + 4);
    else maxY = Math.min(maxY, r.top - down - 4);
  }
  // no room left (landscape phone): the middle of what remains is the least bad spot
  const top = minY <= maxY ? Math.min(maxY, Math.max(minY, y)) : (minY + maxY) / 2;
  return { x: left, y: top };
}

export interface FloatOpts {
  /** Total animation time in ms (default 1400). */
  duration?: number;
  /** Fade only, no scale pop or long drift. */
  reduced?: boolean;
  /** Instead of the colour of the class. */
  color?: string;
}

export function floatText(target: Element | null, text: string, cls: string, delay = 0, opts: FloatOpts = {}) {
  if (!target) return;
  const p = center(target);
  const el = document.createElement('div');
  el.className = `fx-float ${cls}`;
  el.textContent = text;
  el.style.left = `${p.x}px`;
  el.style.top = `${p.y}px`;
  el.style.opacity = '0';
  const color = opts.color ?? COLORS[cls];
  if (color) el.style.color = color;
  el.style.textShadow = OUTLINE;
  el.style.letterSpacing = '0.02em';
  if (cls === 'block' || cls === 'muted') el.style.fontSize = '24px';
  getLayer().appendChild(el);
  const safe = safeSpot(p.x, p.y, el.offsetWidth, el.offsetHeight);
  el.style.left = `${safe.x}px`;
  el.style.top = `${safe.y}px`;
  const frames = opts.reduced
    ? [
        { transform: 'translate(-50%,-70%)', opacity: 0 },
        { transform: 'translate(-50%,-80%)', opacity: 1, offset: 0.15 },
        { transform: 'translate(-50%,-80%)', opacity: 1, offset: 0.75 },
        { transform: 'translate(-50%,-90%)', opacity: 0 },
      ]
    : [
        { transform: 'translate(-50%,-30%) scale(.6)', opacity: 0 },
        { transform: 'translate(-50%,-80%) scale(1.25)', opacity: 1, offset: 0.2 },
        { transform: 'translate(-50%,-110%) scale(1)', opacity: 1, offset: 0.7 },
        { transform: 'translate(-50%,-160%) scale(1)', opacity: 0 },
      ];
  el.animate(frames, { duration: opts.duration ?? 1400, delay, easing: 'ease-out', fill: 'both' }).onfinish = () => el.remove();
}

/** Removes every floating number still on screen (used when the battle playback is skipped). */
export function clearFloats() {
  if (layer) layer.replaceChildren();
}
