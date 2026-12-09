import { beforeEach, describe, expect, it } from 'vitest';

// node has no localStorage: a tiny in-memory one (set before the modules read it)
const mem = new Map<string, string>();
Object.assign(globalThis, {
  localStorage: {
    getItem: (k: string) => mem.get(k) ?? null,
    setItem: (k: string, v: string) => void mem.set(k, String(v)),
    removeItem: (k: string) => void mem.delete(k),
    clear: () => mem.clear(),
  },
});

const { SAGA, STORAGE_KEY } = await import('../engine/campaign');
const { ACHIEVEMENTS, ACH_KEY } = await import('./achievements');
const { DICE_SKINS } = await import('../three/diceSkins');
const C = await import('./cosmetics');
const P = await import('./prefs');

const win = (...ids: string[]) => mem.set(STORAGE_KEY, JSON.stringify({ wins: Object.fromEntries(ids.map((i) => [i, 1])) }));

beforeEach(() => mem.clear());

describe('cosmetics catalogue', () => {
  it('has unique ids, a known kind and a name; dice ids are real skins', () => {
    const ids = C.COSMETICS.map((c) => c.id);
    expect(new Set(ids).size).toBe(ids.length);
    for (const c of C.COSMETICS) {
      expect(c.name.length).toBeGreaterThan(2);
      if (c.kind === 'dice') expect(DICE_SKINS).toHaveProperty(c.id);
    }
  });

  it('every Saga foe awards a different cosmetic; the final boss the frost dice', () => {
    const rewards = SAGA.map((f) => C.rewardFor(f.id));
    rewards.forEach((r, i) => expect(r, SAGA[i].id).toBeDefined());
    expect(new Set(rewards.map((r) => r!.id)).size).toBe(SAGA.length);
    expect(C.rewardFor(SAGA[SAGA.length - 1].id)?.id).toBe('frost');
    expect(C.rewardFor('trial-1-0')).toBeUndefined();
    expect(C.rewardFor('gunnvald')?.source).toBe('Сага: Гуннвальд Сіть');
  });

  it('achievement sources name real achievements', () => {
    const fromAch = C.COSMETICS.filter((c) => c.source.startsWith('Досягнення'));
    expect(fromAch.length).toBeGreaterThanOrEqual(2);
    for (const c of fromAch) expect(ACHIEVEMENTS.some((a) => c.source.includes(a.name))).toBe(true);
  });
});

describe('unlocking', () => {
  it('starters are open, the rest locked on a fresh device', () => {
    expect(C.COSMETICS.filter((c) => C.isUnlocked(c.id)).map((c) => c.id).sort()).toEqual(['bone', 'cloth', 'oak']);
    expect(C.isUnlocked('nope')).toBe(false);
  });

  it('opens by Saga wins and by achievements; tolerates junk storage', () => {
    win('ragna');
    mem.set(ACH_KEY, JSON.stringify({ flawless: '2026-01-01' }));
    expect(C.isUnlocked('iron')).toBe(true);
    expect(C.isUnlocked('pearl')).toBe(true);
    expect(C.isUnlocked('gold')).toBe(false);
    mem.set(STORAGE_KEY, '{not json');
    mem.set(ACH_KEY, '[1,2]');
    expect(C.isUnlocked('iron')).toBe(false);
    expect(C.isUnlocked('pearl')).toBe(false);
  });

  it('announces each unlock once, and again after it was lost and re-earned', () => {
    expect(C.newlyUnlocked()).toEqual([]);
    win('solvi');
    expect(C.newlyUnlocked().map((c) => c.id)).toEqual(['wool']);
    expect(C.newlyUnlocked()).toEqual([]);
    mem.delete(STORAGE_KEY);
    expect(C.newlyUnlocked()).toEqual([]);
    win('solvi');
    expect(C.newlyUnlocked().map((c) => c.id)).toEqual(['wool']);
  });

  it('checkCosmeticUnlocks only consumes news while someone listens', () => {
    win('eyolf');
    expect(C.checkCosmeticUnlocks()).toEqual([]);
    const got: string[] = [];
    const off = C.onCosmeticUnlock((c) => got.push(c.name));
    expect(C.checkCosmeticUnlocks().map((c) => c.id)).toEqual(['fur']);
    expect(got).toEqual(['Ведмеже хутро']);
    off();
  });
});

describe('look prefs', () => {
  it('cannot pick a locked look and falls back to the starter when it locks again', () => {
    P.setDice('gold');
    expect(P.getDice()).toBe('bone');
    win('hrimgar');
    let heard = '';
    const off = P.onDice((d) => (heard = d));
    P.setDice('frost');
    expect(heard).toBe('frost');
    expect(P.getDice()).toBe('frost');
    expect(mem.get('runefall-dice')).toBe('frost');
    mem.delete(STORAGE_KEY);
    expect(P.getDice()).toBe('bone');
    off();
    P.setTable('ice');
    expect(P.getTable()).toBe('cloth');
    P.setTable('oak');
    expect(P.getTable()).toBe('oak');
  });
});
