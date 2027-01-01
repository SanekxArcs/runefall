import { ReactNode, RefObject, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';

// UI motion helpers: screen changes through the View Transitions API, labels that cross-fade
// when their text changes, and FLIP for panels whose items move. All of them turn into instant
// swaps with reduced motion, and none of them holds up input: a tap during a view transition
// ends it and reaches the new screen (see below), and animated elements stay clickable.

const reduceQuery = typeof matchMedia === 'function' ? matchMedia('(prefers-reduced-motion: reduce)') : null;
/** The player (or the OS) asked for less motion: swap instantly. */
export const reducedMotion = () => !!reduceQuery?.matches;

/** Short and a little heavy at the end, like a dropped rune stone. Mirrors --ease-rune in styles.css. */
export const EASE_RUNE = 'cubic-bezier(0.2, 0.8, 0.25, 1)';

// the element the player last tapped or clicked: the card around it morphs into the next screen
let lastTap: { el: Element; at: number } | null = null;
if (typeof window !== 'undefined')
  window.addEventListener(
    'click',
    (e) => {
      if (e.target instanceof Element) lastTap = { el: e.target, at: performance.now() };
    },
    { capture: true, passive: true },
  );

/**
 * While a view transition runs, the browser hit-tests every tap to <html> (the old screen's
 * snapshot covers the page), so a quick second tap would be lost. Instead the tap ends the
 * transition at once and is handed to whatever sits under the finger on the new screen.
 */
let running: ViewTransition | null = null;
/** The transition a tap just cut short; its click (aimed at <html> too) is forwarded. */
let cut: { vt: ViewTransition; at: number } | null = null;
if (typeof window !== 'undefined') {
  window.addEventListener(
    'pointerdown',
    (e) => {
      if (!running || e.target !== document.documentElement) return;
      cut = { vt: running, at: performance.now() };
      running.skipTransition();
    },
    { capture: true, passive: true },
  );
  window.addEventListener(
    'click',
    (e) => {
      if (e.target !== document.documentElement || !e.isTrusted) return;
      const vt = running ?? (cut && performance.now() - cut.at < 1000 ? cut.vt : null);
      cut = null;
      if (!vt) return;
      const { clientX: x, clientY: y } = e;
      vt.skipTransition();
      void vt.finished
        .catch(() => {})
        .then(() => {
          const el = document.elementFromPoint(x, y);
          if (el instanceof HTMLElement && el !== document.documentElement) el.click();
        });
    },
    { capture: true },
  );
}

/** Screens with a live 3D canvas: snapshotting WebGL each transition is costly and can flicker. */
const hasLiveCanvas = () => !!document.querySelector('.scene-host canvas');

/**
 * Runs a screen change (menu → Saga → foe intro → game, back to the menu, closing a dialog) as a
 * view transition when the browser has them: the old screen fades out over the new one, which
 * plays its own enter animation, and the card the player tapped morphs into the next screen's
 * card (the element marked data-vt-hero). Falls back to a plain update without VT support, with
 * reduced motion, in a hidden tab, or while a 3D table or coin is on screen.
 */
export function navigate(update: () => void) {
  const doc = document as Document & { startViewTransition?: Document['startViewTransition'] };
  if (typeof doc.startViewTransition !== 'function' || reducedMotion() || document.hidden || hasLiveCanvas()) {
    update();
    return;
  }
  const tap = lastTap && performance.now() - lastTap.at < 800 ? lastTap.el : null;
  lastTap = null;
  const from = tap?.closest<HTMLElement>('.menu-card, .over-card') ?? null;
  // a hero already on screen (the foe intro card) morphs on its own
  const hero = from && !from.matches('[data-vt-hero]') && !document.querySelector('[data-vt-hero]') ? from : null;
  if (hero) hero.style.viewTransitionName = 'vt-hero';
  try {
    const vt = doc.startViewTransition(() => {
      // the name moves to the new screen's hero; two at once would cancel the transition
      if (hero) hero.style.viewTransitionName = '';
      flushSync(update);
    });
    running = vt;
    // a skipped transition (e.g. another one started) is not an error
    vt.ready.catch(() => {});
    void vt.finished
      .catch(() => {})
      .then(() => {
        if (running === vt) running = null;
      });
  } catch {
    if (hero) hero.style.viewTransitionName = '';
    update();
  }
}

/** navigate() as a callback wrapper: `onClick={nav(() => setMode('saga'))}`. */
export const nav =
  <A extends unknown[]>(f: (...a: A) => void) =>
  (...a: A) =>
    navigate(() => f(...a));

/**
 * Text (or a small node) that cross-fades when its key changes: the new label rises in while the
 * old one, frozen as it was, rises out on top of it. The box takes the new label's size at once,
 * so nothing waits for the animation; with reduced motion the old label is simply dropped.
 */
export function Morph({ k, children, className = '' }: { k: string; children: ReactNode; className?: string }) {
  // the label as last shown, frozen for the exit layer when the key changes
  const shown = useRef<ReactNode>(children);
  const [curK, setCurK] = useState(k);
  const [out, setOut] = useState<{ k: string; node: ReactNode } | null>(null);
  if (curK !== k) {
    // derived state, set during render: React re-renders right away without painting the old one
    setCurK(k);
    setOut(reducedMotion() ? null : { k: curK, node: shown.current });
  }
  useLayoutEffect(() => {
    shown.current = children;
  });
  // never leave the old label behind (animationend does not fire in a hidden tab)
  useEffect(() => {
    if (!out) return;
    const id = setTimeout(() => setOut(null), 400);
    return () => clearTimeout(id);
  }, [out]);
  return (
    <span className={`morph ${className}`}>
      <span className="morph-in" key={k}>
        {children}
      </span>
      {out && (
        <span
          className="morph-out"
          key={`out:${out.k}`}
          aria-hidden="true"
          onAnimationEnd={(e) => {
            if (e.target === e.currentTarget) setOut(null);
          }}
        >
          {out.node}
        </span>
      )}
    </span>
  );
}

/**
 * FLIP for the direct children of a panel: after each render, an item that moved (because a hint
 * appeared above it, a title got a second line, or the panel grew) glides from where it was to
 * where it is now, with transform only. New items are left to their CSS enter animation. Reads
 * all positions first, then writes, so it costs one layout per render at most. `on` is false while
 * the panel itself is still on its way in: the places measured then are not where the items live.
 */
export function useFlip(ref: RefObject<HTMLElement>, on = true, duration = 220) {
  const tops = useRef(new WeakMap<Element, number>());
  const anims = useRef(new WeakMap<Element, Animation>());
  useLayoutEffect(() => {
    const box = ref.current;
    if (!box) return;
    const kids = Array.from(box.children) as HTMLElement[];
    if (!on || reducedMotion()) {
      for (const el of kids) tops.current.delete(el);
      return;
    }
    // where each item shows right now: its old layout spot plus any glide still running
    const was = kids.map((el) => {
      const top = tops.current.get(el);
      if (top === undefined) return undefined;
      const a = anims.current.get(el);
      if (!a || a.playState !== 'running') return top;
      const m = getComputedStyle(el).transform;
      const dy = m && m !== 'none' ? new DOMMatrixReadOnly(m).m42 : 0;
      a.cancel();
      anims.current.delete(el);
      return top + dy;
    });
    const now = kids.map((el) => el.getBoundingClientRect().top);
    kids.forEach((el, i) => {
      tops.current.set(el, now[i]);
      const from = was[i];
      if (from === undefined) return;
      const dy = from - now[i];
      if (Math.abs(dy) < 1 || Math.abs(dy) > 400) return;
      const a = el.animate([{ transform: `translateY(${dy}px)` }, { transform: 'translateY(0)' }], {
        duration,
        easing: EASE_RUNE,
        composite: 'add',
      });
      anims.current.set(el, a);
    });
  });
}

/**
 * Exit animation for a panel React is about to remove: once it is gone, an inert copy of it takes
 * its place for a moment and plays `.leaving` (feel.css). The real element is already out of the
 * page, so nothing waits for the animation. Skipped while a view transition fades the old screen.
 */
export function useExit(ref: RefObject<HTMLElement>, ms = 240) {
  useLayoutEffect(() => {
    const el = ref.current;
    const parent = el?.parentElement;
    if (!el || !parent) return;
    return () => {
      const top = el.scrollTop;
      // after this commit: React has removed the element by then (or kept it: then do nothing)
      queueMicrotask(() => {
        if (el.isConnected || !parent.isConnected || reducedMotion() || document.hidden || running) return;
        const ghost = el.cloneNode(true) as HTMLElement;
        for (const n of [ghost, ...ghost.querySelectorAll<HTMLElement>('[id], [role], [aria-live]')])
          for (const a of ['id', 'role', 'aria-modal', 'aria-live', 'data-vt-hero']) n.removeAttribute(a);
        ghost.classList.add('leaving');
        ghost.setAttribute('aria-hidden', 'true');
        ghost.setAttribute('inert', '');
        parent.appendChild(ghost);
        ghost.scrollTop = top;
        setTimeout(() => ghost.remove(), ms);
      });
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}

/**
 * Bottom sheets on phones follow the finger: drag the grip (any `[data-grip]` inside) down to
 * close, let go early and the sheet springs back. Uses the `translate` property, so it adds up
 * with the sheet's own transform animations.
 */
export function useSheetDrag(ref: RefObject<HTMLElement>, onClose: () => void) {
  const close = useRef(onClose);
  close.current = onClose;
  useEffect(() => {
    const el = ref.current;
    if (!el) return;
    let from: { id: number; y: number; t: number } | null = null;
    let dy = 0;
    const down = (e: PointerEvent) => {
      if (from || !(e.target as Element).closest('[data-grip]') || (e.target as Element).closest('button, a, input')) return;
      if (!matchMedia('(max-width: 720px)').matches) return;
      from = { id: e.pointerId, y: e.clientY, t: performance.now() };
      dy = 0;
      try {
        el.setPointerCapture(e.pointerId);
      } catch {
        /* pointer already gone */
      }
    };
    const move = (e: PointerEvent) => {
      if (!from || e.pointerId !== from.id) return;
      const d = e.clientY - from.y;
      // pulling up gives a little, like a stop
      dy = d > 0 ? d : d / 6;
      el.style.translate = `0 ${dy}px`;
    };
    const up = (e: PointerEvent) => {
      if (!from || e.pointerId !== from.id) return;
      const speed = dy / Math.max(1, performance.now() - from.t);
      from = null;
      if (e.type === 'pointerup' && (dy > 110 || (dy > 24 && speed > 0.5))) {
        close.current();
        return;
      }
      if (!reducedMotion()) el.animate([{ translate: `0 ${dy}px` }, { translate: '0 0' }], { duration: 260, easing: EASE_RUNE });
      el.style.translate = '';
    };
    el.addEventListener('pointerdown', down);
    el.addEventListener('pointermove', move);
    el.addEventListener('pointerup', up);
    el.addEventListener('pointercancel', up);
    return () => {
      el.removeEventListener('pointerdown', down);
      el.removeEventListener('pointermove', move);
      el.removeEventListener('pointerup', up);
      el.removeEventListener('pointercancel', up);
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
}

/**
 * A number that just changed: the difference floats up next to it ("−3"), hits landing in a row
 * add up in one float, and a loss of health knocks the player's plate.
 */
export function Delta({ value, knock = false }: { value: number; knock?: boolean }) {
  const el = useRef<HTMLSpanElement>(null);
  const prev = useRef(value);
  const [f, setF] = useState<{ n: number; id: number; at: number } | null>(null);
  useEffect(() => {
    const d = value - prev.current;
    prev.current = value;
    if (!d) return;
    const now = performance.now();
    setF((old) => (old && now - old.at < 650 && Math.sign(old.n) === Math.sign(d) ? { ...old, n: old.n + d, at: now } : { n: d, id: now, at: now }));
    if (knock && d < 0 && !reducedMotion())
      el.current?.closest('.plate')?.animate(
        [{ translate: '0' }, { translate: '-5px 1px' }, { translate: '4px -1px' }, { translate: '-2px' }, { translate: '0' }],
        { duration: 260, easing: 'ease-out' },
      );
  }, [value, knock]);
  useEffect(() => {
    if (!f) return;
    const t = setTimeout(() => setF(null), 1100);
    return () => clearTimeout(t);
  }, [f]);
  return (
    <span className="delta" ref={el} aria-hidden>
      {f && (
        <b key={f.id} className={f.n < 0 ? 'down' : 'up'}>
          {f.n < 0 ? '−' : '+'}
          {Math.abs(f.n)}
        </b>
      )}
    </span>
  );
}

/** A copy of `from` flies to `to` and shrinks into it (a picked rune going to its slot). */
export function flyTo(from: Element | null | undefined, to: Element | null | undefined) {
  if (!from || !to || reducedMotion()) return;
  const a = from.getBoundingClientRect();
  const b = to.getBoundingClientRect();
  if (!a.width || !b.width) return;
  const g = from.cloneNode(true) as HTMLElement;
  const cs = getComputedStyle(from);
  g.setAttribute('aria-hidden', 'true');
  Object.assign(g.style, {
    position: 'fixed',
    left: `${a.left}px`,
    top: `${a.top}px`,
    width: `${a.width}px`,
    height: `${a.height}px`,
    margin: '0',
    zIndex: '90',
    pointerEvents: 'none',
    color: cs.color,
    font: cs.font,
    textAlign: 'center',
  });
  document.body.appendChild(g);
  const dx = b.left + b.width / 2 - a.left - a.width / 2;
  const dy = b.top + b.height / 2 - a.top - a.height / 2;
  const anim = g.animate(
    [
      { transform: 'none', opacity: 1 },
      { transform: `translate(${dx * 0.35}px, ${dy * 0.35 - 46}px) scale(1.9)`, opacity: 1, offset: 0.4 },
      { transform: `translate(${dx}px, ${dy}px) scale(1)`, opacity: 0.2 },
    ],
    { duration: 380, easing: EASE_RUNE },
  );
  anim.onfinish = anim.oncancel = () => g.remove();
}
