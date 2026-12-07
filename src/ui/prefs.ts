import type { TableKind } from '../three/textures';

// Per-device look settings. Each player picks their own: nothing here is synced online.

export const TABLES: { id: TableKind; name: string; swatch: string }[] = [
  { id: 'cloth', name: 'Сукно', swatch: 'linear-gradient(135deg,#6c7b72,#4b5a53)' },
  { id: 'oak', name: 'Дубові дошки', swatch: 'repeating-linear-gradient(0deg,#5b3a22 0 14px,#4a2e1a 14px 16px)' },
  { id: 'wool', name: 'Вовняний плед', swatch: 'linear-gradient(90deg,transparent 40%,#1c231b88 40% 60%,transparent 60%),linear-gradient(0deg,#7a231b 40%,#1c231b88 40% 60%,#7a231b 60%)' },
  { id: 'leather', name: 'Шкіра', swatch: 'radial-gradient(circle at 30% 30%,#7a4a2a,#4a2a16)' },
  { id: 'stone', name: 'Камінь', swatch: 'linear-gradient(135deg,#4d4a44,#2e2b27)' },
];

const KEY = 'runefall-table';
let table: TableKind = (() => {
  try {
    const v = localStorage.getItem(KEY) as TableKind | null;
    return v && TABLES.some((t) => t.id === v) ? v : 'cloth';
  } catch {
    return 'cloth';
  }
})();
const listeners = new Set<(t: TableKind) => void>();

export const getTable = () => table;
export function setTable(t: TableKind) {
  table = t;
  try {
    localStorage.setItem(KEY, t);
  } catch {
    /* ignore */
  }
  listeners.forEach((f) => f(t));
}
export function onTable(f: (t: TableKind) => void) {
  listeners.add(f);
  return () => {
    listeners.delete(f);
  };
}
