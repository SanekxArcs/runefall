import { Fragment, ReactNode, useSyncExternalStore } from 'react';
import { Key, getLang, onLang, raw, t } from './index';

/** The current language; the component re-renders when it changes. */
export const useLang = () => useSyncExternalStore(onLang, getLang, getLang);

/** Splits `s` on `{name}` placeholders and puts the given nodes (or text) in their place. */
function interpolate(s: string, params: Record<string, ReactNode>): ReactNode {
  const parts = s.split(/\{(\w+)\}/g);
  if (parts.length === 1) return s;
  return parts.map((p, i) => (i % 2 ? <Fragment key={i}>{p in params ? params[p] : `{${p}}`}</Fragment> : p));
}

/** Like t(), but placeholders may be React nodes (icons, <b>, links). */
export const tx = (key: Key, params: Record<string, ReactNode>): ReactNode => interpolate(raw(key), params);

/** Text with **bold** parts (rules, warnings). Placeholders may be React nodes. */
export function rich(key: Key, params: Record<string, ReactNode> = {}): ReactNode {
  const chunks = raw(key).split(/\*\*(.+?)\*\*/g);
  if (chunks.length === 1) return interpolate(chunks[0], params);
  return chunks.map((c, i) => <Fragment key={i}>{i % 2 ? <b>{interpolate(c, params)}</b> : interpolate(c, params)}</Fragment>);
}

export { t };
