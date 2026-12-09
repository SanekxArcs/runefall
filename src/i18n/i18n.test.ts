import { afterEach, describe, expect, it } from 'vitest';
import { DICTS, Key, getLang, pluralIndex, setLang, t, tKey, tn } from './index';
import { uk } from './uk';
import { foeText, powerLevel, powerName, powerText } from './game';
import { POWERS, POWER_IDS } from '../engine/data';
import { GEN_POOLS, SAGA, THEME_POOLS, dailyFoe, trialFoe } from '../engine/campaign';
import { ACHIEVEMENTS } from '../ui/achievements';
import { COSMETICS } from '../ui/cosmetics';

const CYR = /[а-яіїєґ]/i;
const placeholders = (s: string) => [...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]).sort();

afterEach(() => setLang('uk'));

describe('dictionaries', () => {
  it('tests start in Ukrainian', () => {
    expect(getLang()).toBe('uk');
  });

  it('no entry is empty and placeholders are well formed', () => {
    for (const [k, v] of Object.entries(uk)) {
      expect(v.trim(), k).not.toBe('');
      expect(placeholders(v).every((p) => /^\w+$/.test(p)), k).toBe(true);
    }
  });

  it('plural rules: one/few/many', () => {
    expect([1, 2, 4, 5, 11, 12, 21, 22, 25, 111].map((n) => pluralIndex(n, 'uk'))).toEqual([0, 1, 1, 2, 2, 2, 0, 1, 2, 2]);
    expect(tn('cap.trick', 5, { o: 'X' })).toBe('X: 5 кубиків заблоковано');
  });

  it('fills placeholders', () => {
    expect(t('coin.first', { name: 'Ейрік' })).toBe('Перший кидок: Ейрік');
    expect(tKey('no.such.key')).toBe('');
  });
});

describe('game data has text', () => {
  for (const lang of ['uk'] as const) {
    it(`runes (${lang})`, () => {
      setLang(lang);
      for (const id of POWER_IDS) {
        expect(DICTS[lang][`power.${id}.name` as Key], id).toBeTruthy();
        expect(powerName(id)).not.toBe(id);
        expect(powerText(id).length).toBeGreaterThan(5);
        for (const v of POWERS[id].values) {
          const s = powerLevel(id, v);
          expect(s, `${id} ${v}`).toMatch(/\d/);
          expect(s).not.toContain('{');
          expect(s).not.toContain('|');
        }
      }
    });

    it(`achievements (${lang})`, () => {
      setLang(lang);
      for (const a of ACHIEVEMENTS) {
        expect(a.name, a.id).toBeTruthy();
        expect(a.text, a.id).toBeTruthy();
        expect(a.text).not.toContain('{');
      }
    });

    it(`saga foes, generated foes and cosmetics (${lang})`, () => {
      setLang(lang);
      for (const f of SAGA) {
        const ft = foeText(f);
        for (const [field, v] of Object.entries(ft)) if (field !== 'note') expect(v, `${f.id}.${field}`).toBeTruthy();
      }
      const pools: [string, number][] = [...Object.entries(GEN_POOLS), ['theme', THEME_POOLS.length]];
      for (const [pool, size] of pools) {
        for (let i = 0; i < size; i++) expect(tKey(`gen.${pool}.${i}`), `gen.${pool}.${i}`).toBeTruthy();
        expect(tKey(`gen.${pool}.${size}`), `gen.${pool} has more words than the engine picks from`).toBe('');
      }
      for (let seed = 1; seed < 40; seed++) {
        for (const f of [trialFoe(seed, seed % 9), dailyFoe('2026-12-09', seed % 3)]) {
          const ft = foeText(f);
          expect(ft.name.split(' ').length).toBeGreaterThanOrEqual(2);
          expect(ft.title && ft.blurb && ft.taunt && ft.reward).toBeTruthy();
        }
      }
      for (const c of COSMETICS) {
        expect(c.name, c.id).toBeTruthy();
      }
    });
  }

  it('saga foes read in Ukrainian', () => {
    expect(foeText(SAGA[0]).name).toBe('Гуннвальд Сіть');
    expect(foeText(trialFoe(7, 0)).name).toMatch(CYR);
  });
});
