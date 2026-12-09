// All player-facing text lives in uk.ts, so wording can be polished in one place.
// Only Ukrainian for now; the Lang type and the subscription (useLang) stay so another language
// can be added later as one more dictionary with the same keys, plus a setter.
// Pure TS (no React here), so the 3D scene, the share card and the net layer can use `t` too.
import { uk } from './uk';

export type Lang = 'uk';
export type Key = keyof typeof uk;
export type Dict = Record<Key, string>;
export type Params = Record<string, string | number>;

const lang: Lang = 'uk';
const dict: Dict = uk;
const listeners = new Set<(l: Lang) => void>();

if (typeof document !== 'undefined') document.documentElement.lang = lang;

export const getLang = (): Lang => lang;

/** Called after every language change (none yet: there is one language). Returns unsubscribe. */
export function onLang(f: (l: Lang) => void) {
  listeners.add(f);
  return () => {
    listeners.delete(f);
  };
}

const fill = (s: string, params?: Params) =>
  params ? s.replace(/\{(\w+)\}/g, (m, k: string) => (k in params ? String(params[k]) : m)) : s;

/** Plural form index: Ukrainian one/few/many. */
export function pluralIndex(n: number): number {
  const a = Math.abs(n);
  if (!Number.isInteger(a)) return 1;
  const m10 = a % 10;
  const m100 = a % 100;
  if (m10 === 1 && m100 !== 11) return 0;
  if (m10 >= 2 && m10 <= 4 && (m100 < 12 || m100 > 14)) return 1;
  return 2;
}

/** The raw text of `key` (the key itself if it is missing). */
export const raw = (key: Key): string => dict[key] ?? key;

/** Translated text with `{name}` placeholders filled in. */
export const t = (key: Key, params?: Params): string => fill(raw(key), params);

/**
 * Plural text: the entry holds the forms separated by "|" (one|few|many).
 * `{n}` is filled with `n` unless `params` says otherwise.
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
export const fmtDec = (v: number) => String(v).replace('.', ',');

/** Locale for Intl date formatting. */
export const dateLocale = () => 'uk-UA';
