import { isVariant, type Variant } from '../engine/engine';
import type { BowlId } from '../three/bowlLooks';
import type { CoinId } from '../three/coinLooks';
import type { DiceSkinId } from '../three/diceSkins';
import type { GemId } from '../three/gemLooks';
import type { StoneId } from '../three/stoneLooks';
import type { TableKind } from '../three/textures';
import { onUnlock } from './achievements';
import { COSMETICS, STARTER_BOWL, STARTER_COIN, STARTER_DICE, STARTER_GEM, STARTER_STONE, STARTER_TABLE, isUnlocked } from './cosmetics';
import { onPurchases } from './purchases';

// Per-device look settings. Each player picks their own. Online the two devices tell each other
// their table, dice and bowl (Looks), so each side of the table looks the way its owner set it up.
// Tables, dice skins and bowls are cosmetics (see ./cosmetics): a saved choice that is locked (e.g. after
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
const BOWLS = COSMETICS.filter((c) => c.kind === 'bowl').map((c) => c.id as BowlId);
const COINS = COSMETICS.filter((c) => c.kind === 'coin').map((c) => c.id as CoinId);
const GEMS = COSMETICS.filter((c) => c.kind === 'gem').map((c) => c.id as GemId);
const STONES = COSMETICS.filter((c) => c.kind === 'stone').map((c) => c.id as StoneId);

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
  /** The look listeners were last told about (or started with). */
  let shown: T = get();
  /** Ignores ids that are unknown or locked. */
  const set = (v: T) => {
    if (!ids.includes(v) || !isUnlocked(v)) return;
    saved = v;
    shown = v;
    try {
      localStorage.setItem(key, v);
    } catch {
      /* ignore */
    }
    listeners.forEach((f) => f(v));
  };
  /** Tells listeners when the look in effect changed because the saved one got locked or unlocked. */
  const revalidate = () => {
    const v = get();
    if (v === shown) return;
    shown = v;
    listeners.forEach((f) => f(v));
  };
  const on = (f: (v: T) => void) => {
    listeners.add(f);
    return () => {
      listeners.delete(f);
    };
  };
  return { get, set, on, revalidate };
}

const tablePref = lookPref<TableKind>('runefall-table', TABLES.map((t) => t.id), STARTER_TABLE);
export const getTable = tablePref.get;
export const setTable = tablePref.set;
export const onTable = tablePref.on;

const dicePref = lookPref<DiceSkinId>('runefall-dice', DICE_LOOKS.map((d) => d.id), STARTER_DICE);
export const getDice = dicePref.get;
export const setDice = dicePref.set;
export const onDice = dicePref.on;

const bowlPref = lookPref<BowlId>('runefall-bowl', BOWLS, STARTER_BOWL);
export const getBowl = bowlPref.get;
export const setBowl = bowlPref.set;
export const onBowl = bowlPref.on;

const coinPref = lookPref<CoinId>('runefall-coin', COINS, STARTER_COIN);
export const getCoin = coinPref.get;
export const setCoin = coinPref.set;
export const onCoin = coinPref.on;

const gemPref = lookPref<GemId>('runefall-gem', GEMS, STARTER_GEM);
export const getGem = gemPref.get;
export const setGem = gemPref.set;
export const onGem = gemPref.on;

const stonePref = lookPref<StoneId>('runefall-stone', STONES, STARTER_STONE);
export const getStone = stonePref.get;
export const setStone = stonePref.set;
export const onStone = stonePref.on;

/** Everything one side of the table is dressed in. */
export interface Looks {
  table: TableKind;
  dice: DiceSkinId;
  bowl: BowlId;
  /** The toss coin. One coin lies on the table: the one of seat 0 (online: the host). */
  coin: CoinId;
  /** Life stones. */
  gem: GemId;
  /** Rune stones. */
  stone: StoneId;
}
export const getLooks = (): Looks => ({ table: getTable(), dice: getDice(), bowl: getBowl(), coin: getCoin(), gem: getGem(), stone: getStone() });
/** Hears of any change of this device's looks. */
export function onLooks(f: (l: Looks) => void) {
  const tell = () => f(getLooks());
  const off = [onTable(tell), onDice(tell), onBowl(tell), onCoin(tell), onGem(tell), onStone(tell)];
  return () => off.forEach((x) => x());
}
/**
 * Looks that came from the online opponent. They may own what is locked here, so only the ids are
 * checked: one this version does not know (an older or newer game), or one an older game did not
 * send, becomes the starter look.
 */
