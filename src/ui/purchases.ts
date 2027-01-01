// The paid packs (every look of one kind, or every look at once): one-time purchases on the shared payment page
// (pay.o-d.dev). There are no accounts, so the code from the payment page is the proof of purchase.
//
// The way back: the buyer returns to `/#unlock=CODE`. The code is stored first, then taken out of
// the address bar, then checked with the payment site. It stays in `waiting` until the site gives
// a final answer, so a lost connection never loses it. A confirmed code is never asked about again
// and the purchase works offline. The check runs in the browser and can be bypassed: accepted,
// it only protects looks.
import { getLang } from '../i18n';
import { giftPacks, isGift } from './gifts';

/** The payment site; another address (a local copy) for development: VITE_PAY_URL. */
export const PAY_URL = String(import.meta.env.VITE_PAY_URL || 'https://pay.o-d.dev').replace(/\/+$/, '');


/** `all` opens every look that can be earned; `support` the three looks that are only sold. */
export type PackId = 'dice' | 'tables' | 'bowls' | 'coins' | 'gems' | 'stones' | 'all' | 'support';
/** What a pack is called on the payment site and its price there, in US dollars. */
export const PACKS: Record<PackId, { item: string; price: number }> = {
  dice: { item: 'runefall-dice', price: 5 },
  tables: { item: 'runefall-tables', price: 5 },
  bowls: { item: 'runefall-bowls', price: 5 },
  coins: { item: 'runefall-coins', price: 5 },
  gems: { item: 'runefall-gems', price: 5 },
  stones: { item: 'runefall-stones', price: 5 },
  all: { item: 'runefall-all', price: 10 },
  support: { item: 'runefall-support', price: 5 },
};
const PACK_IDS = Object.keys(PACKS) as PackId[];

/**
 * What the live payment site can sell today. False hides every offer of a pack, so nobody is sent
 * to a page that cannot take the money; owners keep theirs, and codes still work. Turn a pack on
 * once its item exists on the payment site.
 */
const ON_SALE: Record<PackId, boolean> = {
  dice: true,
  tables: true,
  bowls: true,
  coins: false,
  gems: false,
  stones: false,
  all: true,
  support: true,
};
/** With a custom VITE_PAY_URL (a local copy of the payment site) everything is on sale. */
export const onSale = (pack: PackId) => ON_SALE[pack] || !!import.meta.env.VITE_PAY_URL;
export const packsOnSale = () => PACK_IDS.some(onSale);

/** The packs of one kind each; `all` holds what they hold. */
export const SINGLE_PACKS = ['tables', 'dice', 'bowls', 'coins', 'gems', 'stones'] as const satisfies readonly PackId[];
/**
 * Whether the pack with every earnable look is a fair offer next to the single ones. `closed`: the
 * single packs that still have something to open here. It is, when the missing ones would cost more
 * one by one, or when one of them cannot be bought alone.
 */
export const allWorthIt = (closed: readonly PackId[]) =>
  closed.some((p) => !onSale(p)) || closed.reduce((sum, p) => sum + PACKS[p].price, 0) > PACKS.all.price;
const packOfItem = (item: unknown) => PACK_IDS.find((p) => PACKS[p].item === item);

export const packUrl = (pack: PackId) => `${PAY_URL}/?${new URLSearchParams({ item: PACKS[pack].item, lang: getLang() })}`;
/** A tip opens nothing in the game. */
export const tipUrl = () => `${PAY_URL}/?${new URLSearchParams({ project: 'runefall', lang: getLang() })}`;

// ---------- storage ----------

export const PURCHASES_KEY = 'rf-purchases';

export interface Purchases {
  /** The code that opened each pack. */
  owned: Partial<Record<PackId, string>>;
  /** Codes without a final answer yet: offline, a server error, or a bank still confirming. */
  waiting: string[];
}

const CODE = /^cs_(test|live)_\w{1,200}$/;
export const isCode = (v: unknown): v is string => typeof v === 'string' && (CODE.test(v) || isGift(v));

