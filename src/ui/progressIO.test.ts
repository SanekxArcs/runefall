import { describe, expect, it } from 'vitest';
import { ImportError, applyProgress, collectKeys, extractCode, isGameKey, packProgress, toB64url, unpackProgress } from './progressIO';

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
