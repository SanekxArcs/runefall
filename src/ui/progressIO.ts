// Moving saved progress between devices or browsers (an iOS home-screen app keeps its own
// storage, apart from Safari). Every saved game key goes into one versioned JSON, deflated when
// the browser can do it cheaply, then base64url-encoded into a code string:
//   'RF1z' + base64url(deflate(json))  or  'RF1p' + base64url(utf-8 json)
import { Key, t } from '../i18n';
import { STATS_KEY } from './stats';
import { ACH_KEY } from './achievements';
import { PURCHASES_KEY, mergePurchases } from './purchases';

export const IO_VERSION = 1;
const MAGIC = 'RF' + IO_VERSION;
/** Decoded JSON larger than this is not ours (all real saves are a few kB). */
const MAX_JSON = 512 * 1024;

export interface ProgressPayload {
  app: 'runefall';
  v: number;
  /** When it was exported (ISO). */
  at: string;
  data: Record<string, string>;
}

/** Keys that belong in an export: anything the game saves, minus per-session scratch keys. */
export function isGameKey(k: string): boolean {
  if (!k.startsWith('rf-') && !k.startsWith('runefall-')) return false;
  // the language, the graphics and the battery sign belong to the device; rf-sync is the tie to the account (src/sync)
  if (k === 'rf-lang' || k === 'rf-gfx' || k === 'rf-battery' || k === 'rf-sync' || k === 'rf-chunk-reload' || k.startsWith('runefall-duel-')) return false;
  return true;
}

/** A code that cannot be imported; `message` is the reason in the current language. */
export class ImportError extends Error {
  constructor(public readonly key: Key) {
    super(t(key));
  }
}

// ---------- base64url ----------

