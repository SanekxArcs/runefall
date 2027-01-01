// Achievements: checked after every resolved round and at the end of every game.
// `watchGame` is the single entry point from the app: it follows the game state, records the
// finished game in the stats exactly once and announces newly unlocked achievements.
import type { BotLevel } from '../engine/bot';
import { STORAGE_KEY as CAMPAIGN_KEY, sagaBeaten, sagaDone, sanitize } from '../engine/campaign';
import { MAX_HP, POWER_IDS, PowerId } from '../engine/data';
import { gameStage, maxHpOf, type GameState, type ResolveEvent, type Seat } from '../engine/engine';
import { Params, tKey } from '../i18n';
import { FinishedGame, Stats, StatMode, recordGame, totalGames, totalWins } from './stats';

/** What one resolved round meant for the local player. */
export interface RoundFacts {
  /** Health the opponent lost to the local player this round. */
  dmg: number;
  /** Enemy hits the local player blocked. */
  blocks: number;
  stolen: number;
  healed: number;
  /** Runes the local player actually cast (paid for), with their 0-based level. */
  cast: { power: PowerId; level: number }[];
  tokensAfter: number;
  hpAfter: number;
}

/** What a finished game meant for the local player. */
export interface GameFacts {
  mode: StatMode;
  level?: BotLevel;
  result: 'win' | 'loss' | 'draw' | 'hotseat';
  rounds: number;
  hp: number;
  /** Lowest health the local player dropped to during the game. */
  minHp: number;
  cast: PowerId[];
  stolen: number;
  /** Full health of the game (match length variants); MAX_HP when absent. */
  maxHp?: number;
  /** Health the local player began with, when it was less than full (a Saga boss with a longer bar). */
  startHp?: number;
}

export interface Ctx {
  stats: Stats;
  /** Raw 'rf-campaign' entry, if the campaign has saved anything. */
  campaign: unknown;
}

export interface AchievementDef {
  id: string;
  /** Display name and task, in the current language (read from the i18n dictionaries). */
  readonly name: string;
  readonly text: string;
  /** Glyph shown on the card. */
  rune: string;
  round?: (r: RoundFacts) => boolean;
  game?: (g: GameFacts, c: Ctx) => boolean;
}

const win = (g: GameFacts) => g.result === 'win';

/**
 * 'flawless' (id kept for saved data): win having lost at most this much health. Relative to the
 * health the player began with, so it means the same in short and long games (13+ of 15 in a normal one).
 */
export const FLAWLESS_LOSS = 2;
/** A game with less health than usual (the short variant): "fast win" achievements skip it. */
const shortGame = (g: GameFacts) => (g.maxHp ?? MAX_HP) < MAX_HP;

/** True when the saved campaign says the whole saga is done (tolerates any shape, or none). */
export const campaignDone = (raw: unknown): boolean => {
  const p = sanitize(raw);
  // whoever finished the shorter Saga keeps that
  return sagaDone(p) || !!p.veteran;
};

/** Saga foes beaten at least once, from the saved campaign (trials and rematches don't add). */
const sagaFoesBeaten = (raw: unknown): number => sagaBeaten(sanitize(raw));

type AchSpec = Omit<AchievementDef, 'name' | 'text'>;

/** Numbers some achievement texts mention. */
const TEXT_PARAMS: Record<string, Params> = { flawless: { n: FLAWLESS_LOSS }, 'all-runes': { n: POWER_IDS.length } };

/** Adds live `name` and `text` getters, so a language switch shows up without rebuilding the list. */
const withText = (a: AchSpec): AchievementDef =>
  Object.defineProperties({ ...a }, {
    name: { get: () => tKey(`ach.${a.id}.name`), enumerable: true },
    text: { get: () => tKey(`ach.${a.id}.text`, TEXT_PARAMS[a.id]), enumerable: true },
  }) as AchievementDef;