/** Reads a stored value; anything unreadable is left out. */
export function parsePurchases(raw: string | null | undefined): Purchases {
  const out: Purchases = { owned: {}, waiting: [] };
  try {
    const o = JSON.parse(raw ?? '') as { owned?: Record<string, unknown>; waiting?: unknown } | null;
    for (const p of PACK_IDS) {
      const c = o?.owned?.[p];
      if (isCode(c)) out.owned[p] = c;
    }
    if (Array.isArray(o?.waiting)) out.waiting = [...new Set(o.waiting.filter(isCode))];
  } catch {
    /* nothing stored, or not ours */
  }
  return out;
}

/**
 * Purchases of this device joined with those of an imported save: neither can remove the other's.
 * Returns undefined when there is nothing to store.
 */
export function mergePurchases(device: string | undefined, imported: string | undefined): string | undefined {
  const a = parsePurchases(device);
  const b = parsePurchases(imported);
  const owned = { ...b.owned, ...a.owned };
  const done = Object.values(owned);
  const waiting = [...new Set([...a.waiting, ...b.waiting])].filter((c) => !done.includes(c));
  return done.length || waiting.length ? JSON.stringify({ owned, waiting }) : undefined;
}

/** Used only when the browser refuses to store: the purchase then lives for this visit. */
let memory: string | null = null;

export function loadPurchases(): Purchases {
  if (memory !== null) return parsePurchases(memory);
  try {
    return parsePurchases(localStorage.getItem(PURCHASES_KEY));
  } catch {
    return parsePurchases(null);
  }
}

const listeners = new Set<() => void>();
/** Called after every change of the purchases, also one made in another tab. Returns unsubscribe. */
export function onPurchases(f: () => void) {
  listeners.add(f);
  return () => {
    listeners.delete(f);
  };
}

function update(f: (p: Purchases) => void) {
  const p = loadPurchases();
  f(p);
  const raw = JSON.stringify(p);
  try {
    localStorage.setItem(PURCHASES_KEY, raw);
    memory = null;
  } catch {
    memory = raw;
  }
  listeners.forEach((l) => l());
}

/** False when the browser refused to store the purchases: the player has to keep the code. */
export const isStored = () => memory === null;

/** True when the pack itself, or the one with every earnable look, was bought. */
export const ownsPack = (pack: PackId) => {
  const { owned } = loadPurchases();
  return !!(owned[pack] || (pack !== 'support' && owned.all));
};
/** What a code has already opened here. */
export function openedBy(code: string): Extract<Outcome, { status: 'paid' }> | undefined {
  const { owned } = loadPurchases();
  const packs = PACK_IDS.filter((p) => owned[p] === code);
  return packs.length ? { status: 'paid', packs } : undefined;
}

const keep = (code: string) => {
  if (!loadPurchases().waiting.includes(code)) update((p) => p.waiting.push(code));
};
/** Drops a code that has no answer yet (the player gave up on it, or it is wrong). */
export const forgetCode = (code: string) => {
  if (loadPurchases().waiting.includes(code)) update((p) => (p.waiting = p.waiting.filter((c) => c !== code)));
};

// ---------- checking a code ----------

export type Outcome =
  | { status: 'paid'; packs: PackId[] }
  /** The bank is still confirming. */
  | { status: 'pending' }
  /** No such purchase. */
  | { status: 'wrong' }
  /** A real purchase, but not of a Runefall pack. */
  | { status: 'other' }
  /** The payment site or its bank connection is down. */
  | { status: 'error' }
  | { status: 'offline' };

const TIMEOUT_MS = 15_000;

async function ask(code: string): Promise<Outcome> {
  if (isGift(code)) {
    try {
      const packs = await giftPacks(code);
      return packs ? { status: 'paid', packs } : { status: 'wrong' };
    } catch {
      return { status: 'error' }; // no crypto outside https
    }
  }
  const stop = new AbortController();
  const timer = setTimeout(() => stop.abort(), TIMEOUT_MS);
  try {
    let res: Response;
    try {
      res = await fetch(`${PAY_URL}/api/purchase?${new URLSearchParams({ code })}`, { signal: stop.signal, cache: 'no-store', referrerPolicy: 'no-referrer' });
    } catch {
      return { status: 'offline' };
    }
    const body = (await res.json().catch(() => null)) as { status?: unknown; item?: unknown } | null;
    // a 404 page without this body is a broken site, not a verdict on the code
    if (res.status === 404 && body?.status === 'not_found') return { status: 'wrong' };
    if (!res.ok || (body?.status !== 'paid' && body?.status !== 'pending')) return { status: 'error' };
    const pack = packOfItem(body.item);
    if (!pack) return { status: 'other' };
    return body.status === 'paid' ? { status: 'paid', packs: [pack] } : { status: 'pending' };
  } finally {
    clearTimeout(timer);
  }
}

