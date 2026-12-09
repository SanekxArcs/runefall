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

export interface FloatOpts {
  /** Total animation time in ms (default 1400). */
  duration?: number;
  /** Fade only, no scale pop or long drift. */
  reduced?: boolean;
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
  const color = COLORS[cls];
  if (color) el.style.color = color;
  el.style.textShadow = OUTLINE;
  el.style.letterSpacing = '0.02em';
  if (cls === 'block' || cls === 'muted') el.style.fontSize = '24px';
  getLayer().appendChild(el);
  // keep the whole word on screen (centred text near the edge of a phone)
  const half = el.offsetWidth / 2 + 8;
  el.style.left = `${Math.min(window.innerWidth - half, Math.max(half, p.x))}px`;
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
