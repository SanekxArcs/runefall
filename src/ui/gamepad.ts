import { useEffect, useState } from 'react';

// Gamepad support. The pad is polled every frame while one is connected; presses go to the
// top-most handler (screens register one), and anything a screen does not handle falls back to
// moving focus between buttons with the D-pad / stick and pressing them with A.

export type PadBtn = 'a' | 'b' | 'x' | 'y' | 'lb' | 'rb' | 'start' | 'select' | 'up' | 'down' | 'left' | 'right';
export type PadKind = 'xbox' | 'ps' | 'generic';
export type Hint = [PadBtn | PadBtn[], string];

// Standard mapping (https://w3c.github.io/gamepad/#remapping)
const BUTTONS: [number, PadBtn][] = [
  [0, 'a'],
  [1, 'b'],
  [2, 'x'],
  [3, 'y'],
  [4, 'lb'],
  [5, 'rb'],
  [8, 'select'],
  [9, 'start'],
  [12, 'up'],
  [13, 'down'],
  [14, 'left'],
  [15, 'right'],
];
const REPEATS = new Set<PadBtn>(['up', 'down', 'left', 'right']);

let kind: PadKind | null = null;
let hints: Hint[] = [];
const listeners = new Set<() => void>();
const notify = () => listeners.forEach((f) => f());

type Handler = (b: PadBtn) => boolean;
const handlers: Handler[] = [];

/** Registers a handler on top of the stack; returns the function that removes it. */
export function pushPadHandler(h: Handler) {
  handlers.push(h);
  return () => {
    const i = handlers.lastIndexOf(h);
    if (i >= 0) handlers.splice(i, 1);
  };
}

function detectKind(id: string): PadKind {
  const s = id.toLowerCase();
  if (/045e|xbox|xinput/.test(s)) return 'xbox';
  if (/054c|playstation|dualsense|dualshock|wireless controller/.test(s)) return 'ps';
  return 'generic';
}

// ---------- polling ----------

const down = new Map<PadBtn, number>(); // when the press started
const lastFire = new Map<PadBtn, number>();
let raf = 0;

function read(): Set<PadBtn> {
  const now = new Set<PadBtn>();
  for (const gp of navigator.getGamepads?.() ?? []) {
    if (!gp || !gp.connected) continue;
    for (const [i, b] of BUTTONS) if (gp.buttons[i]?.pressed) now.add(b);
    const [ax, ay] = [gp.axes[0] ?? 0, gp.axes[1] ?? 0];
    if (ax < -0.55) now.add('left');
    if (ax > 0.55) now.add('right');
    if (ay < -0.55) now.add('up');
    if (ay > 0.55) now.add('down');
  }
  return now;
}

function poll(t: number) {
  raf = requestAnimationFrame(poll);
  const now = read();
  for (const b of now) {
    const start = down.get(b);
    if (start === undefined) {
      down.set(b, t);
      lastFire.set(b, t);
      press(b);
    } else if (REPEATS.has(b) && t - start > 380 && t - (lastFire.get(b) ?? 0) > 130) {
      lastFire.set(b, t);
      press(b);
    }
  }
  for (const b of [...down.keys()]) if (!now.has(b)) down.delete(b);
}

function press(b: PadBtn) {
  document.body.classList.add('pad-mode');
  for (let i = handlers.length - 1; i >= 0; i--) if (handlers[i](b)) return;
  navigate(b);
}

function refresh() {
  const pads = [...(navigator.getGamepads?.() ?? [])].filter((g): g is Gamepad => !!g && g.connected);
  const k = pads.length ? detectKind(pads[0].id) : null;
  if (k !== kind) {
    kind = k;
    document.body.classList.toggle('pad-on', !!kind);
    notify();
  }
  if (kind && !raf) raf = requestAnimationFrame(poll);
  if (!kind && raf) {
    cancelAnimationFrame(raf);
    raf = 0;
    document.body.classList.remove('pad-mode');
  }
}

if (typeof window !== 'undefined') {
  window.addEventListener('gamepadconnected', refresh);
  window.addEventListener('gamepaddisconnected', refresh);
  // mouse or touch hides the focus ring again
  window.addEventListener('pointerdown', () => document.body.classList.remove('pad-mode'), { passive: true });
  refresh();
}

