import { beforeEach, describe, expect, it } from 'vitest';
import { POWER_IDS, MAX_HP } from './data';
import { maxHpOf, newGame } from './engine';
import { foeText } from '../i18n/game';
import {
  CHAPTERS,
  DAILY_FIGHTS,
  DAILY_KEY,
  DAILY_STRENGTHS,
  SAGA,
  STORAGE_KEY,
  STORY_KEY,
  TRIALS_AFTER,
  chapterDone,
  currentDaily,
  currentTrial,
  dailyFoe,
  dailyFoes,
  dailyStreak,
  dailyWins,
  dateKey,
  dateSeed,
  foeAfter,
  foeGameOptions,
  freshDaily,
  freshProgress,
  isBoss,
  loadDaily,
  loadProgress,
  nextSagaFoe,
  recordDaily,
  recordForfeitFor,
  recordOutcome,
  recordResult,
  resetCampaignProgress,
  sagaBeaten,
  sagaDone,
  sanitize,
  sanitizeDaily,
  saveDaily,
  saveProgress,
  shiftDateKey,
  trialFoe,
  trialFoeHp,
  trialStrength,
  trialsOpen,
} from './campaign';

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
beforeEach(() => mem.clear());

describe('campaign', () => {
  it('saga foes are valid, the player always starts at full health', () => {
    expect(SAGA).toHaveLength(27);
    expect(new Set(SAGA.map((f) => f.id)).size).toBe(SAGA.length);
    SAGA.forEach((f, i) => {
      expect(f.index).toBe(i);
      expect(new Set(f.runes).size).toBe(3);
      for (const r of f.runes) expect(POWER_IDS).toContain(r);
      expect(f.profile.draft).toEqual(f.runes);
      expect(f.hp[0]).toBe(MAX_HP);
      expect(f.hp[1] >= 1 && f.hp[1] <= (f.maxHp ?? MAX_HP)).toBe(true);
      // health climbs; after a boss the next chapter may ease off a little
      if (i) expect(f.hp[1]).toBeGreaterThanOrEqual(SAGA[i - 1].hp[1] - (isBoss(SAGA[i - 1]) ? 2 : 1));
    });
    // the ladder starts soft and ends with the hardest minds
    expect(SAGA[0].strength).toBe(0);
    expect(SAGA[SAGA.length - 1].id).toBe('skuld');
    expect(Math.max(...SAGA.map((f) => f.strength))).toBeLessThanOrEqual(2);
  });

  it('foe setup goes into the game options', () => {
    const g = newGame(['Я', 'Ворог'], foeGameOptions(SAGA[0]));
    expect(g.players.map((p) => p.hp)).toEqual(SAGA[0].hp);
    const rich = Array.from({ length: 200 }, (_, i) => trialFoe(i + 1, 7)).find((f) => f.tokens);
    expect(rich).toBeDefined();
    const r = newGame(['Я', 'Ворог'], foeGameOptions(rich!));
    expect(r.players.map((p) => p.tokens)).toEqual(rich!.tokens);
    expect(r.players[0].tokens).toBe(0);
    expect(foeText(rich!).note).toBeTruthy();
  });

  it('chapters hold every foe once, in order, and end with a boss who says what is special', () => {
    expect(CHAPTERS.map((c) => c.foes.length)).toEqual([5, 4, 4, 5, 4, 5]);
    expect(CHAPTERS.flatMap((c) => c.foes)).toEqual(SAGA);
    expect(SAGA.filter(isBoss).map((f) => f.id)).toEqual(['ragna', 'hallvard', 'ulfrik', 'hrimgar', 'gudlaug', 'skuld']);
    for (const f of SAGA) if (f.tokens || f.maxHp || f.mirror || isBoss(f)) expect(foeText(f).note, f.id).toBeTruthy();
    const g = newGame(['Я', 'Ворог'], foeGameOptions(SAGA.find((f) => f.id === 'hrimgar')!));
    expect(g.players.map((p) => p.hp)).toEqual([MAX_HP, 16]);
    expect(maxHpOf(g)).toBe(20);
  });

  it('a win unlocks the next foe, a loss does not', () => {
    const p = { ...freshProgress(), trialSeed: 5 };
    const lost = recordResult(p, SAGA[0], false);
    expect(lost.unlocked).toBe(0);
    expect(lost.wins[SAGA[0].id]).toBeUndefined();
    const won = recordResult(p, SAGA[0], true);
    expect(won.unlocked).toBe(1);
    expect(won.wins[SAGA[0].id]).toBe(1);
    // beating an earlier foe again does not move the front
    const again = recordResult({ ...won, unlocked: 4 }, SAGA[0], true);
    expect(again.unlocked).toBe(4);
    expect(again.wins[SAGA[0].id]).toBe(2);
    // input is untouched
    expect(p.unlocked).toBe(0);
  });

  it('the last foe finishes the saga', () => {
    const last = SAGA[SAGA.length - 1];
    const p = recordResult({ ...freshProgress(), unlocked: SAGA.length - 1 }, last, true);
    expect(p.unlocked).toBe(SAGA.length - 1);
    expect(sagaDone(p)).toBe(true);
  });

  it('trials build a streak and a loss resets it with a new run', () => {
    let p = { ...freshProgress(), trialSeed: 42 };
    p = recordResult(p, currentTrial(p), true);
    p = recordResult(p, currentTrial(p), true);
    expect(p.streak).toBe(2);
    expect(p.bestStreak).toBe(2);
    // a rematch of an old trial foe does not count
    expect(recordResult(p, trialFoe(42, 0), true).streak).toBe(2);
    const lost = recordResult(p, currentTrial(p), false);
    expect(lost.streak).toBe(0);
    expect(lost.bestStreak).toBe(2);
    expect(lost.trialSeed).not.toBe(42);
  });

  it('trial foes are deterministic per seed and valid', () => {
    expect(trialFoe(123, 4)).toEqual(trialFoe(123, 4));
    const names = new Set<string>();
    for (let seed = 1; seed < 80; seed++) {
      for (const streak of [0, 3, 12]) {
        const f = trialFoe(seed, streak);
        expect(new Set(f.runes).size).toBe(3);
        for (const r of f.runes) expect(POWER_IDS).toContain(r);
        for (const h of f.hp) expect(h >= 1 && h <= MAX_HP).toBe(true);
        names.add(`${foeText(f).name}|${f.runes.join()}`);
      }
    }
    expect(names.size).toBeGreaterThan(150);
    expect(trialFoe(9, 10).strength).toBeGreaterThan(trialFoe(9, 0).strength);
  });

  it('trial scaling stays in range and the player is never handicapped', () => {
    for (let s = 0; s <= 40; s++) {
      expect(trialStrength(s)).toBeGreaterThanOrEqual(0.9);
      expect(trialStrength(s)).toBeLessThanOrEqual(2);
      expect(trialFoeHp(s)).toBeGreaterThanOrEqual(12);
      expect(trialFoeHp(s)).toBeLessThanOrEqual(14);
      expect(trialFoe(3, s).hp[0]).toBe(MAX_HP);
    }
    expect(trialStrength(100)).toBe(2);
    // edges: ~1 in 4 foes brings a purse, the big one only from streak 6
    const early = Array.from({ length: 400 }, (_, i) => trialFoe(i + 1, 0));
    const withPurse = early.filter((f) => f.tokens).length;
    expect(withPurse).toBeGreaterThan(50);
    expect(withPurse).toBeLessThan(150);
    expect(early.every((f) => !f.tokens || f.tokens[1] === 2)).toBe(true);
    expect(Array.from({ length: 400 }, (_, i) => trialFoe(i + 1, 8)).some((f) => f.tokens?.[1] === 4)).toBe(true);
    expect(new Set(early.map((f) => foeText(f).blurb)).size).toBeGreaterThanOrEqual(20);
  });

  it('trials open with the second chapter done', () => {
    const p = freshProgress();
    expect(trialsOpen(p)).toBe(false);
    const five = SAGA.slice(0, TRIALS_AFTER).reduce((q, f) => recordResult(q, f, true), p);
    expect(trialsOpen(five)).toBe(false);
    expect(trialsOpen(recordResult(five, SAGA[TRIALS_AFTER], true))).toBe(true);
    expect(sagaBeaten(five)).toBe(TRIALS_AFTER);
  });

  // the 13 foes of the Saga as it was, in order: what an old save's `unlocked` counts
  const OLD = ['gunnvald', 'solvi', 'eyolf', 'ragna', 'viglaf', 'hallvard', 'ingvild', 'groa', 'ulfrik', 'sveinn', 'harek', 'sigrun', 'hrimgar'];
  const oldSave = (n: number, more = {}) => ({
    unlocked: Math.min(n, OLD.length - 1),
    wins: Object.fromEntries(OLD.slice(0, n).map((id) => [id, 1])),
    streak: 0,
    bestStreak: 0,
    trialSeed: 7,
    ...more,
  });
  const at = (id: string) => SAGA.findIndex((f) => f.id === id);

  it('a save of the 13-foe Saga keeps its wins and the furthest foe at every step', () => {
    for (let n = 0; n <= OLD.length; n++) {
      const s = sanitize(oldSave(n));
      for (const id of OLD.slice(0, n + 1)) expect(s.unlocked, `${n} ${id}`).toBeGreaterThanOrEqual(at(id));
      expect(sagaBeaten(s)).toBe(n);
      if (n >= 6) expect(trialsOpen(s), `${n}`).toBe(true);
      // the next foe is one never beaten, and never further than one step past the old front
      expect(s.wins[nextSagaFoe(s)!.id]).toBeUndefined();
      expect(s.unlocked).toBeLessThanOrEqual(at(OLD[Math.min(n, OLD.length - 1)]) + 1);
    }
  });

  it('whoever finished the old Saga stands at chapter 5 and is remembered as a veteran', () => {
    mem.set(STORAGE_KEY, JSON.stringify(oldSave(13, { streak: 4, bestStreak: 9 })));
    const p = loadProgress();
    expect(p.veteran).toBe(true);
    expect(SAGA[p.unlocked].id).toBe('varga');
    expect(nextSagaFoe(p)?.id).toBe('varga');
    expect(CHAPTERS.map((c) => chapterDone(p, c))).toEqual([true, true, true, true, false, false]);
    expect([p.streak, p.bestStreak, p.trialSeed]).toEqual([4, 9, 7]);
    expect(sagaDone(p)).toBe(false);
    // booking a fight writes the new form; being a veteran survives it
    recordOutcome(SAGA[p.unlocked], true);
    const q = loadProgress();
    expect(q.veteran).toBe(true);
    expect(SAGA[q.unlocked].id).toBe('thorkel');
    // a new player who beats Hrimgar is no veteran
    mem.clear();
    saveProgress({ ...freshProgress(), unlocked: at('hrimgar') });
    recordOutcome(SAGA[at('hrimgar')], true);
    expect(loadProgress().veteran).toBeUndefined();
  });

  it('reads saves older than that ladder, and the front of a newer one, by wins', () => {
    // `unlocked` pointed past foes that now sit elsewhere: a beaten foe never locks again
    expect(sanitize({ unlocked: 3, wins: { gunnvald: 1, groa: 2 } }).unlocked).toBe(at('groa') + 1);
    expect(sanitize({ unlocked: 2, wins: {} }).unlocked).toBe(at('eyolf'));
    expect(sanitize({ unlocked: 0, wins: { skuld: 1 } }).unlocked).toBe(SAGA.length - 1);
    expect(sanitize({ streak: 5, bestStreak: 2 }).bestStreak).toBe(5);
    expect(sanitize({ unlocked: 40, front: 'someone-new', wins: { ragna: 1 } }).unlocked).toBe(at('viglaf'));
    // the front is kept by id, whatever the number says
    expect(sanitize({ unlocked: 3, front: 'sigrun', wins: {} }).unlocked).toBe(at('sigrun'));
    saveProgress({ ...freshProgress(), unlocked: 11 });
    expect(JSON.parse(mem.get(STORAGE_KEY)!).front).toBe(SAGA[11].id);
  });

  it('after a win leads on to foes not beaten yet, the ones passed by last', () => {
    const veteran = sanitize(oldSave(13));
    expect(foeAfter(veteran, SAGA[0])?.id).toBe('finn');
    // everything ahead is beaten: back to the first foe that was passed by
    const all = (skip: string[]) => ({ ...veteran, unlocked: 26, wins: Object.fromEntries(SAGA.filter((f) => !skip.includes(f.id)).map((f) => [f.id, 1])) });
    expect(foeAfter(all(['finn', 'bruni']), SAGA[26])?.id).toBe('finn');
    expect(nextSagaFoe(all(['bruni']))?.id).toBe('bruni');
    expect(nextSagaFoe(all([]))).toBeNull();
    expect(foeAfter(all([]), SAGA[26])).toBeUndefined();
    expect(foeAfter(all([]), SAGA[3])).toBe(SAGA[4]);
  });

  it('trial and daily foes are the same as ever for a seed and a date', () => {
    const made: unknown[] = [];
    for (let s = 1; s < 60; s++) for (let k = 0; k < 14; k++) made.push(trialFoe(s * 7919, k));
    for (let d = 0; d < 400; d++) made.push(dailyFoes(shiftDateKey('2026-12-01', d)));
    // FNV-1a over everything a generated foe is, taken before the Saga grew
    let h = 2166136261;
    for (const ch of JSON.stringify(made)) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
    expect((h >>> 0).toString(16)).toBe('4ee38dcb');
  });

  it('records with before/after, forfeits as a loss, and resets', () => {
    let p = { ...freshProgress(), trialSeed: 42 };
    p = recordResult(recordResult(p, currentTrial(p), true), currentTrial(recordResult(p, currentTrial(p), true)), true);
    saveProgress(p);
    expect(loadProgress().streak).toBe(2);
    const won = recordOutcome(currentTrial(p), true);
    expect(won.before.streak).toBe(2);
    expect(won.after.streak).toBe(3);
    expect(won.after.bestStreak).toBe(3);
    const left = recordForfeitFor(currentTrial(won.after));
    expect(left.before.streak).toBe(3);
    expect(left.after.streak).toBe(0);
    expect(left.after.bestStreak).toBe(3);
    expect(loadProgress().streak).toBe(0);
    // a saga forfeit changes nothing but is harmless
    expect(recordForfeitFor(SAGA[0]).after.unlocked).toBe(0);
    expect(recordOutcome(SAGA[0], true).after.unlocked).toBe(1);
    expect(mem.has(STORAGE_KEY)).toBe(true);
    mem.set(STORY_KEY, '{}');
    resetCampaignProgress();
    expect(mem.has(STORAGE_KEY)).toBe(false);
    expect(mem.has(STORY_KEY)).toBe(false);
    expect(loadProgress().unlocked).toBe(0);
  });

  it('sanitizes stored progress', () => {
    expect(sanitize(null).unlocked).toBe(0);
    const s = sanitize({ unlocked: 999, wins: { a: 2, b: -1, c: 'x' }, streak: -3, bestStreak: 4.7, trialSeed: 'no' });
    // without a front it is a place on the old, shorter ladder
    expect(s.unlocked).toBe(at('hrimgar'));
    expect(s.wins).toEqual({ a: 2 });
    expect(s.streak).toBe(0);
    expect(s.bestStreak).toBe(4);
    expect(s.trialSeed).toBeGreaterThan(0);
  });

  it('every foe has a battle line', () => {
    for (const f of SAGA) expect(foeText(f).taunt.length).toBeGreaterThan(5);
    expect(foeText(trialFoe(5, 2)).taunt).toBeTruthy();
    expect(foeText(dailyFoe('2026-01-01', 0)).taunt).toBeTruthy();
  });
});

