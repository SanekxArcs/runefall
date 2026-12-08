import { beforeEach, describe, expect, it } from 'vitest';
import { POWER_IDS } from '../engine/data';
import { GameState, ResolveEvent, newGame } from '../engine/engine';
import {
  ACHIEVEMENTS,
  ACH_KEY,
  GameFacts,
  RoundFacts,
  campaignDone,
  checkGame,
  checkRound,
  loadUnlocked,
  onUnlock,
  roundFacts,
  watchGame,
} from './achievements';
import { addGame, emptyStats, loadStats, parseStats, STATS_KEY } from './stats';

// node has no localStorage: a tiny in-memory one
const mem = new Map<string, string>();
Object.assign(globalThis, {
  localStorage: {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => void mem.set(k, String(v)),
    removeItem: (k: string) => void mem.delete(k),
    clear: () => mem.clear(),
  },
});
beforeEach(() => {
  mem.clear();
  watchGame(null, 'menu', 0);
});

const ids = (l: { id: string }[]) => l.map((a) => a.id).sort();
const snap = (hp: [number, number], tokens: [number, number] = [0, 0]) => ({ hp, tokens });

const round = (r: Partial<RoundFacts>): RoundFacts => ({ dmg: 0, blocks: 0, stolen: 0, healed: 0, cast: [], tokensAfter: 0, hpAfter: 10, ...r });
const game = (g: Partial<GameFacts>): GameFacts => ({ mode: 'bot', level: 'normal', result: 'win', rounds: 6, hp: 7, minHp: 7, cast: ['thunder'], stolen: 0, ...g });
const ctx = (s = emptyStats()) => ({ stats: s, campaign: null });

describe('achievement list', () => {
  it('has 20-30 unique entries with Ukrainian names and a checker', () => {
    expect(ACHIEVEMENTS.length).toBeGreaterThanOrEqual(20);
    expect(ACHIEVEMENTS.length).toBeLessThanOrEqual(30);
    expect(new Set(ACHIEVEMENTS.map((a) => a.id)).size).toBe(ACHIEVEMENTS.length);
    for (const a of ACHIEVEMENTS) {
      expect(a.round || a.game).toBeTruthy();
      expect(a.name).toMatch(/[а-яіїєґ]/i);
    }
  });
});

describe('roundFacts', () => {
  it('counts damage dealt, blocks, steals, healing and casts for one side', () => {
    const before = snap([15, 15], [2, 6]);
    const events: ResolveEvent[] = [
      { t: 'power', p: 0, power: 'thunder', level: 2, ok: true, cost: 6, text: '', ...snap([15, 12], [2, 6]) },
      { t: 'power', p: 1, power: 'apple', level: 0, ok: false, cost: 3, text: '', ...snap([15, 12], [2, 6]) },
      { t: 'clash', kind: 'melee', p: 0, hitDice: [0, 1, 2, 3, 4], extraHits: 1, blockDice: [], extraBlocks: 0, pierced: 0, blocked: 0, dmg: 6, absorbed: 0, ...snap([15, 6], [2, 6]) },
      { t: 'clash', kind: 'ranged', p: 1, hitDice: [0, 1, 2], extraHits: 4, blockDice: [3], extraBlocks: 5, pierced: 0, blocked: 6, dmg: 1, absorbed: 0, ...snap([14, 6], [2, 6]) },
      { t: 'steal', p: 0, dice: [5], amount: 3, ...snap([14, 6], [5, 3]) },
      { t: 'effect', p: 0, power: 'watch', kind: 'heal', amount: 1, ...snap([15, 6], [5, 3]) },
    ];
    const f = roundFacts(events, before, 0);
    expect(f).toMatchObject({ dmg: 9, blocks: 6, stolen: 3, healed: 1, tokensAfter: 5, hpAfter: 15 });
    expect(f.cast).toEqual([{ power: 'thunder', level: 2 }]);
    const g = roundFacts(events, before, 1);
    expect(g).toMatchObject({ dmg: 1, blocks: 0, stolen: 0, cast: [] });
  });
});

describe('round checks', () => {
  it('unlocks on thresholds only', () => {
    expect(ids(checkRound(round({ dmg: 7, blocks: 5 }), {}))).toEqual([]);
    expect(ids(checkRound(round({ dmg: 8 }), {}))).toEqual(['heavy-blow']);
    expect(ids(checkRound(round({ blocks: 6 }), {}))).toEqual(['shield-wall']);
    expect(ids(checkRound(round({ cast: [{ power: 'thunder', level: 2 }] }), {}))).toEqual(['full-power']);
    expect(ids(checkRound(round({ cast: [{ power: 'thunder', level: 1 }] }), {}))).toEqual([]);
    expect(ids(checkRound(round({ tokensAfter: 12, healed: 5 }), {}))).toEqual(['hoard', 'lifeblood']);
  });
  it('skips what is already unlocked', () => {
    expect(checkRound(round({ dmg: 9 }), { 'heavy-blow': '2026-01-01' })).toEqual([]);
  });
});

