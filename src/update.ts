import { appReload } from './reload';

// Updates of the installed app. The service worker takes a new build over at once, but a page
// that is already open keeps running the old code, and an installed app has no reload button.
// So the app looks for a new build whenever it comes to the front, and restarts itself as soon as
// nothing is going on: never during a game, in a dialog or while someone is typing.

declare const __BUILD__: { version: string; commit: string; date: string };
export const BUILD = __BUILD__;

const CHECK_GAP = 60_000;
const CHECK_EVERY = 30 * 60_000;

let idle = false;
/** Whether the app may restart itself right now (the main menu). */
export const setUpdateIdle = (v: boolean) => {
  idle = v;
};

/** The main menu is up, maybe with a window over it. */
export const inMenu = () => idle;
/** Nothing is going on: the app may restart itself. */
export const canRestart = () => !busy();
const busy = () => !idle || !!document.querySelector('[aria-modal="true"]') || document.activeElement instanceof HTMLInputElement;

export function startUpdates() {
  if (!import.meta.env.PROD || !('serviceWorker' in navigator)) return;
  const sw = navigator.serviceWorker;
  // the very first install also takes control of the page: nothing to restart for then
  let had = !!sw.controller;
  let waiting = false;
  sw.addEventListener('controllerchange', () => {
    if (!had) {
      had = true;
      return;
    }
    if (waiting) return;
    waiting = true;
    const tryNow = () => {
      if (busy()) return;
      clearInterval(timer);
      appReload();
    };
    const timer = setInterval(tryNow, 1500);
    tryNow();
  });
  sw.register('/sw.js', { scope: '/' }).then(
    (reg) => {
      let last = Date.now();
      const check = () => {
        if (document.hidden || !navigator.onLine || Date.now() - last < CHECK_GAP) return;
        last = Date.now();
        reg.update().catch(() => undefined);
      };
      document.addEventListener('visibilitychange', check);
      window.addEventListener('online', check);
      setInterval(check, CHECK_EVERY);
    },
    () => undefined,
  );
}

const entryOf = (html: string) => /src="(\/assets\/[^"]+\.js)"/.exec(html)?.[1];

/** Asks the server, past every cache, whether this page runs the newest build. */
export async function checkBuild(): Promise<'latest' | 'new' | 'offline'> {
  try {
    const res = await fetch(`/index.html?fresh=${Date.now()}`, { cache: 'no-store' });
    if (!res.ok) return 'offline';
    const entry = entryOf(await res.text());
    const mine = [...document.scripts].some((s) => entry && s.src.endsWith(entry));
    return mine ? 'latest' : 'new';
  } catch {
    return 'offline';
  }
}

/**
 * Throws away the stored copy of the game's files and loads them again. Progress and settings
 * live in localStorage and stay. Call it only after checkBuild() reached the server.
 */
export async function reinstall() {
  try {
    const regs = (await navigator.serviceWorker?.getRegistrations()) ?? [];
    await Promise.all(regs.map((r) => r.unregister()));
    const keys = await caches.keys();
    await Promise.all(keys.filter((k) => k.includes('precache')).map((k) => caches.delete(k)));
  } catch {
    /* no service worker or no caches here: a plain reload is enough */
  }
  appReload();
}
