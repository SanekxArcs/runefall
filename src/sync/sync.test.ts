import { beforeEach, describe, expect, it } from 'vitest';
import { addGame, emptyStats, parseStats, totalGames, type GameRecord } from '../ui/stats';
import { mergeSaves, type Saves } from './merge';
import { SyncError, clearSaves, joinAccount, leaveAccount, readMeta, syncOnce, syncedSaves, type Api, type Doc } from './sync';

class Store implements Storage {
  m = new Map<string, string>();
  [k: string]: unknown;
  get length() {
    return this.m.size;
  }
  key = (i: number) => [...this.m.keys()][i] ?? null;
  getItem = (k: string) => this.m.get(k) ?? null;
  setItem = (k: string, v: string) => void this.m.set(k, v);
  removeItem = (k: string) => void this.m.delete(k);
  clear = () => this.m.clear();
}

let clock = Date.parse('2027-01-01T10:00:00Z');
const game = (result: GameRecord['result']): GameRecord => ({ date: new Date((clock += 60_000)).toISOString(), mode: 'bot', level: 'easy', opponent: 'x', result, rounds: 5, hp: [5, 0] });
const play = (s: Store, result: GameRecord['result'] = 'win') =>
  s.setItem('rf-stats', JSON.stringify(addGame(parseStats(s.getItem('rf-stats')), { record: game(result), drafted: ['thor' as never], cast: [] })));
const stats = (s: Store) => parseStats(s.getItem('rf-stats'));

/** An account server; `fail` cuts the next request off before or after it took effect. */
function server() {
  let rev = 0;
  let doc: Doc | null = null;
  const s = {
    fail: '' as '' | 'get' | 'before' | 'after',
    during: undefined as (() => void) | undefined,
    get doc() {
      return doc;
    },
    api: {
      async get() {
        if (s.fail === 'get') throw new SyncError('offline');
        return { user: 'u1', email: 'a@b.c', rev, doc: structuredClone(doc) };
      },
      async put(r, d) {
        s.during?.();
        if (s.fail === 'before') throw new SyncError('offline');
        if (r !== rev) throw new SyncError('conflict');
        rev++;
        doc = structuredClone(d);
        if (s.fail === 'after') throw new SyncError('offline');
      },
    } satisfies Api,
  };
  return s;
}
const yes = () => true;

describe('syncing devices', () => {
  let a: Store, b: Store, srv: ReturnType<typeof server>;
  const sync = (s: Store, can = yes) => syncOnce(srv.api, can, s);
  beforeEach(() => {
    [a, b, srv] = [new Store(), new Store(), server()];
    joinAccount({ user: 'u1', email: 'a@b.c' }, a);
    joinAccount({ user: 'u1', email: 'a@b.c' }, b);
  });

  it('brings a new device the progress, and adds up games played apart', async () => {
    play(a);
    play(a);
    expect(await sync(a)).toBe(false);
    expect(await sync(b)).toBe(true);
    expect(totalGames(stats(b))).toBe(2);
    play(a);
    play(b);
    play(b, 'loss');
    await sync(a);
    await sync(b);
    await sync(a);
    expect(totalGames(stats(a))).toBe(5);
    expect(stats(a)).toEqual(stats(b));
    expect(stats(a).streak).toBe(0);
    expect(stats(a).recent).toHaveLength(5);
    expect(await sync(a)).toBe(false);
  });

  it('counts nothing twice when the answer to a save gets lost', async () => {
    play(a);
    srv.fail = 'after';
    await expect(sync(a)).rejects.toThrow('offline');
    play(a);
    srv.fail = '';
    await sync(a);
    await sync(b);
    expect(totalGames(stats(a))).toBe(2);
    expect(totalGames(stats(b))).toBe(2);
  });

  it('keeps a game that ends while a round is running', async () => {
    play(b);
    await sync(b);
    play(a);
    srv.during = () => {
      srv.during = undefined;
      play(a);
    };
    await sync(a);
    await sync(a);
    await sync(b);
    expect(stats(b)).toEqual(stats(a));
    // the first sign-in of `a` cannot tell its one game from the one of `b`; the game played during the round counts
    expect(totalGames(stats(b))).toBe(2);
  });

  it('a reset on one device resets the others but keeps their unsent games', async () => {
    for (let i = 0; i < 4; i++) play(a);
    await sync(a);
    await sync(b);
    a.removeItem('rf-stats');
    play(b);
    await sync(a);
    await sync(b);
    expect(totalGames(stats(b))).toBe(1);
  });

  it('a device setting stays, a game setting travels, the tie to the account never does', async () => {
    a.setItem('rf-haptics', '0');
    a.setItem('runefall-table', 'oak');
    a.setItem('rf-lang', 'pl');
    await sync(a);
    expect(Object.keys(srv.doc!.data)).toEqual(['runefall-table']);
    await sync(b);
    expect(b.getItem('runefall-table')).toBe('oak');
    b.setItem('runefall-table', 'linen');
    await sync(b);
    await sync(a);
    expect(a.getItem('runefall-table')).toBe('linen');
  });

  it('signing out stops it; signing in again continues without counting twice', async () => {
    play(a);
    await sync(a);
    leaveAccount(a);
    play(a);
    expect(await sync(a)).toBe(false);
    joinAccount({ user: 'u1', email: 'a@b.c' }, a);
    await sync(a);
    await sync(b);
    expect(totalGames(stats(b))).toBe(2);
  });

  it('never mixes in an account the session no longer belongs to', async () => {
    joinAccount({ user: 'u2', email: 'x@y.z' }, a);
    await expect(sync(a)).rejects.toThrow('signedOut');
    play(a);
    a.setItem('rf-purchases', '{"owned":{"dice":"cs_live_1"}}');
    clearSaves(a);
    expect(Object.keys(syncedSaves(a))).toEqual(['rf-purchases']);
    expect(readMeta(a)?.base).toBeNull();
  });

  it('any order of games, cut-off requests and waiting writes ends with every game counted once', async () => {
    let seed = 7;
    const rnd = (n: number) => (seed = (seed * 48271) % 2147483647) % n;
    for (let run = 0; run < 150; run++) {
      const c = new Store();
      [a, b, srv] = [new Store(), new Store(), server()];
      const all = [a, b, c];
      all.forEach((s) => joinAccount({ user: 'u1', email: 'a@b.c' }, s));
      for (const s of all) await sync(s);
      let played = 0;
      for (let i = 0; i < 30; i++) {
        const s = all[rnd(3)];
        if (rnd(2)) {
          play(s, rnd(3) ? 'win' : 'loss');
          played++;
        } else {
          srv.fail = (['', '', 'get', 'before', 'after'] as const)[rnd(5)];
          if (!rnd(4))
            srv.during = () => {
              srv.during = undefined;
              play(s);
              played++;
            };
          await sync(s, () => rnd(3) > 0).catch(() => undefined);
          srv.during = undefined;
        }
      }
      srv.fail = '';
      for (const s of [...all, ...all]) await sync(s);
      expect(all.map((s) => totalGames(stats(s)))).toEqual([played, played, played]);
      expect(stats(a)).toEqual(stats(b));
      expect(stats(b)).toEqual(stats(c));
    }
  });
});