describe('game checks', () => {
  it('first win, last breath, comeback', () => {
    const got = ids(checkGame(game({ hp: 1, minHp: 1 }), ctx(), {}));
    expect(got).toEqual(expect.arrayContaining(['first-win', 'last-breath', 'phoenix', 'beat-normal']));
    expect(got).not.toContain('flawless');
  });
  it('flawless, no runes, swift', () => {
    const got = ids(checkGame(game({ hp: 15, minHp: 15, cast: [], rounds: 4, level: 'hard' }), ctx(), {}));
    expect(got).toEqual(expect.arrayContaining(['flawless', 'no-runes', 'swift', 'beat-hard']));
  });
  it('a loss unlocks nothing win-related', () => {
    const got = ids(checkGame(game({ result: 'loss', hp: 0, minHp: 0, cast: [], rounds: 3 }), ctx(), {}));
    expect(got).toEqual([]);
  });
  it('hotseat only counts the hotseat ones', () => {
    const got = ids(checkGame(game({ mode: 'hotseat', result: 'hotseat', rounds: 12, stolen: 9 }), ctx(), {}));
    expect(got).toEqual(['hotseat']);
  });
  it('online and campaign milestones', () => {
    expect(ids(checkGame(game({ mode: 'online', level: undefined }), ctx(), {}))).toContain('online-first');
    const c = ids(checkGame(game({ mode: 'campaign', level: undefined }), { stats: emptyStats(), campaign: { completed: true } }, {}));
    expect(c).toEqual(expect.arrayContaining(['saga-first', 'saga-done']));
  });
  it('totals and streaks come from the stats', () => {
    const s = emptyStats();
    s.bot.hard.wins = 50;
    s.botStreak = 5;
    s.streak = 10;
    s.winRunes = POWER_IDS.slice(0, 6);
    for (const id of POWER_IDS) s.runes[id] = { drafted: 1, cast: 1 };
    const got = ids(checkGame(game({ result: 'loss', hp: 0 }), ctx(s), {}));
    expect(got).toEqual(expect.arrayContaining(['wins-10', 'wins-50', 'bot-streak', 'streak-10', 'rune-variety', 'all-runes']));
  });
  it('campaignDone tolerates any shape', () => {
    expect(campaignDone(null)).toBe(false);
    expect(campaignDone('x')).toBe(false);
    expect(campaignDone({ cleared: [1, 2], total: 3 })).toBe(false);
    expect(campaignDone({ cleared: [1, 2, 3], total: 3 })).toBe(true);
    expect(campaignDone({ done: true })).toBe(true);
  });
});

describe('stats', () => {
  it('counts streaks, runes and keeps the last 20 games', () => {
    let s = emptyStats();
    const rec = (result: 'win' | 'loss') => ({
      record: { date: '', mode: 'bot' as const, level: 'easy' as const, opponent: 'Юнга', result, rounds: 5, hp: [3, 0] as [number, number] },
      drafted: ['thunder' as const],
      cast: ['thunder' as const, 'thunder' as const],
    });
    for (let i = 0; i < 3; i++) s = addGame(s, rec('win'));
    s = addGame(s, rec('loss'));
    for (let i = 0; i < 20; i++) s = addGame(s, rec('win'));
    expect(s.bot.easy).toEqual({ games: 24, wins: 23, losses: 1 });
    expect(s.streak).toBe(20);
    expect(s.bestStreak).toBe(20);
    expect(s.recent.length).toBe(20);
    expect(s.runes.thunder).toEqual({ drafted: 24, cast: 48 });
    expect(s.rounds).toBe(120);
  });
  it('survives broken storage', () => {
    expect(parseStats('{oops')).toEqual(emptyStats());
    expect(parseStats('{"bot":{"easy":{"wins":"x"}}}').bot.easy.wins).toBe(0);
  });
});

describe('watchGame', () => {
  const finished = (s: GameState, winner: 0 | 1): GameState => {
    const o = structuredClone(s);
    o.phase = 'over';
    o.winner = winner;
    o.players[winner === 0 ? 1 : 0].hp = 0;
    o.seq += 5;
    return o;
  };
  it('records a game exactly once and starts over on a rematch', () => {
    const seen: string[] = [];
    const off = onUnlock((a) => seen.push(a.id));
    let s = newGame(['Я', 'Юнга']);
    s.players[0].powers = ['thunder', 'apple', 'trick'];
    watchGame(s, 'bot', 0, 'easy');
    s = { ...structuredClone(s), phase: 'resolve', round: 1, before: snap([15, 15]) };
    s.events = [
      { t: 'clash', kind: 'melee', p: 0, hitDice: [0], extraHits: 7, blockDice: [], extraBlocks: 0, pierced: 0, blocked: 0, dmg: 8, absorbed: 0, ...snap([15, 7]) },
    ];
    watchGame(s, 'bot', 0, 'easy');
    watchGame({ ...s, seq: s.seq + 1 }, 'bot', 0, 'easy');
    const over = finished(s, 0);
    watchGame(over, 'bot', 0, 'easy');
    watchGame(over, 'bot', 0, 'easy');
    watchGame({ ...over, seq: over.seq + 1 }, 'bot', 0, 'easy');
    expect(loadStats().bot.easy).toEqual({ games: 1, wins: 1, losses: 0 });
    expect(loadStats().runes.thunder?.drafted).toBe(1);
    expect(seen).toEqual(expect.arrayContaining(['heavy-blow', 'first-win', 'beat-easy']));
    expect(seen.filter((x) => x === 'heavy-blow').length).toBe(1);
    expect(Object.keys(loadUnlocked())).toEqual(expect.arrayContaining(seen));
    expect(mem.has(ACH_KEY)).toBe(true);

    // rematch: a fresh draft, then another finished game
    const again = { ...newGame(['Я', 'Юнга']), seq: over.seq + 2 };
    watchGame(again, 'bot', 0, 'easy');
    watchGame({ ...again, phase: 'roll' }, 'bot', 0, 'easy');
    watchGame(finished({ ...again, phase: 'roll' }, 1), 'bot', 0, 'easy');
    expect(loadStats().bot.easy).toEqual({ games: 2, wins: 1, losses: 1 });
    expect(loadStats().streak).toBe(0);
    off();
  });
  it('ignores the menu and works without storage', () => {
    watchGame(newGame(['a', 'b']), 'menu', 0);
    expect(mem.has(STATS_KEY)).toBe(false);
  });
});
