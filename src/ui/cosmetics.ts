// Table surfaces, dice skins, dice bowls, toss coins, life stones and rune stones. Two tables and one
// look of every other kind are there from the start; every Saga foe awards one more look the first
// time it falls, and achievements award the rest, all the bowls among them.
// Unlocks are never stored separately: they are read from the Saga progress ('rf-campaign') and
// the achievements ('rf-achievements'), so a progress reset locks them again. A paid pack
// (./purchases) is one more way to open every look of its kind; no reset touches it. The three
// looks of the supporter set are the exception: they are only sold, never earned.
//
// "New" notices: `onCosmeticUnlock(cb)` + `checkCosmeticUnlocks()`. The check runs by itself
// after every newly unlocked achievement; the App should also call it right after a Saga result
// is saved (Saga wins raise no event). Each cosmetic is announced once per device.
import { DICE_SKINS, DiceSkinId } from '../three/diceSkins';
import { BOWL_LOOKS, type BowlId } from '../three/bowlLooks';
import { COIN_LOOKS, type CoinId } from '../three/coinLooks';
import { GEM_LOOKS, type GemId } from '../three/gemLooks';
import { STONE_LOOKS, type StoneId } from '../three/stoneLooks';
import type { TableKind } from '../three/textures';
import { SAGA, chapterOf, loadProgress } from '../engine/campaign';
import { ACHIEVEMENTS, loadUnlocked, onUnlock } from './achievements';
import { ownsPack, type PackId, onSale } from './purchases';
import { t, tKey } from '../i18n';
import { knownName } from './story';

/** `gem`: the life stones; `stone`: the rune stones. */
export type CosmeticKind = 'table' | 'dice' | 'bowl' | 'coin' | 'gem' | 'stone';

/** The smallest paid pack that opens the earnable looks of a kind. */
const PACK_OF: Record<CosmeticKind, PackId> = { table: 'tables', dice: 'dice', bowl: 'bowls', coin: 'coins', gem: 'gems', stone: 'stones' };
const packOf = (d: Def) => (d.by && 'pack' in d.by ? d.by.pack : PACK_OF[d.kind]);

export interface Cosmetic {
  id: string;
  kind: CosmeticKind;
  /** Display name in the current language. */
  readonly name: string;
  /** How to get it, in the current language ("Saga: Ragna Oakshield"). Empty for starter items. */
  readonly source: string;
  /** The smallest paid pack that opens it. */
  pack: PackId;
  /** CSS background for a small preview (tables: the surface; dice: the face; bowls: from above). */
  swatch: string;
}

/** CSS preview of a die face in a skin (same gradient as the 3D face). */
export const dieSwatch = (id: DiceSkinId) => {
  const [a, b, c] = DICE_SKINS[id].base;
  return `radial-gradient(circle at 35% 30%,${a},${b} 60%,${c})`;
};

type Unlock = { foe: string } | { ach: string } | { pack: 'support' } | null;
interface Def {
  id: TableKind | DiceSkinId | BowlId | CoinId | GemId | StoneId;
  kind: CosmeticKind;
  swatch: string;
  by: Unlock;
}

const bowl = (id: BowlId, by: Unlock): Def => ({ id, kind: 'bowl', by, swatch: BOWL_LOOKS[id].swatch });
const coin = (id: CoinId, by: Unlock): Def => ({ id, kind: 'coin', by, swatch: COIN_LOOKS[id].swatch });
const gem = (id: GemId, by: Unlock): Def => ({ id, kind: 'gem', by, swatch: GEM_LOOKS[id].swatch });
const stone = (id: StoneId, by: Unlock): Def => ({ id, kind: 'stone', by, swatch: STONE_LOOKS[id].swatch });

