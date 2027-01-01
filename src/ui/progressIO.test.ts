import { describe, expect, it } from 'vitest';
import { ImportError, QR_MAX, applyProgress, collectKeys, extractCode, isGameKey, packProgress, localDay, parseDay, qrData, toB64url, unpackProgress } from './progressIO';
import { addGame, emptyStats, parseStats } from './stats';
import { SAGA, STORY_KEY, sanitize, trialsOpen } from '../engine/campaign';
import { COSMETICS } from './cosmetics';
import { SCENE_IDS } from './story';
import { ACHIEVEMENTS } from './achievements';
import { POWER_IDS } from '../engine/data';

class MemStore {
  m = new Map<string, string>();
  get length() {
    return this.m.size;
  }
  key(i: number) {
    return [...this.m.keys()][i] ?? null;
  }
  getItem(k: string) {
    return this.m.get(k) ?? null;
  }
  setItem(k: string, v: string) {
    this.m.set(k, String(v));
  }
  removeItem(k: string) {
    this.m.delete(k);
  }
  clear() {
    this.m.clear();
  }
}

const sample = {
  'rf-stats': JSON.stringify({ v: 1, streak: 3, recent: Array.from({ length: 20 }, (_, i) => ({ opponent: 'Бот', rounds: i })) }),
  'rf-achievements': JSON.stringify({ first: '2026-01-01T00:00:00.000Z' }),
  'rf-campaign': JSON.stringify({ wins: { gunnvald: 1 }, streak: 2 }),
  'rf-name1': 'Сігрід ᛟ',
  'runefall-speed': '1.5',
};

const b64 = (s: string) => toB64url(new TextEncoder().encode(s));

