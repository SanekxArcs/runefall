import { useLayoutEffect } from 'react';

// A double tap on "next" must not also press what the next screen shows in the same place.

/** How long a new screen ignores taps. */
export const SETTLE = 350;

/** Ignores every tap, click and Enter press for a moment. */
export function swallowTaps(ms = SETTLE): () => void {
  const eat = (e: Event) => {
    e.preventDefault();
    e.stopImmediatePropagation();
  };
  const off = () => {
    clearTimeout(id);
    window.removeEventListener('click', eat, true);
  };
  const id = setTimeout(off, ms);
  window.addEventListener('click', eat, true);
  return off;
}

/** The screen ignores taps for a moment after it appears, and again whenever `key` changes. */
export function useSettle(key?: unknown) {
  useLayoutEffect(() => swallowTaps(), [key]);
}
