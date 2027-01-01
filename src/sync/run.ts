// When the saves are synced, and the requests to the account server (server/accounts.ts).
import { appReload } from '../reload';
import { onPurchases } from '../ui/purchases';
import { canRestart, inMenu } from '../update';
import { getLang } from '../i18n';
import { SyncError, forgetAccount, joinAccount, leaveAccount, readMeta, syncOnce, syncedSaves, type Api, type Remote } from './sync';
import { sameSaves } from './merge';

/** Accounts are shown only in builds that have the server behind them. */
export const ACCOUNTS = import.meta.env.VITE_ACCOUNTS === '1';

const TIMEOUT_MS = 15_000;
async function request(method: string, what: string, body?: unknown): Promise<{ status: number; body: Record<string, unknown> }> {
  let res: Response;
  try {
    res = await fetch(`/api/account?do=${what}`, {
      method,
      cache: 'no-store',
      signal: AbortSignal.timeout?.(TIMEOUT_MS),
      ...(body === undefined ? {} : { headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }),
    });
  } catch {
    throw new SyncError('offline');
  }
  const o = (await res.json().catch(() => null)) as Record<string, unknown> | null;
  if (!o) throw new SyncError('server');
  return { status: res.status, body: o };
}
const check = (status: number) => {
  if (status === 401) throw new SyncError('signedOut');
  if (status === 409) throw new SyncError('conflict');
  if (status !== 200) throw new SyncError('server');
};
const api: Api = {
  async get() {
    const r = await request('GET', 'save');
    check(r.status);
    return r.body as unknown as Remote;
  },
  async put(rev, doc) {
    check((await request('PUT', 'save', { user: readMeta()?.user, rev, doc })).status);
  },
};

// ---------- state for the account window ----------

export type SyncState = 'idle' | 'busy' | 'offline' | 'server' | 'signedOut';
let state: SyncState = 'idle';
const listeners = new Set<() => void>();
export const getSyncState = () => state;
export function onSyncState(f: () => void) {
  listeners.add(f);
  return () => {
    listeners.delete(f);
  };
}
const setState = (s: SyncState) => {
  state = s;
  listeners.forEach((f) => f());
};

// ---------- syncing ----------

let last = 0;
let running: Promise<boolean> | undefined;

/** One tab at a time: two would take each other's half-done rounds for their own. */
const alone = <T,>(f: () => Promise<T>): Promise<T> => (navigator.locks ? (navigator.locks.request('rf-sync', f) as Promise<T>) : f());

/** Runs one round now. True when this device's saves changed: the app has to reload to show them. */
export function syncNow(canWrite: () => boolean = inMenu): Promise<boolean> {
  if (!ACCOUNTS || !readMeta()?.on) return Promise.resolve(false);
  return (running ??= (async () => {
    setState('busy');
    last = Date.now();
    try {
      const changed = await alone(() => syncOnce(api, canWrite));
      setState('idle');
      return changed;
    } catch (e) {
      const kind = e instanceof SyncError ? e.kind : 'server';
      if (kind === 'signedOut') leaveAccount();
      setState(kind === 'conflict' ? 'server' : kind);
      return false;
    } finally {
      running = undefined;
    }
  })());
}

const GAP_MS = 60_000;
/** A quiet round, when there may be something to send or to fetch. */
export async function syncSoon() {
  const meta = ACCOUNTS ? readMeta() : null;
  if (!meta?.on || !navigator.onLine || document.hidden || !canRestart()) return;
  const unsent = !meta.base || !sameSaves(meta.base, syncedSaves());
  if (Date.now() - last < (unsent ? 3_000 : GAP_MS)) return;
  // the joined saves are written only while nothing is going on, and the reload follows at once
  if (await syncNow(canRestart)) appReload();
}

export function startSync() {
  if (!ACCOUNTS) return;
  setTimeout(() => void syncSoon(), 800);
  document.addEventListener('visibilitychange', () => void syncSoon());
  window.addEventListener('online', () => void syncSoon());
  onPurchases(() => setTimeout(() => void syncSoon(), 500));
  // catches what came while a window was open
  setInterval(() => void syncSoon(), 20_000);
}

// ---------- signing in and out ----------

export type LoginError = 'email' | 'code' | 'wait' | 'mail' | 'offline' | 'server';
const failed = (r: { body: Record<string, unknown> }): LoginError => {
  const e = r.body.error;
  return e === 'email' || e === 'code' || e === 'wait' || e === 'mail' ? e : 'server';
};
const offlineOr = (e: unknown): LoginError => (e instanceof SyncError && e.kind === 'offline' ? 'offline' : 'server');

export async function askCode(email: string): Promise<LoginError | null> {
  try {
    const r = await request('POST', 'login', { email, lang: getLang() });
    return r.status === 200 ? null : failed(r);
  } catch (e) {
    return offlineOr(e);
  }
}

export interface Who {
  user: string;
  email: string;
  hasSave: boolean;
}
export async function sendCode(email: string, code: string): Promise<Who | LoginError> {
  try {
    const r = await request('POST', 'verify', { email, code });
    return r.status === 200 ? (r.body as unknown as Who) : failed(r);
  } catch (e) {
    return offlineOr(e);
  }
}

/** Progress here belongs to another account: the player decides what happens to it. */
export const isOthers = (who: Who) => {
  const meta = readMeta();
  return !!meta && meta.user !== who.user && Object.keys(syncedSaves()).some((k) => k === 'rf-stats' || k === 'rf-campaign' || k === 'rf-purchases');
};

export function enter(who: Who): Promise<boolean> {
  joinAccount(who);
  return syncNow();
}

/** False when the server was not reached: the session would live on there. */
export async function signOut(): Promise<boolean> {
  try {
    const r = await request('POST', 'logout', {});
    if (r.status !== 200) return false;
  } catch {
    return false;
  }
  leaveAccount();
  setState('idle');
  return true;
}

export async function deleteAccount(): Promise<boolean> {
  try {
    const r = await request('DELETE', 'account');
    if (r.status !== 200) return false;
  } catch {
    return false;
  }
  forgetAccount();
  setState('idle');
  return true;
}