export const readLooks = (raw: { table: string; dice: string; bowl: string; coin?: string; gem?: string; stone?: string }): Looks => ({
  table: TABLES.find((x) => x.id === raw.table)?.id ?? STARTER_TABLE,
  dice: DICE_LOOKS.find((x) => x.id === raw.dice)?.id ?? STARTER_DICE,
  bowl: BOWLS.find((x) => x === raw.bowl) ?? STARTER_BOWL,
  coin: COINS.find((x) => x === raw.coin) ?? STARTER_COIN,
  gem: GEMS.find((x) => x === raw.gem) ?? STARTER_GEM,
  stone: STONES.find((x) => x === raw.stone) ?? STARTER_STONE,
});

/**
 * Call after progress was reset or replaced (or on startup): a saved look that is now
 * locked falls back to the starter, and onTable/onDice/onBowl listeners (the 3D scene) hear of it.
 */
export function revalidateLooks() {
  tablePref.revalidate();
  dicePref.revalidate();
  bowlPref.revalidate();
  coinPref.revalidate();
  gemPref.revalidate();
  stonePref.revalidate();
}
// An achievement can award a look (and a saved look that was locked comes back): re-check after
// every unlock, whatever path unlocked it. Deferred so the achievement is stored first.
// (Not via onCosmeticUnlock: listening there would mark news as seen even with no one to show it.)
onUnlock(() => setTimeout(revalidateLooks, 0));
// a purchase can open a saved look too
onPurchases(revalidateLooks);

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

// ---------- simple per-device switches and choices ----------

/** A remembered, listenable value; `parse` turns what storage gives back into a value (or undefined). */
function storedPref<T>(key: string, fallback: T, parse: (raw: string) => T | undefined, show: (v: T) => string = String) {
  let value: T = (() => {
    try {
      const raw = localStorage.getItem(key);
      return raw === null ? fallback : (parse(raw) ?? fallback);
    } catch {
      return fallback;
    }
  })();
  const listeners = new Set<(v: T) => void>();
  const get = () => value;
  const set = (v: T) => {
    value = v;
    try {
      localStorage.setItem(key, show(v));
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
const bool = (raw: string) => (raw === '1' ? true : raw === '0' ? false : undefined);
const showBool = (v: boolean) => (v ? '1' : '0');

/** Match length for quick games (vs the computer, hotseat, hosting online). */
const variantPref = storedPref<Variant>('rf-variant', 'normal', (raw) => (isVariant(raw) ? raw : undefined));
export const getVariant = variantPref.get;
export const setVariant = variantPref.set;

/** Online: show the opponent's quick reactions. */
const emotesPref = storedPref('rf-emotes', true, bool, showBool);
export const getShowEmotes = emotesPref.get;
export const setShowEmotes = emotesPref.set;
export const onShowEmotes = emotesPref.on;

/** The dice tally + battle forecast panel during the throw; off until the player turns it on. */
const tallyPref = storedPref('rf-tally', false, bool, showBool);
export const getShowTally = tallyPref.get;
export const setShowTally = tallyPref.set;
export const onShowTally = tallyPref.on;

/** Your dice repeated as a row of buttons in the action panel; without it they are picked in the bowl. */
const trayPref = storedPref('rf-tray', true, bool, showBool);
export const getShowTray = trayPref.get;
export const setShowTray = trayPref.set;
export const onShowTray = trayPref.on;

/** Vibration on phones (see ./haptics). */
const hapticsPref = storedPref('rf-haptics', true, bool, showBool);
export const getHaptics = hapticsPref.get;
export const setHaptics = hapticsPref.set;
export const onHaptics = hapticsPref.on;

/**
 * Graphics: 'max' has no limits, 'low' draws fewer pixels for a device that stutters, 'save' also halves the
 * frame rate and stops what moves for beauty only, for the battery. What each means is in ../three/gfx.
 */
export type Gfx = 'max' | 'low' | 'save';
export const GFX: Gfx[] = ['max', 'low', 'save'];
const gfxPref = storedPref<Gfx>('rf-gfx', 'max', (raw) => GFX.find((g) => g === raw));
export const getGfx = gfxPref.get;
export const setGfx = gfxPref.set;
export const onGfx = gfxPref.on;

/** The battery's charge by the settings button. Until the player decides: on phones with the game installed, and when saving. */
const batteryPref = storedPref<boolean | null>('rf-battery', null, bool, (v) => showBool(!!v));
export const getShowBattery = () =>
  batteryPref.get() ??
  (gfxPref.get() === 'save' || (typeof matchMedia === 'function' && matchMedia('(pointer: coarse) and (display-mode: standalone), (pointer: coarse) and (display-mode: fullscreen)').matches));
export const setShowBattery = (v: boolean) => batteryPref.set(v);
export const onShowBattery = batteryPref.on;
