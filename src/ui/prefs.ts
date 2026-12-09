import type { DiceSkinId } from '../three/diceSkins';
import type { TableKind } from '../three/textures';
import { COSMETICS, STARTER_DICE, STARTER_TABLE, isUnlocked } from './cosmetics';

// Per-device look settings. Each player picks their own: nothing here is synced online.
// Tables and dice skins are cosmetics (see ./cosmetics): a saved choice that is locked (e.g. after
// a progress reset) reads as the starter look, and locked looks cannot be chosen.

export const TABLES: { id: TableKind; name: string; swatch: string }[] = COSMETICS.filter((c) => c.kind === 'table').map((c) => ({
  id: c.id as TableKind,
  name: c.name,
  swatch: c.swatch,
}));
export const DICE_LOOKS: { id: DiceSkinId; name: string; swatch: string }[] = COSMETICS.filter((c) => c.kind === 'dice').map((c) => ({
  id: c.id as DiceSkinId,
  name: c.name,
  swatch: c.swatch,
}));

/** A remembered, listenable look preference that falls back to its starter while locked. */
function lookPref<T extends string>(key: string, ids: readonly T[], starter: T) {
  let saved: T = (() => {
    try {
      const v = localStorage.getItem(key) as T | null;
      return v && ids.includes(v) ? v : starter;
    } catch {
      return starter;
    }
  })();
  const listeners = new Set<(v: T) => void>();
  const get = (): T => (isUnlocked(saved) ? saved : starter);
  /** Ignores ids that are unknown or locked. */
  const set = (v: T) => {
    if (!ids.includes(v) || !isUnlocked(v)) return;
    saved = v;
    try {
      localStorage.setItem(key, v);
    } catch {
      /* ignore */
    }
    listeners.forEach((f) => f(v));
  };
  const on = (f: (v: T) => void) => {
    listeners.add(f);
    return () => {
      listeners.delete(f);
    };
  };
  return { get, set, on };
}

const tablePref = lookPref<TableKind>('runefall-table', TABLES.map((t) => t.id), STARTER_TABLE);
export const getTable = tablePref.get;
export const setTable = tablePref.set;
export const onTable = tablePref.on;

const dicePref = lookPref<DiceSkinId>('runefall-dice', DICE_LOOKS.map((d) => d.id), STARTER_DICE);
export const getDice = dicePref.get;
export const setDice = dicePref.set;
export const onDice = dicePref.on;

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
