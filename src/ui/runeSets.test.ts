import { beforeEach, describe, expect, it } from 'vitest';
import { POWER_IDS } from '../engine/data';
import { MAX_SETS, addSet, loadSets, removeSet, sameSet } from './runeSets';

const mem = new Map<string, string>();
globalThis.localStorage = {
  getItem: (k: string) => mem.get(k) ?? null,
  setItem: (k: string, v: string) => void mem.set(k, v),
  removeItem: (k: string) => void mem.delete(k),
  clear: () => mem.clear(),
  key: () => null,
  length: 0,
} as Storage;

const [a, b, c, d] = POWER_IDS;

describe('rune sets', () => {
  beforeEach(() => mem.clear());

  it('saves, reloads and removes a set', () => {
    let sets = addSet(loadSets(), [a, b, c]);
    expect(loadSets()).toEqual([[a, b, c]]);
    sets = removeSet(sets, [c, b, a]);
    expect(sets).toEqual([]);
    expect(loadSets()).toEqual([]);
  });

  it('ignores duplicates in any order, incomplete picks and a full list', () => {
    let sets = addSet([], [a, b, c]);
    expect(addSet(sets, [c, a, b])).toBe(sets);
    expect(addSet(sets, [a, b])).toBe(sets);
    expect(addSet(sets, [a, a, b])).toBe(sets);
    sets = Array.from({ length: MAX_SETS }, (_, i) => [POWER_IDS[i], POWER_IDS[i + 1], POWER_IDS[i + 2]]);
    expect(addSet(sets, [a, c, d])).toBe(sets);
  });

  it('drops broken or unknown entries on load', () => {
    mem.set('rf-rune-sets', JSON.stringify([[a, b, c], ['nope', a, b], [a, b], [b, c, a], 7]));
    expect(loadSets()).toEqual([[a, b, c]]);
    mem.set('rf-rune-sets', '{bad json');
    expect(loadSets()).toEqual([]);
  });

  it('compares sets by runes, not order', () => {
    expect(sameSet([a, b, c], [c, b, a])).toBe(true);
    expect(sameSet([a, b, c], [a, b, d])).toBe(false);
  });
});
