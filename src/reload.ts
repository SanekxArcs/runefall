// Reloading the page after a deploy: a stale tab may ask for code chunks the new deploy no
// longer has. One automatic reload fetches the fresh build; a guard stops reload loops.

const KEY = 'rf-chunk-reload';
/** A second automatic reload within this window means reloading doesn't help: stop. */
const WINDOW_MS = 60_000;

let reloading = false;

/** True while the app is reloading itself (not the player leaving): a running game is not forfeited. */
export const isAppReloading = () => reloading;

/** Flags the coming page unload as the app's own doing (pagehide then records no forfeit). */
export function markAppReload() {
  reloading = true;
}

/** Reloads the page on the app's own initiative. */
export function appReload() {
  markAppReload();
  location.reload();
}

/** Opens `url` in place of the app on its own initiative (e.g. restarting after an import). */
export function appNavigate(url: string) {
  markAppReload();
  location.replace(url);
}

/** Reloads once when a lazily loaded chunk fails; returns false when it already tried recently. */
export function reloadAfterChunkError(): boolean {
  let last = 0;
  try {
    last = Number(sessionStorage.getItem(KEY)) || 0;
  } catch {
    /* storage blocked: still reload once per page load */
  }
  if (Date.now() - last < WINDOW_MS) return false;
  try {
    sessionStorage.setItem(KEY, String(Date.now()));
  } catch {
    /* ignore */
  }
  appReload();
  return true;
}

/** Vite fires this when a dynamic import (e.g. the 3D board) fails to load. */
export function watchChunkErrors() {
  window.addEventListener('vite:preloadError', (e) => {
    // reloading: keep the error from reaching the app; otherwise let the error boundary show it
    if (reloadAfterChunkError()) e.preventDefault();
  });
}