// ---------- fallback: focus navigation ----------

const FOCUSABLE = 'button:not([disabled]), input:not([disabled]), [tabindex="0"]';

/** The layer the user is looking at: the last open modal, or the whole page. */
function scope(): ParentNode {
  const layers = document.querySelectorAll('.scanner, .card-modal, .modal, .picker');
  return layers.length ? layers[layers.length - 1] : document;
}

function candidates() {
  return [...scope().querySelectorAll<HTMLElement>(FOCUSABLE)].filter((el) => {
    const r = el.getBoundingClientRect();
    return r.width > 0 && r.height > 0 && getComputedStyle(el).visibility !== 'hidden';
  });
}

function navigate(b: PadBtn) {
  const list = candidates();
  const cur = document.activeElement as HTMLElement | null;
  const inList = cur && list.includes(cur);
  if (b === 'a') {
    if (inList && cur.tagName !== 'INPUT') cur.click();
    else if (!inList) focus(list[0]);
    return;
  }
  if (b === 'b') {
    const close = scope().querySelector<HTMLElement>('.close, .picker-hide');
    if (close) close.click();
    else if (scope() !== document) (scope() as HTMLElement).click();
    return;
  }
  if (!['up', 'down', 'left', 'right'].includes(b)) return;
  if (!inList) return focus(list[0]);
  // range sliders: left/right change the value
  if (cur instanceof HTMLInputElement && cur.type === 'range' && (b === 'left' || b === 'right')) {
    cur.stepUp(b === 'right' ? 1 : -1);
    cur.dispatchEvent(new Event('input', { bubbles: true }));
    return;
  }
  const from = cur.getBoundingClientRect();
  const cx = from.left + from.width / 2;
  const cy = from.top + from.height / 2;
  let best: HTMLElement | null = null;
  let bestScore = Infinity;
  for (const el of list) {
    if (el === cur) continue;
    const r = el.getBoundingClientRect();
    const dx = r.left + r.width / 2 - cx;
    const dy = r.top + r.height / 2 - cy;
    const along = b === 'left' ? -dx : b === 'right' ? dx : b === 'up' ? -dy : dy;
    const across = b === 'left' || b === 'right' ? Math.abs(dy) : Math.abs(dx);
    if (along <= 4) continue;
    const score = along + across * 2.2;
    if (score < bestScore) {
      bestScore = score;
      best = el;
    }
  }
  if (best) focus(best);
}

function focus(el?: HTMLElement) {
  if (!el) return;
  el.focus({ preventScroll: true });
  el.scrollIntoView({ block: 'nearest', inline: 'nearest', behavior: 'smooth' });
}

// ---------- React ----------

/** The connected pad's family, or null when none is connected. */
export function usePad() {
  const [k, setK] = useState(kind);
  useEffect(() => {
    const f = () => setK(kind);
    listeners.add(f);
    return () => {
      listeners.delete(f);
    };
  }, []);
  return k;
}

const hintListeners = new Set<() => void>();
const hintStack: { h: Hint[] }[] = [];
const syncHints = () => {
  hints = hintStack.length ? hintStack[hintStack.length - 1].h : [];
  hintListeners.forEach((f) => f());
};
/** Sets the button hints shown at the bottom of the screen while this component is mounted. */
export function usePadHints(h: Hint[] | null) {
  const key = JSON.stringify(h);
  useEffect(() => {
    if (!h) return;
    const entry = { h };
    hintStack.push(entry);
    syncHints();
    return () => {
      hintStack.splice(hintStack.indexOf(entry), 1);
      syncHints();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [key]);
}
export function useCurrentHints() {
  const [h, setH] = useState(hints);
  useEffect(() => {
    const f = () => setH(hints);
    hintListeners.add(f);
    return () => {
      hintListeners.delete(f);
    };
  }, []);
  return h;
}

/** Runs `h` for pad presses while mounted. Return true from it to stop the default navigation. */
export function usePadHandler(h: Handler, deps: unknown[]) {
  useEffect(() => pushPadHandler(h), deps); // eslint-disable-line react-hooks/exhaustive-deps
}
