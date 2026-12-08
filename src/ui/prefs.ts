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

// ---------- battle speed ----------
// 1x/2x/3x. Against the computer everything speeds up; between two people only the
// animations do, and at most 2x (see Board).

export type BattleSpeed = 1 | 2 | 3;
export const SPEEDS: BattleSpeed[] = [1, 2, 3];
const SPEED_KEY = 'runefall-speed';
let battleSpeed: BattleSpeed = (() => {
  try {
    const v = Number(localStorage.getItem(SPEED_KEY));
    return SPEEDS.includes(v as BattleSpeed) ? (v as BattleSpeed) : 1;
  } catch {
    return 1;
  }
})();
const speedListeners = new Set<(s: BattleSpeed) => void>();

export const getBattleSpeed = () => battleSpeed;
export function setBattleSpeed(s: BattleSpeed) {
  battleSpeed = s;
  try {
    localStorage.setItem(SPEED_KEY, String(s));
  } catch {
    /* ignore */
  }
  speedListeners.forEach((f) => f(s));
}
export function onBattleSpeed(f: (s: BattleSpeed) => void) {
  speedListeners.add(f);
  return () => {
    speedListeners.delete(f);
  };
}
/** Next speed in the 1x → 2x → 3x → 1x cycle. */
export const nextSpeed = (s: BattleSpeed): BattleSpeed => SPEEDS[(SPEEDS.indexOf(s) + 1) % SPEEDS.length];
