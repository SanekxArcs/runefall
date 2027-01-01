// All player-facing text lives in the dictionaries: uk.ts is the original and decides the keys,
// en.ts and pl.ts must have every one of them (the Dict type checks it, dictionaries.test.ts the
// placeholders). Ukrainian is always in the bundle; the others load when they are chosen.
// Pure TS (no React here), so the 3D scene, the share card and the net layer can use `t` too.
import { uk } from './uk';

export const LANGS = ['uk', 'en', 'pl'] as const;
export type Lang = (typeof LANGS)[number];
/** Every language by its own name. */
export const LANG_NAMES: Record<Lang, string> = { uk: 'Українська', en: 'English', pl: 'Polski' };
export const isLang = (x: unknown): x is Lang => (LANGS as readonly unknown[]).includes(x);
export type Key = keyof typeof uk;
export type Dict = Record<Key, string>;
export type Params = Record<string, string | number>;

/** Polish never leaves a one-letter word at the end of a line: it is tied to the next one. */
const tied = (d: Dict) => Object.fromEntries(Object.entries(d).map(([k, v]) => [k, v.replace(/(?<=^|[\s(„«])([aiouwz]) /giu, '$1\u00a0')])) as Dict;

const LANG_KEY = 'rf-lang';
const load: Record<Lang, () => Promise<Dict>> = {
  uk: () => Promise.resolve(uk),
  en: () => import('./en').then((m) => m.en),
  pl: () => import('./pl').then((m) => tied(m.pl)),
};

let lang: Lang = 'uk';
let dict: Dict = uk;
const listeners = new Set<(l: Lang) => void>();

export const getLang = (): Lang => lang;

/** Called after every language change. Returns unsubscribe. */
export function onLang(f: (l: Lang) => void) {
  listeners.add(f);
  return () => {
    listeners.delete(f);
  };
}

/** The newest request wins when two languages are tapped in a row. */
let asked = 0;
async function use(l: Lang): Promise<boolean> {
  const mine = ++asked;
  const d = await load[l]();
  if (mine !== asked) return false;
  lang = l;
  dict = d;
  if (typeof document !== 'undefined') {
    document.documentElement.lang = l;
    document.querySelector('meta[name="description"]')?.setAttribute('content', t('app.description'));
  }
  listeners.forEach((f) => f(l));
  return true;
}

/** The player picks a language; it is remembered on this device. Rejects when it cannot be loaded. */
export async function setLang(l: Lang): Promise<void> {
  if (!(await use(l))) return;
  try {
    localStorage.setItem(LANG_KEY, l);
  } catch {
    /* storage may be blocked: the choice lasts until the app is closed */
  }
}

/**
 * The language to start in: the one picked before, else the first known one of the browser, else
 * English. Whoever played while the game spoke only Ukrainian keeps it.
 */
export function firstLang(saved: string | null, played: boolean, browser: readonly string[]): Lang {
  if (isLang(saved)) return saved;
  if (played) return 'uk';
  return browser.map((b) => b.slice(0, 2).toLowerCase()).find(isLang) ?? 'en';
}

/** Loads the starting language; call it once, before the first render. Never rejects. */
export async function startLang(): Promise<void> {
  let l: Lang = 'en';
  try {
    const saved = localStorage.getItem(LANG_KEY);
    l = firstLang(saved, localStorage.getItem('rf-name1') !== null, navigator.languages ?? [navigator.language]);
    // remembered at once: the next start must not take this player for one from before
    if (saved !== l) localStorage.setItem(LANG_KEY, l);
  } catch {
    /* storage may be blocked */
  }
  try {
    await use(l);
  } catch {
    // offline and never downloaded: Ukrainian is always there
    await use('uk');
  }
}

const fill = (s: string, params?: Params) =>
  params ? s.replace(/\{(\w+)\}/g, (m, k: string) => (k in params ? String(params[k]) : m)) : s;

/** Plural form index: Ukrainian and Polish one/few/many, English one/other. */
export function pluralIndex(n: number, l: Lang = lang): number {
  const a = Math.abs(n);
  if (l === 'en') return a === 1 ? 0 : 1;
  if (!Number.isInteger(a)) return 1;
  const m10 = a % 10;
  const m100 = a % 100;
  // 21 кубик, but 21 kostek
  if (l === 'pl' ? a === 1 : m10 === 1 && m100 !== 11) return 0;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return 1;
  return 2;
}

/** The raw text of `key` (the key itself if it is missing). */
export const raw = (key: Key): string => dict[key] ?? key;

/** Translated text with `{name}` placeholders filled in. */
export const t = (key: Key, params?: Params): string => fill(raw(key), params);

/**
 * Plural text: the entry holds the forms separated by "|" (one|few|many, in
 * English one|other). `{n}` is filled with `n` unless `params` says otherwise.
 */
export function tn(key: Key, n: number, params?: Params): string {
  const forms = raw(key).split('|');
  const form = forms[Math.min(pluralIndex(n), forms.length - 1)];
  return fill(form, { n, ...params });
}

/** Text for a key built at runtime (pools, per-id entries); missing ones come back as ''. */
export function tKey(key: string, params?: Params): string {
  const s = (dict as Record<string, string>)[key];
  return s === undefined ? '' : fill(s, params);
}

/** A decimal number as written in the current language (1,5 vs 1.5). */
export const fmtDec = (v: number) => (lang === 'en' ? String(v) : String(v).replace('.', ','));

/** Quotation marks: outer pair, then the pair for a quote inside a quote. */
const MARKS: Record<Lang, [string, string, string, string]> = { uk: ['«', '»', '„', '“'], en: ['“', '”', '‘', '’'], pl: ['„', '”', '«', '»'] };

/** Puts a line in quotation marks; what it quotes itself gets the inner pair. */
export function quote(s: string): string {
  const [a, b, c, d] = MARKS[lang];
  return s.startsWith(a) && s.endsWith(b) ? s : a + s.split(a).join(c).split(b).join(d) + b;
}

/** Locale for Intl date formatting. */
export const dateLocale = () => ({ uk: 'uk-UA', en: 'en-GB', pl: 'pl-PL' })[lang];