describe('daily challenge', () => {
  it('date keys are local YYYY-MM-DD and shift across months and years', () => {
    expect(dateKey(new Date(2026, 0, 5, 23, 59))).toBe('2026-01-05');
    expect(dateKey(new Date(2026, 11, 31, 0, 1))).toBe('2026-12-31');
    expect(shiftDateKey('2026-03-01', -1)).toBe('2026-02-28');
    expect(shiftDateKey('2024-03-01', -1)).toBe('2024-02-29');
    expect(shiftDateKey('2026-12-31', 1)).toBe('2027-01-01');
    expect(shiftDateKey('2027-01-01', -1)).toBe('2026-12-31');
  });

  it('foes made from a big seed do not repeat', () => {
    const look = (f: ReturnType<typeof dailyFoe>) => JSON.stringify([f.gen, f.runes]);
    const days = Array.from({ length: 365 }, (_, i) => shiftDateKey('2026-01-01', i));
    for (const d of days) expect(new Set(dailyFoes(d).map(look)).size).toBe(DAILY_FIGHTS);
    for (const seed of [874776006, 999999999, 1e9]) {
      expect(new Set(Array.from({ length: 13 }, (_, s) => look(trialFoe(seed, s)))).size).toBe(13);
    }
    // the slots of a day are not tied to each other: all themes follow each other
    const pairs = days.map((d) => dailyFoes(d).map((f) => f.gen?.theme));
    expect(pairs.filter(([a, b]) => a === b).length).toBeLessThan(365 / 3);
  });

  it('the same date gives the same three foes everywhere, other dates differ', () => {
    const key = '2026-12-09';
    expect(dateSeed(key)).toBe(dateSeed(key));
    expect(dateSeed(key)).toBeGreaterThan(0);
    expect(dailyFoes(key)).toEqual(dailyFoes(key));
    const foes = dailyFoes(key);
    expect(foes).toHaveLength(DAILY_FIGHTS);
    foes.forEach((f, i) => {
      expect(f.kind).toBe('daily');
      expect(f.day).toBe(key);
      expect(f.index).toBe(i);
      expect(f.strength).toBe(DAILY_STRENGTHS[i]);
      expect(f.hp[0]).toBe(MAX_HP);
      expect(f.tokens).toBeUndefined();
      expect(new Set(f.runes).size).toBe(3);
    });
    expect(new Set(foes.map((f) => f.id)).size).toBe(3);
    // a month of days: seeds and line-ups vary
    const days = Array.from({ length: 30 }, (_, i) => shiftDateKey('2026-12-01', i));
    expect(new Set(days.map(dateSeed)).size).toBe(30);
    expect(new Set(days.map((d) => foeText(dailyFoe(d, 0)).name + dailyFoe(d, 0).runes.join())).size).toBeGreaterThan(20);
  });

  it('slots are fought once, in order, and only on their day', () => {
    const day = '2026-12-09';
    let p = freshDaily(day);
    expect(currentDaily(p)?.id).toBe(dailyFoe(day, 0).id);
    // out of order or another day: nothing changes
    expect(recordDaily(p, dailyFoe(day, 1), true)).toBe(p);
    expect(recordDaily(p, dailyFoe('2026-12-08', 0), true)).toBe(p);
    expect(recordDaily(p, SAGA[0], true)).toBe(p);
    p = recordDaily(p, dailyFoe(day, 0), false);
    p = recordDaily(p, dailyFoe(day, 1), true);
    // the same slot again does not count twice
    expect(recordDaily(p, dailyFoe(day, 1), true)).toBe(p);
    p = recordDaily(p, dailyFoe(day, 2), true);
    expect(p.results).toEqual([false, true, true]);
    expect(dailyWins(p)).toBe(2);
    expect(currentDaily(p)).toBeNull();
    // two wins on one day are one day of the streak
    expect(p.streak).toBe(1);
  });

  it('the streak counts consecutive days with at least one win', () => {
    const win = (q: ReturnType<typeof freshDaily>, day: string) => recordDaily(sanitizeDaily(q, day), dailyFoe(day, 0), true);
    const lose = (q: ReturnType<typeof freshDaily>, day: string) =>
      recordDaily(sanitizeDaily(q, day), dailyFoe(day, 0), false);
    let p = freshDaily('2026-12-01');
    p = win(p, '2026-12-01');
    p = win(p, '2026-12-02');
    p = win(p, '2026-12-03');
    expect(p.streak).toBe(3);
    expect(dailyStreak(p, '2026-12-03')).toBe(3);
    // still alive the next day until it is played
    expect(dailyStreak(p, '2026-12-04')).toBe(3);
    // a day with only a loss does not extend it, a skipped day breaks it
    p = lose(p, '2026-12-04');
    expect(p.streak).toBe(3);
    expect(dailyStreak(p, '2026-12-05')).toBe(0);
    p = win(p, '2026-12-05');
    expect(p.streak).toBe(1);
    expect(p.bestStreak).toBe(3);
    // across a month boundary
    let q = win(freshDaily('2026-11-30'), '2026-11-30');
    q = win(q, '2026-12-01');
    expect(q.streak).toBe(2);
  });

  it('a new day starts with no fights but keeps the streak; bad data is cleaned', () => {
    const p = { ...freshDaily('2026-12-08'), results: [true, false], streak: 4, bestStreak: 6, lastWin: '2026-12-08' };
    const next = sanitizeDaily(JSON.parse(JSON.stringify(p)), '2026-12-09');
    expect(next.date).toBe('2026-12-09');
    expect(next.results).toEqual([]);
    expect(next.streak).toBe(4);
    expect(next.bestStreak).toBe(6);
    expect(sanitizeDaily({ date: '2026-12-09', results: [1, true, 'x', true, true], streak: -2, lastWin: 'nope' }, '2026-12-09')).toEqual({
      date: '2026-12-09',
      results: [false, true, false],
      streak: 0,
      bestStreak: 0,
      lastWin: '',
    });
    expect(sanitizeDaily(null, '2026-12-09')).toEqual(freshDaily('2026-12-09'));
  });

  it('records through recordOutcome, forfeits use up the slot, a fight across midnight counts', () => {
    const day = '2026-12-09';
    const won = recordOutcome(dailyFoe(day, 0), true, day);
    expect(won.daily?.after.results).toEqual([true]);
    // the saga and trials are untouched
    expect(won.after).toEqual(won.before);
    const left = recordForfeitFor(dailyFoe(day, 1), day);
    expect(left.daily?.after.results).toEqual([true, false]);
    expect(loadDaily(day).results).toEqual([true, false]);
    expect(mem.has(DAILY_KEY)).toBe(true);
    // the last fight started before midnight and ended after it: booked on its own day
    const late = recordOutcome(dailyFoe(day, 2), true, shiftDateKey(day, 1));
    expect(late.daily?.after.date).toBe(day);
    expect(late.daily?.after.results).toEqual([true, false, true]);
    // next day: fresh slots, streak alive
    const tomorrow = loadDaily(shiftDateKey(day, 1));
    expect(tomorrow.results).toEqual([]);
    expect(dailyStreak(tomorrow, tomorrow.date)).toBe(1);
    // once a newer day is on record, an old foe changes nothing
    saveDaily(recordDaily(tomorrow, dailyFoe(tomorrow.date, 0), true));
    const stale = recordOutcome(dailyFoe(day, 0), true, tomorrow.date);
    expect(stale.daily?.after).toBe(stale.daily?.before);
    expect(loadDaily(tomorrow.date).streak).toBe(2);
  });

  it('a clock set back neither rewinds the streak nor overwrites a newer day', () => {
    // the last win is on a later day than the fight being recorded
    const ahead = { ...freshDaily('2026-12-09'), streak: 3, bestStreak: 3, lastWin: '2026-12-10' };
    const p = recordDaily(ahead, dailyFoe('2026-12-09', 0), true);
    expect(p.results).toEqual([true]);
    expect(p.streak).toBe(3);
    expect(p.lastWin).toBe('2026-12-10');
    // the saved record is from tomorrow by the (wrong) clock: nothing is written
    const saved = { ...freshDaily('2026-12-10'), results: [true], streak: 3, bestStreak: 3, lastWin: '2026-12-10' };
    saveDaily(saved);
    const r = recordOutcome(dailyFoe('2026-12-09', 0), false, '2026-12-09');
    expect(r.daily?.after).toBe(r.daily?.before);
    expect(JSON.parse(mem.get(DAILY_KEY)!)).toEqual(saved);
  });
});