// One glyph per achievement: the 24 runes of the Elder Futhark, then a few Younger and
// Anglo-Saxon ones. Texts (in src/i18n) are imperatives ("Win…", "Call…").
const SPECS: AchSpec[] = [
  { id: 'first-win', rune: 'ᚠ', game: win },
  { id: 'last-breath', rune: 'ᚺ', game: (g) => win(g) && g.hp === 1 },
  { id: 'flawless', rune: 'ᛟ', game: (g) => win(g) && g.hp >= (g.startHp ?? g.maxHp ?? MAX_HP) - FLAWLESS_LOSS },
  { id: 'no-runes', rune: 'ᛁ', game: (g) => win(g) && g.cast.length === 0 },
  { id: 'swift', rune: 'ᛊ', game: (g) => win(g) && g.rounds <= 4 && !shortGame(g) },
  { id: 'phoenix', rune: 'ᚲ', game: (g) => win(g) && g.minHp <= 3 },
  { id: 'long-war', rune: 'ᛃ', game: (g) => g.mode !== 'hotseat' && g.rounds >= 10 },
  { id: 'greedy', rune: 'ᚦ', game: (g) => g.mode !== 'hotseat' && g.stolen >= 5 },
  { id: 'heavy-blow', rune: 'ᛏ', round: (r) => r.dmg >= 8 },
  { id: 'shield-wall', rune: 'ᛉ', round: (r) => r.blocks >= 6 },
  { id: 'full-power', rune: 'ᛞ', round: (r) => r.cast.some((c) => c.level >= 2) },
  { id: 'hoard', rune: 'ᚷ', round: (r) => r.tokensAfter >= 12 },
  { id: 'lifeblood', rune: 'ᛒ', round: (r) => r.healed >= 5 },
  { id: 'beat-easy', rune: 'ᚢ', game: (g) => win(g) && g.mode === 'bot' && g.level === 'easy' },
  { id: 'beat-normal', rune: 'ᚨ', game: (g) => win(g) && g.mode === 'bot' && g.level === 'normal' },
  { id: 'beat-hard', rune: 'ᛗ', game: (g) => win(g) && g.mode === 'bot' && g.level === 'hard' },
  { id: 'bot-streak', rune: 'ᛜ', game: (_g, c) => c.stats.botStreak >= 5 },
  { id: 'streak-10', rune: 'ᚬ', game: (_g, c) => c.stats.streak >= 10 },
  { id: 'online-first', rune: 'ᚱ', game: (g) => win(g) && g.mode === 'online' },
  { id: 'online-5', rune: 'ᛖ', game: (_g, c) => c.stats.online.wins >= 5 },
  { id: 'wins-10', rune: 'ᛇ', game: (_g, c) => totalWins(c.stats) >= 10 },
  { id: 'wins-50', rune: 'ᛥ', game: (_g, c) => totalWins(c.stats) >= 50 },
  { id: 'hotseat', rune: 'ᚹ', game: (g) => g.mode === 'hotseat' },
  { id: 'regular', rune: 'ᛚ', game: (_g, c) => totalGames(c.stats) >= 25 },
  { id: 'rune-variety', rune: 'ᚾ', game: (_g, c) => c.stats.winRunes.length >= 6 },
  {
    id: 'all-runes', rune: 'ᛈ',
    game: (_g, c) => POWER_IDS.every((id) => (c.stats.runes[id]?.cast ?? 0) > 0),
  },
  { id: 'saga-first', rune: 'ᛅ', game: (g, c) => g.mode === 'campaign' && sagaFoesBeaten(c.campaign) >= 1 },
  { id: 'saga-5', rune: 'ᚸ', game: (g, c) => g.mode === 'campaign' && sagaFoesBeaten(c.campaign) >= 5 },
  { id: 'saga-done', rune: 'ᛠ', game: (g, c) => g.mode === 'campaign' && campaignDone(c.campaign) },
];

export const ACHIEVEMENTS: AchievementDef[] = SPECS.map(withText);

// ---------- facts from game state ----------

/** Pure: the local player's view of one resolved round. */
export function roundFacts(events: ResolveEvent[], before: GameState['before'], seat: Seat): RoundFacts {
  const o: Seat = seat === 0 ? 1 : 0;
  const f: RoundFacts = { dmg: 0, blocks: 0, stolen: 0, healed: 0, cast: [], tokensAfter: 0, hpAfter: 0 };
  let oppHp = before?.hp[o] ?? null;
  let myHp = before?.hp[seat] ?? null;
  for (const e of events) {
    // any rise in the local player's health is healing (runes, Watch, Grip...)
    if (myHp !== null && e.hp[seat] > myHp) f.healed += e.hp[seat] - myHp;
    myHp = e.hp[seat];
    // health the opponent lost during an event the local player caused (clash or rune)
    if (oppHp !== null && e.p === seat && e.hp[o] < oppHp) f.dmg += oppHp - e.hp[o];
    oppHp = e.hp[o];
    if (e.t === 'clash' && e.p === o) f.blocks += e.blocked;
    if (e.t === 'steal' && e.p === seat) f.stolen += e.amount;
    if (e.t === 'power' && e.p === seat && e.ok) f.cast.push({ power: e.power, level: e.level });
  }
  const last = events[events.length - 1];
  f.tokensAfter = last ? last.tokens[seat] : (before?.tokens[seat] ?? 0);
  f.hpAfter = last ? last.hp[seat] : (before?.hp[seat] ?? MAX_HP);
  return f;
}

