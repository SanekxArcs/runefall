// Imperative flying effects layered over the board (projectiles, coins, numbers).

const SVG: Record<string, string> = {
  axe: `<svg viewBox="0 0 100 100"><path fill="#e8e0cc" d="M47 14h7v74h-7z"/><path fill="#cfd6dc" stroke="#3b3b3b" stroke-width="3" d="M54 18c14-4 26 2 32 12-6 2-10 8-10 16s4 14 10 16c-6 10-18 16-32 12z"/></svg>`,
  arrow: `<svg viewBox="0 0 100 100"><path d="M18 82l56-56" stroke="#e8d8b0" stroke-width="6" stroke-linecap="round"/><path fill="#cfd6dc" stroke="#333" stroke-width="2" d="M86 14L58 22l20 20z"/><path fill="#b33" d="M12 74l16 2-6 6zM26 88l-2-16 6 6z"/></svg>`,
  coin: `<svg viewBox="0 0 100 100"><defs><radialGradient id="g" cx="35%" cy="30%"><stop offset="0" stop-color="#fff1b8"/><stop offset=".5" stop-color="#e0b040"/><stop offset="1" stop-color="#9a6c14"/></radialGradient></defs><circle cx="50" cy="50" r="44" fill="url(#g)" stroke="#6b4a10" stroke-width="5"/><path d="M50 26v48M50 40l-12-12M50 40l12-12" stroke="#5a3d0a" stroke-width="7" stroke-linecap="round" fill="none"/></svg>`,
  bolt: `<svg viewBox="0 0 100 100"><path fill="#ffe680" stroke="#fff" stroke-width="3" d="M58 4L20 56h24l-10 40 46-58H54z"/></svg>`,
  heal: `<svg viewBox="0 0 100 100"><path fill="#9cf0a0" stroke="#fff" stroke-width="3" d="M40 10h20v30h30v20H60v30H40V60H10V40h30z"/></svg>`,
};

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

export function fly(
  from: Element | null,
  to: Element | null,
  kind: keyof typeof SVG,
  opts: { delay?: number; duration?: number; size?: number; arc?: number; onLand?: () => void } = {},
) {
  if (!from || !to) return;
  const { delay = 0, duration = 650, size = 44, arc = -60, onLand } = opts;
  const a = center(from);
  const b = center(to);
  const el = document.createElement('div');
  el.className = `fx-proj fx-${kind}`;
  el.style.width = el.style.height = `${size}px`;
  el.innerHTML = SVG[kind];
  el.style.left = `${a.x - size / 2}px`;
  el.style.top = `${a.y - size / 2}px`;
  el.style.opacity = '0';
  getLayer().appendChild(el);
  const dx = b.x - a.x;
  const dy = b.y - a.y;
  const ang = (Math.atan2(dy, dx) * 180) / Math.PI + 45;
  const spin = kind === 'axe' ? 720 : 0;
  const rot = (t: number) => (kind === 'arrow' ? ang : kind === 'axe' ? spin * t : 0);
  const anim = el.animate(
    [
      { transform: `translate(0,0) rotate(${rot(0)}deg) scale(.6)`, opacity: 0 },
      { transform: `translate(${dx * 0.1}px,${dy * 0.1 + arc * 0.3}px) rotate(${rot(0.1)}deg) scale(1.1)`, opacity: 1, offset: 0.1 },
      { transform: `translate(${dx * 0.5}px,${dy * 0.5 + arc}px) rotate(${rot(0.5)}deg) scale(1.25)`, opacity: 1, offset: 0.5 },
      { transform: `translate(${dx}px,${dy}px) rotate(${rot(1)}deg) scale(.9)`, opacity: 1 },
    ],
    { duration, delay, easing: 'cubic-bezier(.45,.05,.55,.95)', fill: 'both' },
  );
  anim.onfinish = () => {
    onLand?.();
    el.animate([{ opacity: 1 }, { opacity: 0, transform: `translate(${dx}px,${dy}px) scale(1.6)` }], { duration: 180, fill: 'forwards' }).onfinish = () =>
      el.remove();
  };
}

export function floatText(target: Element | null, text: string, cls: string, delay = 0) {
  if (!target) return;
  const p = center(target);
  const el = document.createElement('div');
  el.className = `fx-float ${cls}`;
  el.textContent = text;
  el.style.left = `${p.x}px`;
  el.style.top = `${p.y}px`;
  el.style.opacity = '0';
  getLayer().appendChild(el);
  el.animate(
    [
      { transform: 'translate(-50%,-30%) scale(.6)', opacity: 0 },
      { transform: 'translate(-50%,-80%) scale(1.25)', opacity: 1, offset: 0.2 },
      { transform: 'translate(-50%,-160%) scale(1)', opacity: 0 },
    ],
    { duration: 1400, delay, easing: 'ease-out', fill: 'both' },
  ).onfinish = () => el.remove();
}

export function burst(target: Element | null, cls: string, delay = 0) {
  if (!target) return;
  const p = center(target);
  const el = document.createElement('div');
  el.className = `fx-burst ${cls}`;
  el.style.left = `${p.x}px`;
  el.style.top = `${p.y}px`;
  el.style.opacity = '0';
  getLayer().appendChild(el);
  el.animate(
    [
      { transform: 'translate(-50%,-50%) scale(.2)', opacity: 0.95 },
      { transform: 'translate(-50%,-50%) scale(1.6)', opacity: 0 },
    ],
    { duration: 550, delay, easing: 'ease-out', fill: 'both' },
  ).onfinish = () => el.remove();
}

export function shake(el: Element | null, delay = 0) {
  if (!el) return;
  (el as HTMLElement).animate(
    [
      { transform: 'translate(0,0)' },
      { transform: 'translate(-6px,2px)' },
      { transform: 'translate(5px,-2px)' },
      { transform: 'translate(-3px,1px)' },
      { transform: 'translate(0,0)' },
    ],
    { duration: 380, delay },
  );
}
