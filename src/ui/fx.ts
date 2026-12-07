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
  // keep the whole word on screen (centred text near the edge of a phone)
  const half = el.offsetWidth / 2 + 8;
  el.style.left = `${Math.min(window.innerWidth - half, Math.max(half, p.x))}px`;
  el.animate(
    [
      { transform: 'translate(-50%,-30%) scale(.6)', opacity: 0 },
      { transform: 'translate(-50%,-80%) scale(1.25)', opacity: 1, offset: 0.2 },
      { transform: 'translate(-50%,-160%) scale(1)', opacity: 0 },
    ],
    { duration: 1400, delay, easing: 'ease-out', fill: 'both' },
  ).onfinish = () => el.remove();
}
