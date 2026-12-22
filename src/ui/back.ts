import { useEffect, useRef } from 'react';
import { hasUnlockHash } from './purchases';

// The phone's Back button (and Back in any browser). The app is one page, so Back would close it.
// A few spare history entries sit on top of the real one; each press uses one up and we decide
// what it means: close the top dialog, go one screen back, ask before leaving a game or the app.
//
// Chrome skips entries that were added without a touch on the page, so they are added on touch
// and key presses, several at once: presses in a row then all reach us.

const KEY = 'rfBack';
const DEPTH = 5;

const layers: { close: () => void }[] = [];
let root: () => void = () => {};
let depth = 0;
/** The exit dialog is open: no new entries, so the next Back really leaves. */
let held = false;
/** Our own history.go is on its way: what to do once it lands. */
let landing: (() => void) | null = null;

const current = () => Number((history.state as Record<string, unknown> | null)?.[KEY]) || 0;

function arm() {
  if (held || landing) return;
  for (let d = current(); d < DEPTH; ) history.pushState({ ...history.state, [KEY]: ++d }, '');
  depth = current();
}

function toBase(then: () => void) {
  const d = current();
  if (!d) return then();
  landing = then;
  history.go(-d);
}

/** Starts listening; `onBack` handles a press that no open layer took. */
export function startBack(onBack: () => void) {
  root = onBack;
  depth = current();
  const onPop = () => {
    // a purchase link opened over a running game adds an entry of its own: that is not Back.
    // Count it as one more of ours (./purchases then clears the address)
    if (hasUnlockHash()) {
      history.replaceState({ ...history.state, [KEY]: ++depth }, '');
      return;
    }
    const d = current();
    const wentBack = d < depth;
    depth = d;
    if (landing) {
      const f = landing;
      landing = null;
      f();
      return;
    }
    if (!wentBack) return;
    const top = layers[layers.length - 1];
    if (top) top.close();
    else root();
  };
  window.addEventListener('popstate', onPop);
  window.addEventListener('pointerdown', arm, true);
  window.addEventListener('click', arm, true);
  window.addEventListener('keydown', arm, true);
  return () => {
    window.removeEventListener('popstate', onPop);
    window.removeEventListener('pointerdown', arm, true);
    window.removeEventListener('click', arm, true);
    window.removeEventListener('keydown', arm, true);
  };
}

/** While mounted (and `close` is given), Back calls `close` instead of reaching the screen below. */
export function useBack(close: (() => void) | null) {
  const f = useRef(close);
  f.current = close;
  const on = !!close;
  useEffect(() => {
    if (!on) return;
    const layer = { close: () => f.current?.() };
    layers.push(layer);
    return () => {
      layers.splice(layers.indexOf(layer), 1);
    };
  }, [on]);
}

/** Opened from the home screen, not in a browser tab. */
export const isInstalled = () =>
  matchMedia('(display-mode: standalone), (display-mode: fullscreen), (display-mode: minimal-ui)').matches ||
  (navigator as Navigator & { standalone?: boolean }).standalone === true;

/** The exit dialog is up: from now on the system's own Back closes the app. */
export function holdBack() {
  held = true;
  toBase(() => {});
}
/** The player stays: Back is ours again. */
export function releaseBack() {
  held = false;
  arm();
}
/** In a browser tab: go to the page that was open before the game. */
export function leavePage() {
  toBase(() => history.back());
}