export function toB64url(bytes: Uint8Array): string {
  let s = '';
  for (let i = 0; i < bytes.length; i += 0x8000) s += String.fromCharCode(...bytes.subarray(i, i + 0x8000));
  return btoa(s).replace(/\+/g, '-').replace(/\//g, '_').replace(/=+$/, '');
}

export function fromB64url(s: string): Uint8Array {
  if (!/^[A-Za-z0-9_-]*$/.test(s) || s.length % 4 === 1) throw new ImportError('io.err.corrupt');
  const b = atob(s.replace(/-/g, '+').replace(/_/g, '/') + '==='.slice((s.length + 3) % 4));
  const out = new Uint8Array(b.length);
  for (let i = 0; i < b.length; i++) out[i] = b.charCodeAt(i);
  return out;
}

// ---------- deflate (optional) ----------

const canZip = () => typeof CompressionStream === 'function' && typeof DecompressionStream === 'function';

async function pipe(bytes: Uint8Array, stream: { readable: ReadableStream<Uint8Array>; writable: WritableStream<Uint8Array> }, limit = Infinity) {
  const w = stream.writable.getWriter();
  void w.write(bytes).catch(() => undefined);
  void w.close().catch(() => undefined);
  const r = stream.readable.getReader();
  const parts: Uint8Array[] = [];
  let n = 0;
  for (;;) {
    const { done, value } = await r.read();
    if (done) break;
    parts.push(value);
    n += value.length;
    if (n > limit) {
      void r.cancel().catch(() => undefined);
      throw new ImportError('io.err.tooLong');
    }
  }
  const out = new Uint8Array(n);
  let o = 0;
  for (const p of parts) {
    out.set(p, o);
    o += p.length;
  }
  return out;
}

// ---------- pack / unpack ----------

/** Game keys from a storage (localStorage by default). Unreadable storage gives nothing. */
export function collectKeys(store: Pick<Storage, 'length' | 'key' | 'getItem'> = localStorage): Record<string, string> {
  const data: Record<string, string> = {};
  try {
    for (let i = 0; i < store.length; i++) {
      const k = store.key(i);
      if (!k || !isGameKey(k)) continue;
      const v = store.getItem(k);
      if (v !== null) data[k] = v;
    }
  } catch {
    /* private mode etc. */
  }
  return data;
}

/** Packs saved values into a code string. */
export async function packProgress(data: Record<string, string>, at = new Date().toISOString()): Promise<string> {
  const payload: ProgressPayload = { app: 'runefall', v: IO_VERSION, at, data };
  const raw = new TextEncoder().encode(JSON.stringify(payload));
  const plain = MAGIC + 'p' + toB64url(raw);
  if (!canZip()) return plain;
  try {
    const zipped = MAGIC + 'z' + toB64url(await pipe(raw, new CompressionStream('deflate')));
    return zipped.length < plain.length ? zipped : plain;
  } catch {
    return plain;
  }
}

/** Takes a pasted code (or a whole `?import=` link) and returns the bare code. */
export function extractCode(input: string): string {
  const t = input.trim();
  if (/^https?:\/\//i.test(t)) {
    try {
      const c = new URL(t).searchParams.get('import');
      if (c) return c.replace(/\s/g, '');
    } catch {
      /* not a link after all */
    }
  }
  return t.replace(/\s/g, '');
}

/** Checks the shape: our app, a known version, string values under game keys only. */
export function validatePayload(o: unknown): ProgressPayload {
  if (!o || typeof o !== 'object' || Array.isArray(o)) throw new ImportError('io.err.notProgress');
  const p = o as Record<string, unknown>;
  if (p.app !== 'runefall') throw new ImportError('io.err.notProgress');
  if (typeof p.v !== 'number' || p.v > IO_VERSION || p.v < 1) throw new ImportError('io.err.newer');
  const d = p.data;
  if (!d || typeof d !== 'object' || Array.isArray(d)) throw new ImportError('io.err.corrupt');
  const data: Record<string, string> = {};
  for (const [k, v] of Object.entries(d as Record<string, unknown>)) {
    if (typeof v !== 'string' || !isGameKey(k)) throw new ImportError('io.err.corrupt');
    data[k] = v;
  }
  if (!Object.keys(data).length) throw new ImportError('io.err.empty');
  return { app: 'runefall', v: p.v, at: typeof p.at === 'string' ? p.at : '', data };
}

/** Decodes and validates a code. Throws ImportError with a message for the player. */
export async function unpackProgress(input: string): Promise<ProgressPayload> {
  const code = extractCode(input);
  if (!code) throw new ImportError('io.err.paste');
  if (!code.startsWith('RF') || code.length < MAGIC.length + 2) throw new ImportError('io.err.notCode');
  if (code.slice(0, MAGIC.length) !== MAGIC) throw new ImportError('io.err.newer');
  const kind = code[MAGIC.length];
  if (kind !== 'z' && kind !== 'p') throw new ImportError('io.err.corrupt');
  const body = code.slice(MAGIC.length + 1);
  if (body.length > MAX_JSON * 2) throw new ImportError('io.err.tooLong');
  let bytes = fromB64url(body);
  if (kind === 'z') {
    if (!canZip()) throw new ImportError('io.err.noUnzip');
    try {
      bytes = await pipe(bytes, new DecompressionStream('deflate'), MAX_JSON);
    } catch (e) {
      throw e instanceof ImportError ? e : new ImportError('io.err.corrupt');
    }
  }
  if (bytes.length > MAX_JSON) throw new ImportError('io.err.tooLong');
  let json: unknown;
  try {
    json = JSON.parse(new TextDecoder('utf-8', { fatal: true }).decode(bytes));
  } catch {
    throw new ImportError('io.err.corrupt');
  }
  return validatePayload(json);
}

/**
 * Replaces every saved game key with the imported ones; purchases of both are kept. Returns false
 * if storage refused.
 */
export function applyProgress(p: ProgressPayload, store: Storage = localStorage): boolean {
  const old = collectKeys(store);
  const data = { ...p.data };
  const purchases = mergePurchases(old[PURCHASES_KEY], data[PURCHASES_KEY]);
  if (purchases) data[PURCHASES_KEY] = purchases;
  else delete data[PURCHASES_KEY];
  try {
    for (const k of Object.keys(old)) store.removeItem(k);
    for (const [k, v] of Object.entries(data)) store.setItem(k, v);
    return true;
  } catch {
    // e.g. storage full halfway through: put the old saves back
    try {
      for (const k of Object.keys(collectKeys(store))) store.removeItem(k);
      for (const [k, v] of Object.entries(old)) store.setItem(k, v);
    } catch {
      /* nothing more we can do */
    }
    return false;
  }
}

/** Applies `f` to the JSON object stored under `key`; anything unreadable stays as it is. */
function editJson(data: Record<string, string>, key: string, f: (o: Record<string, unknown>) => Record<string, unknown>) {
  const raw = data[key];
  if (!raw) return;
  try {
    const o = JSON.parse(raw) as unknown;
    if (o && typeof o === 'object' && !Array.isArray(o)) data[key] = JSON.stringify(f(o as Record<string, unknown>));
  } catch {
    /* unreadable: the importing side sanitizes it */
  }
}

const pad2 = (n: number) => String(n).padStart(2, '0');
/** The calendar day (YYYY-MM-DD) of a timestamp in this device's time zone; the input unchanged when it isn't one. */
export function localDay(iso: string): string {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? iso : `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;
}
/**
 * Reads a stored date. A bare day (YYYY-MM-DD, from a QR import) is a local calendar day: it is
 * read as local noon, since `new Date('YYYY-MM-DD')` means UTC midnight and shows the previous
 * day west of Greenwich. Full timestamps are read as they are.
 */
export function parseDay(v: string): Date {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(v);
  return m ? new Date(+m[1], +m[2] - 1, +m[3], 12) : new Date(v);
}

/**
 * The saves trimmed for the QR code, which must stay small enough to scan: the stats lose their
 * list of recent games (the bulk of a save, and the least needed on a new device) and achievement
 * dates keep only the day (the local one, read back with parseDay). The full code keeps everything.
 */
export function qrData(data: Record<string, string>): Record<string, string> {
  const out = { ...data };
  editJson(out, STATS_KEY, (o) => ({ ...o, recent: [] }));
  editJson(out, ACH_KEY, (o) =>
    Object.fromEntries(Object.entries(o).map(([k, v]) => [k, typeof v === 'string' && /^\d{4}-\d{2}-\d{2}T/.test(v) ? localDay(v) : v])),
  );
  return out;
}

/** Link that opens the game and offers to import the code. */
export const importLink = (code: string) => `${location.origin}${location.pathname}?import=${code}`;

/**
 * The longest link still drawn as a QR (at error correction L, about version 29): denser codes do
 * not scan off a phone screen. Links are built from the trimmed qrData, not the full code.
 */
export const QR_MAX = 1600;