export function checkRound(r: RoundFacts, unlocked: Record<string, string>): AchievementDef[] {
  return ACHIEVEMENTS.filter((a) => a.round && !unlocked[a.id] && a.round(r));
}

export function checkGame(g: GameFacts, c: Ctx, unlocked: Record<string, string>): AchievementDef[] {
  // in a hotseat game nobody is "the local player": only the hotseat-specific ones count
  return ACHIEVEMENTS.filter(
    (a) => a.game && !unlocked[a.id] && (g.mode !== 'hotseat' || a.id === 'hotseat' || a.id === 'regular') && a.game(g, c),
  );
}

// ---------- storage ----------

export const ACH_KEY = 'rf-achievements';

export function loadUnlocked(): Record<string, string> {
  try {
    const o = JSON.parse(localStorage.getItem(ACH_KEY) ?? '{}') as unknown;
    if (!o || typeof o !== 'object' || Array.isArray(o)) return {};
    return Object.fromEntries(Object.entries(o).filter(([, v]) => typeof v === 'string')) as Record<string, string>;
  } catch {
    return {};
  }
}

function unlock(list: AchievementDef[]) {
  if (!list.length) return;
  const u = loadUnlocked();
  const now = new Date().toISOString();
  for (const a of list) u[a.id] ??= now;
  try {
    localStorage.setItem(ACH_KEY, JSON.stringify(u));
  } catch {
    /* ignore */
  }
  list.forEach((a) => listeners.forEach((f) => f(a)));
}

function readCampaign(): unknown {
  try {
    const raw = localStorage.getItem(CAMPAIGN_KEY);
    return raw ? (JSON.parse(raw) as unknown) : null;
  } catch {
    return null;
  }
}

const listeners = new Set<(a: AchievementDef) => void>();
/** Called once per newly unlocked achievement. */
export function onUnlock(f: (a: AchievementDef) => void) {
  listeners.add(f);
  return () => {
    listeners.delete(f);
  };
}

// ---------- following a live game ----------

interface Tracker {
  mode: StatMode;
  level?: BotLevel;
  seat: Seat;
  /** Left the draft at least once: a later draft at round 1 is a new game (rematch). */
  started: boolean;
  drafted: PowerId[];
  rounds: Set<number>;
  cast: PowerId[];
  stolen: number;
  minHp: number;
  recorded: boolean;
}
let tracker: Tracker | null = null;

const statMode = (appMode: string): StatMode | null =>
  appMode === 'local'
    ? 'hotseat'
    : appMode === 'bot'
      ? 'bot'
      : appMode === 'campaign'
        ? 'campaign'
        : appMode === 'host' || appMode === 'guest'
          ? 'online'
          : null;

/**
 * The tracker for this game: the current one, or a fresh one when the game is new (another mode
 * or seat, or a rematch back at the draft). Shared by watchGame and recordForfeit, so a game is
 * recorded once whichever of them gets there first.
 */
function trackerFor(state: GameState, mode: StatMode, seat: Seat, level?: BotLevel): Tracker {
  const isNew =
    !tracker ||
    tracker.mode !== mode ||
    tracker.seat !== seat ||
    (state.phase === 'draft' && state.round === 1 && (tracker.started || tracker.recorded));
  if (isNew)
    tracker = { mode, level: mode === 'bot' ? level : undefined, seat, started: false, drafted: [], rounds: new Set(), cast: [], stolen: 0, minHp: maxHpOf(state), recorded: false };
  const t = tracker!;
  if (!t.started && state.phase !== 'draft' && state.phase !== 'lobby') {
    t.started = true;
    // in hotseat both drafts are made on this device
    const seats: Seat[] = mode === 'hotseat' ? [0, 1] : [seat];
    t.drafted = seats.flatMap((s) => state.players[s].powers);
  }
  return t;
}

/**
 * Follow the app's game state. Call it whenever the state changes; repeated calls with the same
 * state are harmless. `appMode` is App's mode ('local' | 'bot' | 'campaign' | 'host' | 'guest').
 */