const DEFS: Def[] = [
  // ---- tables ----
  { id: 'cloth', kind: 'table', by: null, swatch: 'repeating-linear-gradient(0deg,#0000 0 2px,#3a280f22 2px 3px),repeating-linear-gradient(90deg,#0000 0 2px,#3a280f22 2px 3px),linear-gradient(135deg,#a8916a,#7d6a4c)' },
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
  // ---- bowls: for achievements that fit them ----
  bowl('bowl-ash', null),
  bowl('bowl-clay', { ach: 'hotseat' }),
  bowl('bowl-bronze', { ach: 'hoard' }),
  bowl('bowl-shield', { ach: 'shield-wall' }),
  bowl('bowl-ember', { ach: 'phoenix' }),
  bowl('bowl-bone', { ach: 'wins-10' }),
  bowl('bowl-rune', { ach: 'all-runes' }),
  // ---- toss coins ----
  coin('coin-silver', null),
  coin('coin-bronze', { foe: 'thorunn' }),
  coin('coin-iron', { foe: 'thorkel' }),
  coin('coin-raven', { foe: 'raven' }),
  coin('coin-rune', { foe: 'verdandi' }),
  coin('coin-wolf', { foe: 'varga' }),
  coin('coin-bone', { ach: 'regular' }),
  coin('coin-gold', { ach: 'wins-50' }),
  // ---- life stones ----
  gem('gem-emerald', null),
  gem('gem-ruby', { foe: 'astrid' }),
  gem('gem-amber', { foe: 'bruni' }),
  gem('gem-amethyst', { foe: 'urd' }),
  gem('gem-ice', { foe: 'asa' }),
  gem('gem-ember', { foe: 'eldrid' }),
  gem('gem-moon', { ach: 'last-breath' }),
  // ---- rune stones ----
  stone('stone-slate', null),
  stone('stone-birch', { foe: 'finn' }),
  stone('stone-iron', { foe: 'gudlaug' }),
  stone('stone-ice', { foe: 'isgerd' }),
  stone('stone-ember', { foe: 'skuld' }),
  stone('stone-bone', { ach: 'no-runes' }),
  stone('stone-gold', { ach: 'rune-variety' }),
  // ---- the supporter set: only sold ----
  {
    id: 'aurora',
    kind: 'table',
    by: { pack: 'support' },
    swatch: 'radial-gradient(circle at 22% 24%,#fff 0 1px,#0000 1.5px),radial-gradient(circle at 78% 70%,#fff 0 1px,#0000 1.5px),linear-gradient(160deg,#0a1228 20%,#2fd98a 38%,#2a8fc4 52%,#7a3fc0 68%,#0a1228 86%)',
  },
  { id: 'polar', kind: 'dice', by: { pack: 'support' }, swatch: 'linear-gradient(145deg,#0d1530 30%,#1f9c72 48%,#2a6fa8 58%,#4a2a86 72%,#0a1024)' },
  bowl('bowl-serpent', { pack: 'support' }),
];

function sourceText(by: Unlock): string {
  if (!by) return '';
  if ('foe' in by) {
    const foe = SAGA.find((f) => f.id === by.foe);
    if (!foe) return t('cos.saga');
    // who waits further on stays a secret, as on the Saga screen
    const p = loadProgress();
    return foe.index > p.unlocked ? t('cos.fromChapter', { n: chapterOf(foe).n }) : t('cos.fromSaga', { name: knownName(foe, p) });
  }
  if ('pack' in by) return t('cos.fromSupport');
  const a = ACHIEVEMENTS.find((x) => x.id === by.ach);
  return a ? t('cos.fromAch', { name: a.name }) : t('cos.ach');
}

const BY_ID = new Map<string, Def>(DEFS.map((d) => [d.id, d]));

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
  pack: packOf(d),
}));

/** Looks to list in the menus: those that are only sold stay out of sight while they cannot be bought. */
export const listed = (c: Cosmetic) => c.pack !== 'support' || onSale('support') || ownsPack('support');

/** Starting looks: always unlocked, used whenever a saved choice is locked. */
export const STARTER_TABLE: TableKind = 'cloth';
export const STARTER_DICE: DiceSkinId = 'bone';
export const STARTER_BOWL: BowlId = 'bowl-ash';
export const STARTER_COIN: CoinId = 'coin-silver';
export const STARTER_GEM: GemId = 'gem-emerald';
export const STARTER_STONE: StoneId = 'stone-slate';

/** Saga foe id → the cosmetic it awards. */
export const SAGA_REWARDS: Record<string, string> = Object.fromEntries(
  DEFS.flatMap((d) => (d.by && 'foe' in d.by ? [[d.by.foe, d.id]] : [])),
);

/** The cosmetic a Saga foe awards when beaten for the first time, if any. */
export function rewardFor(foeId: string): Cosmetic | undefined {
  const id = SAGA_REWARDS[foeId];
  return id ? COSMETICS.find((c) => c.id === id) : undefined;
}

/** Unknown ids are locked; starters always open. Reads storage each call (cheap, tolerant). */
export function isUnlocked(id: string): boolean {
  const def = BY_ID.get(id);
  if (!def) return false;
  const { by } = def;
  if (!by || ownsPack(packOf(def))) return true;
  try {
    if ('pack' in by) return false;
    if ('foe' in by) return (loadProgress().wins[by.foe] ?? 0) > 0;
    return Boolean(loadUnlocked()[by.ach]);
  } catch {
    return false;
  }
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
 * them again. Looks of a bought pack are marked without announcing: the purchase itself is
 * confirmed once, and a buyer has nothing new to hear about them later.
 */
export function newlyUnlocked(): Cosmetic[] {
  const seen = readSeen();
  const open = COSMETICS.filter((c) => c.source && isUnlocked(c.id));
  const fresh = open.filter((c) => !seen.has(c.id) && !ownsPack(c.pack));
  const next = open.map((c) => c.id);
  if (next.length !== seen.size || next.some((id) => !seen.has(id))) {
    try {
      localStorage.setItem(SEEN_KEY, JSON.stringify(next));
    } catch {
      /* ignore */
    }
  }
  return fresh;
}

const listeners = new Set<(fresh: Cosmetic[]) => void>();

/** Called with the newly unlocked cosmetics (after `checkCosmeticUnlocks`). Returns unsubscribe. */
export function onCosmeticUnlock(f: (fresh: Cosmetic[]) => void) {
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
  if (fresh.length) listeners.forEach((f) => f(fresh));
  return fresh;
}

// achievement-awarded looks: check once the achievement is stored
onUnlock(() => setTimeout(checkCosmeticUnlocks, 0));
