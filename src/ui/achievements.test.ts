import { beforeEach, describe, expect, it } from 'vitest';
import { POWERS, POWER_IDS } from '../engine/data';
import { SAGA, TRIALS_AFTER } from '../engine/campaign';
import { GameState, ResolveEvent, gameStage, newGame } from '../engine/engine';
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
  recordForfeit,
  recordResignWin,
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
  it('every achievement has its own glyph', () => {
    expect(new Set(ACHIEVEMENTS.map((a) => a.rune)).size).toBe(ACHIEVEMENTS.length);
    for (const a of ACHIEVEMENTS) expect([...a.rune].length).toBe(1);
  });
  it('every rune power has its own glyph', () => {
    const glyphs = POWER_IDS.map((id) => POWERS[id].rune);
    expect(new Set(glyphs).size).toBe(glyphs.length);
  });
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
  it('flawless needs 13 health or more', () => {
    expect(ids(checkGame(game({ hp: 13, minHp: 13 }), ctx(), {}))).toContain('flawless');
    expect(ids(checkGame(game({ hp: 12, minHp: 12 }), ctx(), {}))).not.toContain('flawless');
  });
  it('flawless counts from the health the player began with', () => {
    expect(ids(checkGame(game({ hp: 13, minHp: 13, maxHp: 20, startHp: 15 }), ctx(), {}))).toContain('flawless');
    expect(ids(checkGame(game({ hp: 12, minHp: 12, maxHp: 20, startHp: 15 }), ctx(), {}))).not.toContain('flawless');
  });
  it('flawless is relative to the game length; swift skips short games', () => {
    expect(ids(checkGame(game({ hp: 18, minHp: 18, maxHp: 20 }), ctx(), {}))).toContain('flawless');
    expect(ids(checkGame(game({ hp: 17, minHp: 17, maxHp: 20 }), ctx(), {}))).not.toContain('flawless');
    expect(ids(checkGame(game({ hp: 8, minHp: 8, maxHp: 10 }), ctx(), {}))).toContain('flawless');
    expect(ids(checkGame(game({ rounds: 3, maxHp: 10 }), ctx(), {}))).not.toContain('swift');
    expect(ids(checkGame(game({ rounds: 3, maxHp: 20 }), ctx(), {}))).toContain('swift');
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
    const camp = (wins: Record<string, number>) =>
      ids(checkGame(game({ mode: 'campaign', level: undefined }), { stats: emptyStats(), campaign: { wins } }, {}));
    expect(camp({})).not.toContain('saga-first');
    // trial wins are not saga foes
    expect(camp({ 'trial-1-0': 3 })).not.toContain('saga-first');
    expect(camp({ [SAGA[0].id]: 1 })).toContain('saga-first');
    // beating the same foe five times is not five foes
    expect(camp({ [SAGA[0].id]: 5 })).not.toContain('saga-5');
    const five = Object.fromEntries(SAGA.slice(0, 5).map((f) => [f.id, 1]));
    expect(camp(five)).toContain('saga-5');
    expect(camp(five)).not.toContain('saga-done');
    expect(camp({ [SAGA[SAGA.length - 1].id]: 1 })).toEqual(expect.arrayContaining(['saga-first', 'saga-done']));
    // outside the campaign nothing saga-related unlocks
    const bot = ids(checkGame(game({}), { stats: emptyStats(), campaign: { wins: five } }, {}));
    expect(bot.some((x) => x.startsWith('saga'))).toBe(false);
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
    expect(campaignDone({ wins: 'x' })).toBe(false);
    expect(campaignDone({ wins: { [SAGA[TRIALS_AFTER].id]: 1 } })).toBe(false);
    expect(campaignDone({ wins: { [SAGA[SAGA.length - 1].id]: 1 } })).toBe(true);
    // the old Saga ended with Hrimgar: a save from then is done, one from now is not
    expect(campaignDone({ unlocked: 12, wins: { hrimgar: 1 } })).toBe(true);
    expect(campaignDone({ unlocked: 18, front: 'varga', wins: { hrimgar: 1 } })).toBe(false);
    expect(campaignDone({ unlocked: 18, front: 'varga', veteran: true, wins: { hrimgar: 1 } })).toBe(true);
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
  it('keeps only well-formed recent games', () => {
    const good = { date: '2026-01-02T03:04:05Z', mode: 'bot', level: 'hard', opponent: 'Ярл', result: 'loss', rounds: 7, hp: [0, 4], forfeit: true };
    const raw = JSON.stringify({
      recent: [good, null, 5, 'x', { ...good, mode: 'chess' }, { ...good, result: 'maybe' }, { ...good, date: 'never' }, { ...good, hp: 'x', level: 'god', rounds: -2 }],
      winRunes: ['thunder', 'thunder', 'nope', 3],
      runes: { thunder: { drafted: 2, cast: 1 }, __proto__x: { cast: 9 } },
    });
    const s = parseStats(raw);
    expect(s.recent.length).toBe(2);
    expect(s.recent[0]).toEqual(good);
    expect(s.recent[1].hp).toEqual([0, 0]);
    expect(s.recent[1].level).toBeUndefined();
    expect(s.recent[1].rounds).toBe(0);
    expect(s.winRunes).toEqual(['thunder']);
    expect(Object.keys(s.runes)).toEqual(['thunder']);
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
  const running = () => {
    let s = newGame(['Я', 'Бот']);
    s.players[0].powers = ['thunder', 'apple', 'trick'];
    s = { ...structuredClone(s), phase: 'roll', round: 3 };
    return s;
  };
  it('a forfeit counts as one loss, never twice, and unlocks nothing', () => {
    const seen: string[] = [];
    const off = onUnlock((a) => seen.push(a.id));
    const s = running();
    watchGame(s, 'bot', 0, 'hard');
    expect(recordForfeit(s, 'bot', 0, 'hard')).toBe(true);
    expect(recordForfeit(s, 'bot', 0, 'hard')).toBe(false);
    // the same game reaching its end afterwards is not counted again
    watchGame({ ...s, phase: 'over', winner: 1 }, 'bot', 0, 'hard');
    const st = loadStats();
    expect(st.bot.hard).toEqual({ games: 1, wins: 0, losses: 1 });
    expect(st.recent[0].forfeit).toBe(true);
    expect(st.recent[0].result).toBe('loss');
    expect(seen).toEqual([]);
    expect(loadUnlocked()).toEqual({});
    off();
  });
  it("the online opponent's forfeit is booked once as a win, only for a running game", () => {
    expect(recordResignWin(newGame(['a', 'b']), 'host', 0)).toBe(false); // still drafting
    const s = running();
    expect(recordResignWin(s, 'host', 0)).toBe(true);
    expect(recordResignWin(s, 'host', 0)).toBe(false);
    const st = loadStats();
    expect(st.online).toEqual(expect.objectContaining({ wins: 1, losses: 0 }));
    expect(st.recent[0].result).toBe('win');
    expect(st.recent[0].forfeit).toBeUndefined();
  });
  it('a forfeit works without a watched game, and is ignored when nothing is at stake', () => {
    expect(recordForfeit(running(), 'campaign', 0)).toBe(true);
    expect(loadStats().campaign.losses).toBe(1);
    watchGame(null, 'menu', 0);
    expect(recordForfeit(null, 'bot', 0)).toBe(false);
    expect(recordForfeit(running(), 'local', 0)).toBe(false);
    expect(recordForfeit(newGame(['a', 'b']), 'bot', 0)).toBe(false); // still drafting
    expect(recordForfeit({ ...running(), phase: 'over', winner: 0 }, 'host', 0)).toBe(false);
    expect(recordForfeit(running(), 'guest', 1)).toBe(true);
    expect(loadStats().online.losses).toBe(1);
  });
  it('no forfeit before the first roll or once the game is decided (KO still playing back)', () => {
    expect(recordForfeit({ ...running(), phase: 'coin' }, 'campaign', 0)).toBe(false);
    // once the coin is tossed (bot/campaign side pick) the first move is drawn: leaving is a loss
    expect(recordForfeit({ ...running(), phase: 'coin' }, 'campaign', 0, undefined, { tossed: false })).toBe(false);
    expect(gameStage({ ...running(), phase: 'coin' }, { tossed: true })).toBe('play');
    expect(gameStage({ ...running(), phase: 'draft' }, { tossed: true })).toBe('setup');
    expect(gameStage({ ...running(), phase: 'over', winner: 0 }, { tossed: true })).toBe('decided');
    expect(recordForfeit({ ...running(), phase: 'coin' }, 'bot', 0, 'easy', { tossed: true })).toBe(true);
    expect(loadStats().bot.easy).toEqual({ games: 1, wins: 0, losses: 1 });
    watchGame(null, 'menu', 0);
    const ko = { ...running(), phase: 'resolve' as const, winner: 0 as const };
    watchGame(ko, 'bot', 0, 'normal');
    expect(recordForfeit(ko, 'bot', 0, 'normal')).toBe(false);
    // leaving on the KO screen records the real result, as if the game had reached 'over'
    watchGame({ ...ko, phase: 'over' }, 'bot', 0, 'normal');
    expect(loadStats().bot.normal).toEqual({ games: 1, wins: 1, losses: 0 });
    expect(loadStats().campaign.games).toBe(0);
  });
  it('a finished game cannot be forfeited afterwards', () => {
    const s = running();
    watchGame(s, 'bot', 0, 'easy');
    watchGame({ ...s, phase: 'over', winner: 0 }, 'bot', 0, 'easy');
    expect(recordForfeit({ ...s, phase: 'resolve' }, 'bot', 0, 'easy')).toBe(false);
    expect(loadStats().bot.easy).toEqual({ games: 1, wins: 1, losses: 0 });
  });
  it('ignores the menu and works without storage', () => {
    watchGame(newGame(['a', 'b']), 'menu', 0);
    expect(mem.has(STATS_KEY)).toBe(false);
  });
});