export function watchGame(state: GameState | null, appMode: string, seat: Seat, level?: BotLevel) {
  const mode = statMode(appMode);
  if (!state || !mode) {
    tracker = null;
    return;
  }
  const t = trackerFor(state, mode, seat, level);
  if (state.phase === 'draft' || state.phase === 'lobby') return;
  t.minHp = Math.min(t.minHp, state.players[seat].hp);

  if ((state.phase === 'resolve' || state.phase === 'over') && state.events.length && !t.rounds.has(state.round)) {
    t.rounds.add(state.round);
    const seats: Seat[] = mode === 'hotseat' ? [0, 1] : [seat];
    for (const s of seats) {
      const r = roundFacts(state.events, state.before, s);
      t.cast.push(...r.cast.map((c) => c.power));
      if (s === seat) {
        t.stolen += r.stolen;
        for (const e of state.events) t.minHp = Math.min(t.minHp, e.hp[seat]);
        if (mode !== 'hotseat') unlock(checkRound(r, loadUnlocked()));
      }
    }
  }

  if (state.phase === 'over' && !t.recorded) {
    t.recorded = true;
    const o: Seat = seat === 0 ? 1 : 0;
    const w = state.winner;
    const result: GameFacts['result'] = mode === 'hotseat' ? 'hotseat' : w === 'draw' || w === null ? 'draw' : w === seat ? 'win' : 'loss';
    const finished: FinishedGame = {
      record: {
        date: new Date().toISOString(),
        mode,
        level: t.level,
        opponent: state.players[o].name,
        result,
        winner: w === 0 || w === 1 ? state.players[w].name : undefined,
        rounds: state.round,
        hp: [Math.max(0, state.players[seat].hp), Math.max(0, state.players[o].hp)],
      },
      drafted: t.drafted,
      cast: t.cast,
    };
    const stats = recordGame(finished);
    const facts: GameFacts = {
      mode,
      level: t.level,
      result,
      rounds: state.round,
      hp: state.players[seat].hp,
      minHp: t.minHp,
      cast: t.cast,
      stolen: t.stolen,
      maxHp: maxHpOf(state),
      startHp: state.opts?.hp?.[seat],
    };
    unlock(checkGame(facts, { stats, campaign: readCampaign() }, loadUnlocked()));
  }
}

/**
 * The local player left a running game (bot, campaign or online): it goes into the stats as a
 * loss, once per game (the same guard as watchGame, so a game that later reaches 'over', or a
 * second call, is not counted again). Never unlocks achievements. Ignored for hotseat games and
 * outside gameStage 'play': before the first roll nothing is at stake, and a decided game is
 * recorded with its real result (watchGame). Returns true when a loss was recorded.
 */
export function recordForfeit(game: GameState | null, appMode: string, seat: Seat, botLevel?: string, opts?: { tossed?: boolean }): boolean {
  return recordEarlyEnd(game, appMode, seat, 'loss', botLevel, opts);
}

/**
 * Books a win when the online opponent forfeited a running game (left on purpose). Counted in
 * the stats like any win; no achievements, since the game was not played to the end.
 */
export function recordResignWin(game: GameState | null, appMode: string, seat: Seat): boolean {
  return recordEarlyEnd(game, appMode, seat, 'win');
}

function recordEarlyEnd(
  game: GameState | null,
  appMode: string,
  seat: Seat,
  result: 'win' | 'loss',
  botLevel?: string,
  opts?: { tossed?: boolean },
): boolean {
  const mode = statMode(appMode);
  if (!game || !mode || mode === 'hotseat') return false;
  if (gameStage(game, opts) !== 'play') return false;
  const level = botLevel === 'easy' || botLevel === 'normal' || botLevel === 'hard' ? botLevel : undefined;
  const t = trackerFor(game, mode, seat, level);
  if (t.recorded) return false;
  t.recorded = true;
  const o: Seat = seat === 0 ? 1 : 0;
  recordGame({
    record: {
      date: new Date().toISOString(),
      mode,
      level: t.level,
      opponent: game.players[o].name,
      result,
      winner: game.players[result === 'win' ? seat : o].name,
      rounds: game.round,
      hp: [Math.max(0, game.players[seat].hp), Math.max(0, game.players[o].hp)],
      ...(result === 'loss' ? { forfeit: true as const } : {}),
    },
    drafted: t.drafted,
    cast: t.cast,
  });
  return true;
}