describe('joining saves', () => {
  const j = JSON.stringify;
  const one = (k: string, b: unknown, m: unknown, t: unknown) => {
    const s = (x: unknown): Saves => (x === undefined ? {} : { [k]: j(x) });
    return JSON.parse(mergeSaves(b === null ? null : s(b), s(m), s(t))[k] ?? 'null');
  };

  it('first sign-in: the larger total, everything unlocked, the looks of the account', () => {
    const st = (games: number) => ({ ...emptyStats(), hotseat: { games, wins: 0, losses: 0 } });
    expect(one('rf-stats', null, st(7), st(9)).hotseat.games).toBe(9);
    expect(one('rf-achievements', null, { swift: '2027-01-02' }, { greedy: '2026-01-01', swift: '2026-12-01' })).toEqual({ greedy: '2026-01-01', swift: '2026-12-01' });
    expect(mergeSaves(null, { 'runefall-table': 'a' }, { 'runefall-table': 'b' })).toEqual({ 'runefall-table': 'b' });
    expect(mergeSaves(null, { 'runefall-table': 'a' }, {})).toEqual({ 'runefall-table': 'a' });
  });

  it('the Saga: wins add up, the furthest foe stays open, a reset holds', () => {
    const p = (unlocked: number, wins: Record<string, number>, front: string, streak = 0, trialSeed = 5) => ({ unlocked, wins, front, streak, bestStreak: streak, trialSeed });
    const base = p(1, { gunnvald: 1 }, 'solvi');
    const r = one('rf-campaign', base, p(1, { gunnvald: 3 }, 'solvi'), p(2, { gunnvald: 1, solvi: 1 }, 'finn'));
    expect(r.wins).toEqual({ gunnvald: 3, solvi: 1 });
    expect(r.front).toBe('finn');
    const reset = one('rf-campaign', base, undefined, p(1, { gunnvald: 2 }, 'solvi'));
    expect(reset.wins).toEqual({ gunnvald: 1 });
    // a longer run keeps its own seed
    const run = one('rf-campaign', null, p(1, {}, 'solvi', 4, 11), p(1, {}, 'solvi', 2, 22));
    expect([run.trialSeed, run.streak]).toEqual([11, 4]);
  });

  it('the daily streak: days won on two devices make one run', () => {
    const d = (lastWin: string, streak: number, results = [true]) => ({ date: lastWin, results, streak, bestStreak: streak, lastWin });
    const r = one('rf-daily', d('2026-12-28', 1), d('2026-12-30', 3), d('2026-12-31', 1));
    expect([r.streak, r.lastWin, r.bestStreak]).toEqual([4, '2026-12-31', 4]);
    expect(one('rf-daily', null, d('2026-12-20', 5), d('2026-12-31', 1)).streak).toBe(1);
    expect(one('rf-daily', null, d('2026-12-31', 1, [false, true]), d('2026-12-31', 1, [true])).results).toEqual([true, true]);
  });

  it('a purchase is never lost, a dropped code does not come back', () => {
    const own = { owned: { dice: 'cs_live_1' }, waiting: [] };
    expect(one('rf-purchases', own, undefined, own)).toEqual(own);
    expect(one('rf-purchases', { owned: {}, waiting: ['cs_live_2'] }, { owned: {}, waiting: [] }, { owned: { dice: 'cs_live_1' }, waiting: ['cs_live_2'] })).toEqual(own);
  });

  it('a deleted rune set stays deleted; unreadable values break nothing', () => {
    expect(mergeSaves({ 'rf-rune-sets': '[1,2]' }, { 'rf-rune-sets': '[1]' }, { 'rf-rune-sets': '[1,2]' })).toEqual({ 'rf-rune-sets': '[1]' });
    for (const k of ['rf-stats', 'rf-campaign', 'rf-saga-story', 'rf-daily', 'rf-achievements', 'rf-cosmetics-seen', 'rf-purchases'])
      expect(() => mergeSaves(null, { [k]: '{oops' }, { [k]: '[3]' })).not.toThrow();
  });
});
