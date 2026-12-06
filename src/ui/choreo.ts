// Choreography for the battle: dice that physically move, clash and return.

export interface Pt {
  x: number;
  y: number;
}

/** Converts screen positions into the (scaled) stage's own coordinates. */
export function stageMapper(stage: HTMLElement | null) {
  const rect = () => stage?.getBoundingClientRect() ?? new DOMRect(0, 0, 1180, 880);
  const scale = () => rect().width / 1180;
  return {
    scale,
    pt(el: Element | null): Pt | null {
      if (!el) return null;
      const r = el.getBoundingClientRect();
      const s = rect();
      const k = scale();
      return { x: (r.left + r.width / 2 - s.left) / k, y: (r.top + r.height / 2 - s.top) / k };
    },
    toScreen(p: Pt): Pt {
      const s = rect();
      const k = scale();
      return { x: s.left + p.x * k, y: s.top + p.y * k };
    },
  };
}

interface MoveOpts {
  delay?: number;
  duration?: number;
  /** 0..1, moment of impact within the animation. */
  contactAt?: number;
  /** Stop this many stage px before the target. */
  stopShort?: number;
  scale?: number;
  onContact?: () => void;
}

/**
 * Moves a die (or any element positioned in the stage) towards a point, hits it, and comes back.
 * Keeps the element's own inline transform (its resting rotation).
 */
export function lunge(el: HTMLElement | null, from: Pt | null, to: Pt, o: MoveOpts = {}) {
  if (!el || !from) return;
  const { delay = 0, duration = 850, contactAt = 0.45, stopShort = 0, scale = 1.18, onContact } = o;
  const base = el.style.transform || '';
  let dx = to.x - from.x;
  let dy = to.y - from.y;
  const len = Math.hypot(dx, dy) || 1;
  const k = Math.max(0, len - stopShort) / len;
  dx *= k;
  dy *= k;
  const ux = dx / (Math.hypot(dx, dy) || 1);
  const uy = dy / (Math.hypot(dx, dy) || 1);
  const at = (f: number, extra = '') => `translate(${dx * f}px, ${dy * f}px) ${base} ${extra}`;
  el.style.zIndex = '60';
  const a = el.animate(
    [
      { transform: `${base}`, offset: 0 },
      { transform: `translate(${-ux * 14}px, ${-uy * 14}px) ${base} scale(1.05)`, offset: 0.14 },
      { transform: at(1, `scale(${scale})`), offset: contactAt, easing: 'cubic-bezier(.5,0,.9,.5)' },
      { transform: at(0.86, `scale(${scale}) rotate(${(Math.random() - 0.5) * 16}deg)`), offset: Math.min(0.95, contactAt + 0.12) },
      { transform: at(0.8, `scale(${scale})`), offset: Math.min(0.97, contactAt + 0.25) },
      { transform: `${base}`, offset: 1 },
    ],
    { duration, delay, easing: 'cubic-bezier(.3,.1,.3,1)', fill: 'none' },
  );
  const t = setTimeout(() => onContact?.(), delay + duration * contactAt);
  a.onfinish = () => {
    el.style.zIndex = '';
    clearTimeout(t);
  };
  a.oncancel = () => {
    el.style.zIndex = '';
    clearTimeout(t);
  };
}

/** A small hop in place (gilded faces paying out, a shooter's recoil). */
export function hop(el: HTMLElement | null, delay = 0, height = 18) {
  if (!el) return;
  const base = el.style.transform || '';
  el.animate(
    [
      { transform: base },
      { transform: `translateY(${-height}px) ${base} scale(1.14)`, offset: 0.4 },
      { transform: `translateY(2px) ${base} scale(.97)`, offset: 0.75 },
      { transform: base },
    ],
    { duration: 520, delay, easing: 'ease-out' },
  );
}

/** A rune emblem rises from its tablet into the middle of the table, flares and fades. */
export function castRune(from: Element | null, center: Pt, rune: string, hue: number, ok: boolean) {
  if (!from) return;
  const r = from.getBoundingClientRect();
  const el = document.createElement('div');
  el.className = `fx-cast ${ok ? '' : 'fail'}`;
  el.style.setProperty('--hue', String(hue));
  el.innerHTML = `<span>${rune}</span>`;
  const size = 96;
  el.style.left = `${r.left + r.width / 2 - size / 2}px`;
  el.style.top = `${r.top + r.height / 2 - size / 2}px`;
  let layer = document.querySelector('.fx-layer');
  if (!layer) {
    layer = document.createElement('div');
    layer.className = 'fx-layer';
    document.body.appendChild(layer);
  }
  layer.appendChild(el);
  const dx = center.x - (r.left + r.width / 2);
  const dy = center.y - (r.top + r.height / 2);
  el.animate(
    [
      { transform: 'translate(0,0) scale(.4) rotateY(0deg)', opacity: 0 },
      { transform: 'translate(0,0) scale(.8) rotateY(0deg)', opacity: 1, offset: 0.12 },
      { transform: `translate(${dx}px,${dy}px) scale(2.3) rotateY(360deg)`, opacity: 1, offset: 0.5 },
      { transform: `translate(${dx}px,${dy}px) scale(2.5) rotateY(360deg)`, opacity: 1, offset: 0.78 },
      { transform: `translate(${dx}px,${dy}px) scale(${ok ? 3.6 : 1.4}) rotateY(360deg)`, opacity: 0 },
    ],
    { duration: 1500, easing: 'cubic-bezier(.3,.7,.3,1)', fill: 'both' },
  ).onfinish = () => el.remove();
}
