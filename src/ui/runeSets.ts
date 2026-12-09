import { POWERS_PER_PLAYER, POWER_IDS, PowerId } from '../engine/data';

// The player's saved rune sets for the draft: a few favourite picks of three, kept on this device.
// Order is the order the runes were picked; two sets with the same runes count as one.

const KEY = 'rf-rune-sets';
export const MAX_SETS = 6;

const valid = (s: unknown): s is PowerId[] =>
  Array.isArray(s) &&
  s.length === POWERS_PER_PLAYER &&
  s.every((id) => POWER_IDS.includes(id as PowerId)) &&
  new Set(s).size === s.length;

/** Same runes, whatever the order. */
export const sameSet = (a: readonly PowerId[], b: readonly PowerId[]) => a.length === b.length && a.every((id) => b.includes(id));

export function loadSets(): PowerId[][] {
  try {
    const v: unknown = JSON.parse(localStorage.getItem(KEY) ?? '[]');
    if (!Array.isArray(v)) return [];
    const out: PowerId[][] = [];
    for (const s of v) if (valid(s) && !out.some((o) => sameSet(o, s))) out.push([...s]);
    return out.slice(0, MAX_SETS);
  } catch {
    return [];
  }
}

function store(sets: PowerId[][]) {
  try {
    localStorage.setItem(KEY, JSON.stringify(sets));
  } catch {
    /* storage off: the sets live until the page closes */
  }
}

/** Adds `set` (a full, valid pick not saved yet) while there is room. Returns the new list. */
export function addSet(sets: PowerId[][], set: PowerId[]): PowerId[][] {
  if (!valid(set) || sets.length >= MAX_SETS || sets.some((s) => sameSet(s, set))) return sets;
  const next = [...sets, [...set]];
  store(next);
  return next;
}

export function removeSet(sets: PowerId[][], set: PowerId[]): PowerId[][] {
  const next = sets.filter((s) => !sameSet(s, set));
  store(next);
  return next;
}
