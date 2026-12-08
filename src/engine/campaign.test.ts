import { describe, expect, it } from 'vitest';
import { POWER_IDS, MAX_HP } from './data';
import { SAGA, freshProgress, recordResult, sanitize, trialFoe, currentTrial, sagaDone } from './campaign';

describe('campaign', () => {
  it('saga foes are valid and get stronger', () => {
    expect(SAGA.length).toBeGreaterThanOrEqual(12);
    expect(SAGA.length).toBeLessThanOrEqual(15);
    expect(new Set(SAGA.map((f) => f.id)).size).toBe(SAGA.length);
    SAGA.forEach((f, i) => {
      expect(new Set(f.runes).size).toBe(3);
      for (const r of f.runes) expect(POWER_IDS).toContain(r);
      expect(f.profile.draft).toEqual(f.runes);
      for (const h of f.hp) expect(h >= 1 && h <= MAX_HP).toBe(true);
      if (i) expect(f.strength).toBeGreaterThanOrEqual(SAGA[i - 1].strength);
    });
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
        names.add(`${f.name}|${f.runes.join()}`);
      }
    }
    expect(names.size).toBeGreaterThan(150);
    expect(trialFoe(9, 10).strength).toBeGreaterThan(trialFoe(9, 0).strength);
  });

  it('sanitizes stored progress', () => {
    expect(sanitize(null).unlocked).toBe(0);
    const s = sanitize({ unlocked: 999, wins: { a: 2, b: -1, c: 'x' }, streak: -3, bestStreak: 4.7, trialSeed: 'no' });
    expect(s.unlocked).toBe(SAGA.length - 1);
    expect(s.wins).toEqual({ a: 2 });
    expect(s.streak).toBe(0);
    expect(s.bestStreak).toBe(4);
    expect(s.trialSeed).toBeGreaterThan(0);
  });
});
