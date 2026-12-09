// Table surfaces and dice skins. Two tables and the bone dice are there from the start; every
// Saga foe awards one more look the first time it falls, and a few achievements award the rest.
// Unlocks are never stored separately: they are read from the Saga progress ('rf-campaign') and
// the achievements ('rf-achievements'), so a progress reset locks them again.
//
// "New" notices: `onCosmeticUnlock(cb)` + `checkCosmeticUnlocks()`. The check runs by itself
// after every newly unlocked achievement; the App should also call it right after a Saga result
// is saved (Saga wins raise no event). Each cosmetic is announced once per device.
import { DICE_SKINS, DiceSkinId } from '../three/diceSkins';
import type { TableKind } from '../three/textures';
import { SAGA, loadProgress } from '../engine/campaign';
import { ACHIEVEMENTS, loadUnlocked, onUnlock } from './achievements';
import { t, tKey } from '../i18n';
import { foeName } from '../i18n/game';

export type CosmeticKind = 'table' | 'dice';

export interface Cosmetic {
  id: string;
  kind: CosmeticKind;
  /** Display name in the current language. */
  readonly name: string;
  /** How to get it, in the current language ("Saga: Ragna Oakshield"). Empty for starter items. */
  readonly source: string;
  /** CSS background for a small preview (tables: the surface; dice: the face). */
  swatch: string;
}

/** CSS preview of a die face in a skin (same gradient as the 3D face). */
export const dieSwatch = (id: DiceSkinId) => {
  const [a, b, c] = DICE_SKINS[id].base;
  return `radial-gradient(circle at 35% 30%,${a},${b} 60%,${c})`;
};

type Unlock = { foe: string } | { ach: string } | null;
interface Def {
  id: TableKind | DiceSkinId;
  kind: CosmeticKind;
  swatch: string;
  by: Unlock;
}

const DEFS: Def[] = [
  // ---- tables ----
  { id: 'cloth', kind: 'table', by: null, swatch: 'linear-gradient(135deg,#6c7b72,#4b5a53)' },
  { id: 'oak', kind: 'table', by: null, swatch: 'repeating-linear-gradient(0deg,#5b3a22 0 14px,#4a2e1a 14px 16px)' },
  {
    id: 'wool',
    kind: 'table',
    by: { foe: 'solvi' },
    swatch: 'linear-gradient(90deg,transparent 40%,#1c231b88 40% 60%,transparent 60%),linear-gradient(0deg,#7a231b 40%,#1c231b88 40% 60%,#7a231b 60%)',
  },
  { id: 'fur', kind: 'table', by: { foe: 'eyolf' }, swatch: 'repeating-linear-gradient(70deg,#3a2416 0 3px,#6b4528 3px 5px,#2a180c 5px 8px)' },
  { id: 'leather', kind: 'table', by: { foe: 'hallvard' }, swatch: 'radial-gradient(circle at 30% 30%,#7a4a2a,#4a2a16)' },
  {
    id: 'ice',
    kind: 'table',
    by: { foe: 'ingvild' },
    swatch: 'linear-gradient(120deg,transparent 45%,#e1f5ff99 46% 47%,transparent 48%),radial-gradient(circle at 30% 30%,#4a7590,#1f3a4c)',
  },
  { id: 'stone', kind: 'table', by: { foe: 'groa' }, swatch: 'linear-gradient(135deg,#4d4a44,#2e2b27)' },
  {
    id: 'ember',
    kind: 'table',
    by: { foe: 'sigrun' },
    swatch: 'linear-gradient(90deg,transparent 46%,#ffb04a 46% 54%,transparent 54%),linear-gradient(0deg,transparent 30%,#ff8a2a 30% 36%,transparent 36%),linear-gradient(135deg,#2a1810,#120a06)',
  },
  // ---- dice ----
  { id: 'bone', kind: 'dice', by: null, swatch: dieSwatch('bone') },
  { id: 'walrus', kind: 'dice', by: { foe: 'gunnvald' }, swatch: dieSwatch('walrus') },
  { id: 'iron', kind: 'dice', by: { foe: 'ragna' }, swatch: dieSwatch('iron') },
  { id: 'amber', kind: 'dice', by: { foe: 'viglaf' }, swatch: dieSwatch('amber') },
  { id: 'crimson', kind: 'dice', by: { foe: 'ulfrik' }, swatch: dieSwatch('crimson') },
  { id: 'obsidian', kind: 'dice', by: { foe: 'sveinn' }, swatch: dieSwatch('obsidian') },
  { id: 'silver', kind: 'dice', by: { foe: 'harek' }, swatch: dieSwatch('silver') },
  { id: 'frost', kind: 'dice', by: { foe: 'hrimgar' }, swatch: dieSwatch('frost') },
  { id: 'pearl', kind: 'dice', by: { ach: 'flawless' }, swatch: dieSwatch('pearl') },
  { id: 'gold', kind: 'dice', by: { ach: 'streak-10' }, swatch: dieSwatch('gold') },
];

