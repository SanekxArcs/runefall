import { afterEach, describe, expect, it } from 'vitest';
import { type Dict, type Lang, firstLang, fmtDec, pluralIndex, quote, setLang, t } from './index';
import { uk } from './uk';
import { en } from './en';
import { pl } from './pl';
import { SCENE_IDS, scenePages } from '../ui/story';
import { foeText } from './game';
import { dailyFoe, trialFoe } from '../engine/campaign';

const marks = (s: string) => [...new Set([...s.matchAll(/\{(\w+)\}/g)].map((m) => m[1]))].sort().join();
const bold = (s: string) => s.split('**').length;
const TRANSLATED: [Lang, Dict, number][] = [
  ['en', en, 2],
  ['pl', pl, 3],
];

describe.each(TRANSLATED)('%s dictionary', (_lang, d, forms) => {
  const all = Object.entries(d) as [keyof Dict, string][];
  it('has every text and nothing else', () => {
    expect(Object.keys(d).sort()).toEqual(Object.keys(uk).sort());
    expect(all.filter(([, v]) => !v.trim()).map(([k]) => k)).toEqual([]);
  });
  it('keeps the placeholders and the bold parts', () => {
    expect(all.filter(([k, v]) => marks(v) !== marks(uk[k])).map(([k]) => k)).toEqual([]);
    expect(all.filter(([k, v]) => bold(v) !== bold(uk[k])).map(([k]) => k)).toEqual([]);
  });
  it('has all plural forms', () => {
    expect(all.filter(([k, v]) => v.includes('|') !== uk[k].includes('|') || (v.includes('|') && v.split('|').length !== forms)).map(([k]) => k)).toEqual([]);
  });
  it('is fully translated and set in proper type', () => {
    expect(all.filter(([, v]) => /[а-яіїєґ]/i.test(v)).map(([k]) => k)).toEqual([]);
    expect(all.filter(([, v]) => /[—–]/.test(v)).map(([k]) => k)).toEqual([]);
    expect(all.filter(([, v]) => /['"]|\.\.\.\.| {2}/.test(v)).map(([k]) => k)).toEqual([]);
  });
  it('story pages fit the screen', () => {
    expect(all.filter(([k, v]) => /^story\..*\.\d+$/.test(k) && v.length > 290).map(([k, v]) => `${k}: ${v.length}`)).toEqual([]);
  });
});

describe('languages', () => {
  afterEach(() => setLang('uk'));

  it('start: the saved one, Ukrainian for old players, the browser one, English', () => {
    expect(firstLang('pl', true, ['en'])).toBe('pl');
    expect(firstLang(null, true, ['en-US'])).toBe('uk');
    expect(firstLang(null, false, ['de-DE', 'pl-PL', 'en'])).toBe('pl');
    expect(firstLang('xx', false, ['de'])).toBe('en');
  });
  it('plural rules', () => {
    expect([1, 2, 5, 12, 21, 22, 1.5].map((n) => pluralIndex(n, 'pl'))).toEqual([0, 1, 2, 2, 2, 1, 1]);
    expect([0, 1, 2, 1.5].map((n) => pluralIndex(n, 'en'))).toEqual([1, 0, 1, 1]);
  });
  it('a switch changes texts, numbers and quotes', async () => {
    await setLang('en');
    expect([t('common.close') === en['common.close'], fmtDec(1.5), quote('He said “no”')]).toEqual([true, '1.5', '“He said ‘no’”']);
    await setLang('pl');
    expect([fmtDec(1.5), quote('Nie')]).toEqual(['1,5', '„Nie”']);
    expect(t('err.title')).toBe('Coś poszło nie tak');
    expect(t('menu.local.short')).toBe('We dwójkę na jednym urządzeniu');
    expect(t('about.title')).toBe('O\u00a0grze');
  });
  it('scenes and made-up foes read whole in every language', async () => {
    for (const l of ['en', 'pl'] as Lang[]) {
      await setLang(l);
      for (const id of SCENE_IDS) for (const p of scenePages(id, { seen: [], lost: {}, hp: {} }, '')) expect(p.text, id).not.toMatch(/[{}]|^$/);
      for (let s = 1; s < 30; s++) for (const f of [trialFoe(s, s % 9), dailyFoe('2027-01-01', s % 3)]) expect(Object.values(foeText(f)).join(' ')).not.toMatch(/[{}|]|undefined/);
    }
  });
});
