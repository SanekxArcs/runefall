// Keeps this device's saves and the account's the same. Local storage stays what the game plays
// from: without a network, or without an account, nothing changes for the player.
//
// One round: read the account, join it with this device (./merge), send the result, then write it
// here. Each step may be cut off:
//  - `base` is always "what of this device the account already has", so unsent games are the
//    difference to it, and a round that stops halfway loses and doubles nothing;
//  - the document carries the id of the last save each device sent. An answer that never arrived is
//    recognised by it on the next round.
import { collectKeys } from '../ui/progressIO';
import { PURCHASES_KEY } from '../ui/purchases';
import { isSyncedKey, mergeSaves, sameSaves, type Saves } from './merge';

export const SYNC_KEY = 'rf-sync';
/** Raised when older games could no longer join the saves sensibly; they then wait for an update. */
export const DOC_VERSION = 1;

export interface Doc {
  v: number;
  data: Saves;
  /** Device id → id of the last save it sent. */
  puts: Record<string, string>;
}
export interface Remote {
  email: string;
  user: string;
  rev: number;
  doc: Doc | null;
}
/** What is remembered here about the account. */
export interface Meta {
  device: string;
  user: string;
  email: string;
  /** False after signing out; the rest stays, so signing in again continues where it stopped. */
  on: boolean;
  base: Saves | null;
  pending?: { id: string; base: Saves };
  /** When the last round finished (ms). */
  at?: number;
}

export type ApiError = 'offline' | 'signedOut' | 'conflict' | 'server';
export class SyncError extends Error {
  constructor(public readonly kind: ApiError) {
    super(kind);
  }
}
export interface Api {
  get(): Promise<Remote>;
  /** Saves on top of revision `rev`; throws 'conflict' when the account has moved on. */
  put(rev: number, doc: Doc): Promise<void>;
}

const newId = () => Array.from(crypto.getRandomValues(new Uint8Array(9)), (x) => x.toString(36).padStart(2, '0')).join('');

export function readMeta(store: Storage = localStorage): Meta | null {
  try {
    const m = JSON.parse(store.getItem(SYNC_KEY) ?? 'null') as Meta | null;
    return m && typeof m.user === 'string' && typeof m.device === 'string' ? m : null;
  } catch {
    return null;
  }
}
const writeMeta = (m: Meta, store: Storage) => store.setItem(SYNC_KEY, JSON.stringify(m));

export const syncedSaves = (store: Storage = localStorage): Saves => Object.fromEntries(Object.entries(collectKeys(store)).filter(([k]) => isSyncedKey(k)));

/** Starts syncing with an account this device just signed in to. */
export function joinAccount(who: { user: string; email: string }, store: Storage = localStorage) {
  const old = readMeta(store);
  writeMeta(old?.user === who.user ? { ...old, email: who.email, on: true } : { ...who, device: newId(), on: true, base: null }, store);
}
export function leaveAccount(store: Storage = localStorage) {
  const m = readMeta(store);
  if (m) writeMeta({ ...m, on: false }, store);
}
/** After the account was deleted: nothing here refers to it any more. */
export const forgetAccount = (store: Storage = localStorage) => store.removeItem(SYNC_KEY);

/** Drops this device's progress, for a player who wants only the account's. Paid codes always stay. */
export function clearSaves(store: Storage = localStorage) {
  for (const k of Object.keys(syncedSaves(store))) if (k !== PURCHASES_KEY) store.removeItem(k);
}

/**
 * One round. `canWrite` is asked right before the joined saves are written here: during a game they
 * wait for the next round. Resolves to true when something here changed, so the app has to reload.
 */
export async function syncOnce(api: Api, canWrite: () => boolean, store: Storage = localStorage): Promise<boolean> {
  for (let attempt = 0; attempt < 4; attempt++) {
    let meta = readMeta(store);
    if (!meta?.on) return false;
    const remote = await api.get();
    if (remote.user !== meta.user) throw new SyncError('signedOut');
    if (remote.doc && remote.doc.v > DOC_VERSION) return false;
    // the earlier save did arrive, only its answer got lost
    if (meta.pending && remote.doc?.puts[meta.device] === meta.pending.id) meta = { ...meta, base: meta.pending.base };
    delete meta.pending;

    const sent = syncedSaves(store);
    const theirs = remote.doc?.data ?? {};
    const joined = mergeSaves(meta.base, sent, theirs);
    if (!remote.doc || !sameSaves(joined, theirs)) {
      const id = newId();
      writeMeta({ ...meta, pending: { id, base: sent } }, store);
      try {
        await api.put(remote.rev, { v: DOC_VERSION, data: joined, puts: { ...remote.doc?.puts, [meta.device]: id } });
      } catch (e) {
        if (e instanceof SyncError && e.kind === 'conflict') continue;
        throw e;
      }
    }
    // signed out (or into another account) in the meantime
    const now = readMeta(store);
    if (!now?.on || now.user !== meta.user) return false;
    meta = { ...meta, base: sent, at: Date.now() };
    delete meta.pending;
    if (!canWrite()) {
      writeMeta(meta, store);
      return false;
    }
    // a change made here while the requests ran is joined in, not overwritten
    const before = syncedSaves(store);
    const next = mergeSaves(sent, before, joined);
    for (const k of Object.keys(before)) if (!(k in next)) store.removeItem(k);
    for (const [k, v] of Object.entries(next)) if (before[k] !== v) store.setItem(k, v);
    writeMeta({ ...meta, base: joined }, store);
    return !sameSaves(before, next);
  }
  throw new SyncError('conflict');
}