function sourceText(by: Unlock): string {
  if (!by) return '';
  if ('foe' in by) {
    const foe = SAGA.find((f) => f.id === by.foe);
    return foe ? t('cos.fromSaga', { name: foeName(foe) }) : t('cos.saga');
  }
  const a = ACHIEVEMENTS.find((x) => x.id === by.ach);
  return a ? t('cos.fromAch', { name: a.name }) : t('cos.ach');
}

const UNLOCK = new Map<string, Unlock>(DEFS.map((d) => [d.id, d.by]));

// name and source are getters: they follow the current language
export const COSMETICS: Cosmetic[] = DEFS.map((d) => ({
  id: d.id,
  kind: d.kind,
  get name() {
    return tKey(`cos.${d.id}`);
  },
  get source() {
    return sourceText(d.by);
  },
  swatch: d.swatch,
}));

/** Starting looks: always unlocked, used whenever a saved choice is locked. */
export const STARTER_TABLE: TableKind = 'cloth';
export const STARTER_DICE: DiceSkinId = 'bone';

/** Saga foe id → the cosmetic it awards. The final boss gives the frost dice. */
export const SAGA_REWARDS: Record<string, string> = Object.fromEntries(
  DEFS.flatMap((d) => (d.by && 'foe' in d.by ? [[d.by.foe, d.id]] : [])),
);

/** The cosmetic a Saga foe awards when beaten for the first time, if any. */
export function rewardFor(foeId: string): Cosmetic | undefined {
  const id = SAGA_REWARDS[foeId];
  return id ? COSMETICS.find((c) => c.id === id) : undefined;
}

export const cosmeticById = (id: string) => COSMETICS.find((c) => c.id === id);

/** Unknown ids are locked; starters always open. Reads storage each call (cheap, tolerant). */
export function isUnlocked(id: string): boolean {
  if (!UNLOCK.has(id)) return false;
  const by = UNLOCK.get(id);
  if (!by) return true;
  try {
    if ('foe' in by) return (loadProgress().wins[by.foe] ?? 0) > 0;
    return Boolean(loadUnlocked()[by.ach]);
  } catch {
    return false;
  }
}

export function unlockedCosmetics(): Cosmetic[] {
  return COSMETICS.filter((c) => isUnlocked(c.id));
}

// ---------- "new" notices ----------

const SEEN_KEY = 'rf-cosmetics-seen';

function readSeen(): Set<string> {
  try {
    const v = JSON.parse(localStorage.getItem(SEEN_KEY) ?? '[]') as unknown;
    return new Set(Array.isArray(v) ? v.filter((x): x is string => typeof x === 'string') : []);
  } catch {
    return new Set();
  }
}

/**
 * Unlocked, non-starter cosmetics not announced yet on this device. Marks them as announced.
 * Items that got locked again (progress reset) are forgotten, so earning them again announces
 * them again.
 */
export function newlyUnlocked(): Cosmetic[] {
  const seen = readSeen();
  const open = COSMETICS.filter((c) => c.source && isUnlocked(c.id));
  const fresh = open.filter((c) => !seen.has(c.id));
  const next = open.map((c) => c.id);
  if (fresh.length || next.length !== seen.size) {
    try {
      localStorage.setItem(SEEN_KEY, JSON.stringify(next));
    } catch {
      /* ignore */
    }
  }
  return fresh;
}

const listeners = new Set<(c: Cosmetic) => void>();

/** Called once per newly unlocked cosmetic (after `checkCosmeticUnlocks`). Returns unsubscribe. */
export function onCosmeticUnlock(f: (c: Cosmetic) => void) {
  listeners.add(f);
  return () => {
    listeners.delete(f);
  };
}

/**
 * Announces newly unlocked cosmetics to `onCosmeticUnlock` listeners and returns them. Does
 * nothing while nobody listens, so nothing is marked as seen unannounced.
 */
export function checkCosmeticUnlocks(): Cosmetic[] {
  if (!listeners.size) return [];
  const fresh = newlyUnlocked();
  fresh.forEach((c) => listeners.forEach((f) => f(c)));
  return fresh;
}

// achievement-awarded looks: check once the achievement is stored
onUnlock(() => setTimeout(checkCosmeticUnlocks, 0));
