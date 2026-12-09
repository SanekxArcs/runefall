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
 * all positions first, then writes, so it costs one layout per render at most.
 */
export function useFlip(ref: RefObject<HTMLElement>, duration = 220) {
  const tops = useRef(new WeakMap<Element, number>());
  const anims = useRef(new WeakMap<Element, Animation>());
  useLayoutEffect(() => {
    const box = ref.current;
    if (!box) return;
    const kids = Array.from(box.children) as HTMLElement[];
    if (reducedMotion()) {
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