const running = new Map<string, Promise<Outcome>>();

/** Checks a code and stores what came of it. Never throws; one request at a time per code. */
export function redeem(input: string): Promise<Outcome> {
  const code = extractPurchaseCode(input);
  if (!isCode(code)) return Promise.resolve({ status: 'wrong' });
  const opened = openedBy(code);
  if (opened) return Promise.resolve(opened);
  let job = running.get(code);
  if (!job) {
    keep(code);
    job = ask(code)
      .then((r) => {
        if (r.status === 'paid')
          update((p) => {
            // a second code for the same pack changes nothing: the first one stays the proof
            for (const pack of r.packs) p.owned[pack] ??= code;
            p.waiting = p.waiting.filter((c) => c !== code);
          });
        else if (r.status === 'wrong' || r.status === 'other') forgetCode(code);
        return r;
      })
      .finally(() => running.delete(code));
    running.set(code, job);
  }
  return job;
}

/** Takes a pasted code, or a whole `…#unlock=CODE` link. */
export function extractPurchaseCode(input: string): string {
  const s = input.replace(/\s/g, '');
  const code = /#unlock=([^&]*)/.exec(s)?.[1] ?? s;
  // gift codes may be typed by hand: any case, any dash
  const typed = code.toLowerCase().replace(/[‐-―−]/g, '-');
  return isGift(typed) ? typed : code;
}

// ---------- the way back from the payment page ----------

/** True while the address carries a code. */
export const hasUnlockHash = () => typeof location !== 'undefined' && location.hash.startsWith('#unlock=');

let arrived: string | null = null;
const arrivals = new Set<() => void>();
/** The code the player just came back with, until the window about it is closed. */
export const arrivedCode = () => arrived;
export const closeArrival = () => {
  arrived = null;
  arrivals.forEach((f) => f());
};
export function onArrival(f: () => void) {
  arrivals.add(f);
  return () => {
    arrivals.delete(f);
  };
}

/** Moves a code from the address bar into storage; the rest of the address (?join=, ?import=) stays. */
function takeHash() {
  if (!hasUnlockHash()) return;
  const code = extractPurchaseCode(location.hash);
  if (isCode(code) && !openedBy(code)) keep(code);
  // the state marks our Back entries (./back): keep it
  history.replaceState(history.state, '', location.pathname + location.search);
  arrived = code;
  arrivals.forEach((f) => f());
}

const openings = new Set<(pack: PackId) => void>();
/** A pack opened with no window telling the player so (a code that had been waiting). */
export function onPackOpened(f: (pack: PackId) => void) {
  openings.add(f);
  return () => {
    openings.delete(f);
  };
}
export const announcePack = (pack: PackId) => openings.forEach((f) => f(pack));

/** Asks again about every waiting code, quietly; the open window looks after its own. */
export async function retryWaiting() {
  for (const code of loadPurchases().waiting) {
    if (code === arrived || running.has(code)) continue;
    const r = await redeem(code);
    if (r.status === 'paid') r.packs.forEach(announcePack);
    if (r.status === 'offline') return;
  }
}

/** Call once on startup, before the app draws. */
export function startPurchases() {
  takeHash();
  window.addEventListener('hashchange', takeHash);
  window.addEventListener('online', () => void retryWaiting());
  // bought or restored in another tab: that tab tells the player, this one just opens the looks
  window.addEventListener('storage', (e) => {
    if (e.key === PURCHASES_KEY || e.key === null) listeners.forEach((l) => l());
  });
  // after the first screen is up, so its notices have someone to show them
  setTimeout(() => void retryWaiting(), 3000);
}