describe('progress export/import', () => {
  it('picks only game keys', () => {
    expect(isGameKey('rf-stats')).toBe(true);
    expect(isGameKey('runefall-table')).toBe(true);
    expect(isGameKey('rf-chunk-reload')).toBe(false);
    expect(isGameKey('runefall-duel-123')).toBe(false);
    expect(isGameKey('other')).toBe(false);
    const s = new MemStore();
    s.setItem('rf-stats', '{}');
    s.setItem('foo', 'x');
    expect(collectKeys(s as unknown as Storage)).toEqual({ 'rf-stats': '{}' });
  });

  it('the QR variant drops only the recent games and fits a QR for a well-played save', async () => {
    let st = emptyStats();
    for (let i = 0; i < 60; i++)
      st = addGame(st, {
        record: { date: new Date(Date.UTC(2026, 10, 1, 0, i * 7)).toISOString(), mode: 'bot', level: 'normal', opponent: `Бот ${i}`, result: i % 3 ? 'win' : 'loss', winner: 'Я', rounds: 5 + (i % 6), hp: [i % 15, 0] },
        drafted: [POWER_IDS[i % POWER_IDS.length], POWER_IDS[(i + 3) % POWER_IDS.length], POWER_IDS[(i + 7) % POWER_IDS.length]],
        cast: [POWER_IDS[i % POWER_IDS.length]],
      });
    const data = {
      'rf-stats': JSON.stringify(st),
      'rf-campaign': JSON.stringify({ unlocked: 10, wins: Object.fromEntries(SAGA.slice(0, 10).map((f, i) => [f.id, 1 + i])), streak: 4, bestStreak: 9, trialSeed: 912345678 }),
      'rf-achievements': JSON.stringify(Object.fromEntries(ACHIEVEMENTS.slice(0, 20).map((a, i) => [a.id, new Date(Date.UTC(2026, 10, 1 + i, 13, i)).toISOString()]))),
      'rf-daily': JSON.stringify({ date: '2026-12-09', results: [true, false], streak: 5, bestStreak: 8, lastWin: '2026-12-09' }),
      'rf-cosmetics-seen': JSON.stringify(['oak', 'iron', 'pearl', 'frost']),
      'rf-name1': 'Сігрід',
      'rf-name2': 'Гравець 2',
      'rf-bot': 'normal',
      'runefall-table': 'oak',
      'runefall-dice': 'iron',
      'runefall-speed': '2',
    };
    const small = qrData(data);
    expect(parseStats(small['rf-stats']).recent).toEqual([]);
    expect({ ...parseStats(small['rf-stats']), recent: st.recent }).toEqual(st);
    expect(Object.values(JSON.parse(small['rf-achievements']) as object)).toContain('2026-11-01');
    expect({ ...small, 'rf-stats': data['rf-stats'], 'rf-achievements': data['rf-achievements'] }).toEqual(data);
    const link = `https://runefall.example/?import=${await packProgress(small, '2026-12-09T10:00:00.000Z')}`;
    expect(link.length).toBeLessThanOrEqual(QR_MAX);
    expect(qrData({ 'rf-stats': 'nope' })).toEqual({ 'rf-stats': 'nope' });
  });

  it('a finished Saga with its whole story still fits a QR', async () => {
    const ids = SAGA.map((f) => f.id);
    const data = {
      'rf-campaign': JSON.stringify({ unlocked: 26, front: 'skuld', wins: Object.fromEntries(ids.map((id, i) => [id, 1 + (i % 4)])), streak: 4, bestStreak: 19, trialSeed: 912345678, veteran: true }),
      [STORY_KEY]: JSON.stringify({ seen: SCENE_IDS, lost: Object.fromEntries(ids.map((id, i) => [id, 1 + (i % 5)])), hp: Object.fromEntries(ids.map((id, i) => [id, 1 + (i % 15)])) }),
      'rf-achievements': JSON.stringify(Object.fromEntries(ACHIEVEMENTS.map((a, i) => [a.id, new Date(Date.UTC(2026, 10, 1 + i, 13, i)).toISOString()]))),
      'rf-cosmetics-seen': JSON.stringify(COSMETICS.map((c) => c.id)),
      'rf-daily': JSON.stringify({ date: '2026-12-09', results: [true, false], streak: 5, bestStreak: 8, lastWin: '2026-12-09' }),
      'rf-name1': 'Сігрід',
    };
    expect(Object.keys(data).every(isGameKey)).toBe(true);
    const link = `https://runefall.example/?import=${await packProgress(qrData(data), '2026-12-09T10:00:00.000Z')}`;
    expect(link.length).toBeLessThanOrEqual(QR_MAX);
  });

  it('a code made before the Saga grew brings everything along', async () => {
    const old = { unlocked: 12, wins: { gunnvald: 2, ragna: 1, hallvard: 1, hrimgar: 3 }, streak: 2, bestStreak: 11, trialSeed: 99 };
    const s = new MemStore();
    s.setItem(STORY_KEY, '{"seen":["prologue"]}');
    applyProgress(await unpackProgress(await packProgress({ 'rf-campaign': JSON.stringify(old) })), s as unknown as Storage);
    const p = sanitize(JSON.parse(s.getItem('rf-campaign')!));
    expect(p).toMatchObject({ wins: old.wins, streak: 2, bestStreak: 11, trialSeed: 99, veteran: true });
    expect(SAGA[p.unlocked].id).toBe('varga');
    expect(trialsOpen(p)).toBe(true);
    // the story of the other save does not stay behind
    expect(s.getItem(STORY_KEY)).toBeNull();
  });

  it('round-trips (compressed, with unicode)', async () => {
    const code = await packProgress(sample, '2026-12-09T10:00:00.000Z');
    expect(code).toMatch(/^RF1[zp][A-Za-z0-9_-]+$/);
    expect(code.startsWith('RF1z')).toBe(true); // repetitive JSON compresses
    const p = await unpackProgress(code);
    expect(p.data).toEqual(sample);
    expect(p.at).toBe('2026-12-09T10:00:00.000Z');
  });

  it('accepts a plain (uncompressed) code, whitespace and a whole link', async () => {
    const json = JSON.stringify({ app: 'runefall', v: 1, at: '', data: { 'rf-name1': 'Ейрік' } });
    const code = 'RF1p' + b64(json);
    expect((await unpackProgress(`  ${code.slice(0, 10)}\n${code.slice(10)} `)).data).toEqual({ 'rf-name1': 'Ейрік' });
    expect(extractCode(`https://x.app/?import=${code}`)).toBe(code);
    expect((await unpackProgress(`https://x.app/?import=${code}`)).data['rf-name1']).toBe('Ейрік');
  });

  it('rejects garbage', async () => {
    const bad = [
      '',
      'hello',
      'RF1x' + b64('{}'),
      'RF2z' + b64('{}'),
      'RF1p!!!!',
      'RF1p' + b64('not json'),
      'RF1p' + b64('[]'),
      'RF1p' + b64(JSON.stringify({ app: 'other', v: 1, data: { 'rf-a': '1' } })),
      'RF1p' + b64(JSON.stringify({ app: 'runefall', v: 99, data: { 'rf-a': '1' } })),
      'RF1p' + b64(JSON.stringify({ app: 'runefall', v: 1, data: { evil: '1' } })),
      'RF1p' + b64(JSON.stringify({ app: 'runefall', v: 1, data: { 'rf-a': 5 } })),
      'RF1p' + b64(JSON.stringify({ app: 'runefall', v: 1, data: {} })),
      'RF1z' + b64('definitely not deflate'),
    ];
    for (const c of bad) await expect(unpackProgress(c), c).rejects.toBeInstanceOf(ImportError);
  });

  it('import replaces the old saves', async () => {
    const s = new MemStore();
    s.setItem('rf-stats', 'old');
    s.setItem('rf-campaign', 'old');
    s.setItem('runefall-duel-9', 'keep');
    s.setItem('other', 'keep');
    const p = await unpackProgress(await packProgress({ 'rf-stats': 'new' }));
    expect(applyProgress(p, s as unknown as Storage)).toBe(true);
    expect(Object.fromEntries(s.m)).toEqual({ 'rf-stats': 'new', 'runefall-duel-9': 'keep', other: 'keep' });
  });

  it('restores the old saves if writing fails', async () => {
    const s = new MemStore();
    s.setItem('rf-stats', 'old');
    const orig = s.setItem.bind(s);
    let fail = true;
    s.setItem = (k, v) => {
      if (fail && v === 'b') throw new Error('quota');
      orig(k, v);
    };
    expect(applyProgress({ app: 'runefall', v: 1, at: '', data: { 'rf-a': 'a', 'rf-b': 'b' } }, s as unknown as Storage)).toBe(false);
    fail = false;
    expect(Object.fromEntries(s.m)).toEqual({ 'rf-stats': 'old' });
  });
});

describe('achievement days', () => {
  it('reads a bare day as that local calendar day (not UTC midnight)', () => {
    const d = parseDay('2026-11-01');
    expect([d.getFullYear(), d.getMonth(), d.getDate(), d.getHours()]).toEqual([2026, 10, 1, 12]);
    expect(parseDay('2026-11-01T13:00:00.000Z').toISOString()).toBe('2026-11-01T13:00:00.000Z');
  });

  it('trims a timestamp to its local day, and back to the same day', () => {
    const local = new Date(2026, 10, 1, 0, 30); // just after local midnight
    expect(localDay(local.toISOString())).toBe('2026-11-01');
    expect(parseDay(localDay(local.toISOString())).getDate()).toBe(1);
    expect(localDay('nope')).toBe('nope');
  });
});
