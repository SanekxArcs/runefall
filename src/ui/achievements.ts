import { SAGA } from '../engine/campaign';
// Achievements: checked after every resolved round and at the end of every game.
// `watchGame` is the single entry point from the app: it follows the game state, records the
// finished game in the stats exactly once and announces newly unlocked achievements.
import type { BotLevel } from '../engine/bot';
import { MAX_HP, POWER_IDS, PowerId } from '../engine/data';
import type { GameState, ResolveEvent, Seat } from '../engine/engine';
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
}

export interface Ctx {
  stats: Stats;
  /** Raw 'rf-campaign' entry, if the campaign has saved anything. */
  campaign: unknown;
}

export interface AchievementDef {
  id: string;
  name: string;
  text: string;
  /** Glyph shown on the card. */
  rune: string;
  round?: (r: RoundFacts) => boolean;
  game?: (g: GameFacts, c: Ctx) => boolean;
}

const win = (g: GameFacts) => g.result === 'win';

/** True when the campaign entry says the whole saga is done (tolerates any shape, or none). */
export function campaignDone(raw: unknown): boolean {
  if (!raw || typeof raw !== 'object') return false;
  const o = raw as Record<string, unknown>;
  // the saga's own format: wins per foe id; done once the last foe has fallen
  const last = SAGA[SAGA.length - 1]?.id;
  const wins = o.wins as Record<string, unknown> | undefined;
  if (last && wins && typeof wins === 'object' && typeof wins[last] === 'number' && (wins[last] as number) > 0) return true;
  if (o.completed === true || o.done === true || o.finished === true || o.complete === true) return true;
  const total = typeof o.total === 'number' ? o.total : null;
  for (const k of ['cleared', 'beaten', 'won', 'wins', 'completed']) {
    const v = o[k];
    if (total && Array.isArray(v) && v.length >= total) return true;
    if (total && typeof v === 'number' && v >= total) return true;
  }
  return false;
}

export const ACHIEVEMENTS: AchievementDef[] = [
  { id: 'first-win', rune: 'ᚠ', name: 'Перша кров', text: 'Виграй свій перший двобій', game: win },
  { id: 'last-breath', rune: 'ᚺ', name: 'На останньому подиху', text: 'Перемога з 1 здоровʼя', game: (g) => win(g) && g.hp === 1 },
  { id: 'flawless', rune: 'ᛟ', name: 'Без подряпини', text: `Перемога з повним здоровʼям (${MAX_HP})`, game: (g) => win(g) && g.hp >= MAX_HP },
  { id: 'no-runes', rune: 'ᛁ', name: 'Голими руками', text: 'Перемога без жодної закликаної руни', game: (g) => win(g) && g.cast.length === 0 },
  { id: 'swift', rune: 'ᛊ', name: 'Блискавична сага', text: 'Перемога за 4 раунди або швидше', game: (g) => win(g) && g.rounds <= 4 },
  { id: 'phoenix', rune: 'ᚲ', name: 'Із попелу', text: 'Перемога після того, як мав 3 здоровʼя або менше', game: (g) => win(g) && g.minHp <= 3 },
  { id: 'long-war', rune: 'ᛃ', name: 'Довга зима', text: 'Двобій, що тривав 10 раундів або більше', game: (g) => g.mode !== 'hotseat' && g.rounds >= 10 },
  { id: 'greedy', rune: 'ᚦ', name: 'Загребущі руки', text: 'Вкради 5 або більше жетонів за один двобій', game: (g) => g.mode !== 'hotseat' && g.stolen >= 5 },
  { id: 'heavy-blow', rune: 'ᛏ', name: 'Нищівний удар', text: 'Завдай 8 або більше шкоди за один раунд', round: (r) => r.dmg >= 8 },
  { id: 'shield-wall', rune: 'ᛉ', name: 'Стіна щитів', text: 'Заблокуй 6 або більше ударів за один раунд', round: (r) => r.blocks >= 6 },
  { id: 'full-power', rune: 'ᛞ', name: 'Повна сила', text: 'Заклич руну третього рівня', round: (r) => r.cast.some((c) => c.level >= 2) },
  { id: 'hoard', rune: 'ᚷ', name: 'Скарбниця', text: 'Збери 12 або більше жетонів', round: (r) => r.tokensAfter >= 12 },
  { id: 'lifeblood', rune: 'ᛒ', name: 'Живиця', text: 'Віднови 5 або більше здоровʼя за один раунд', round: (r) => r.healed >= 5 },
  { id: 'beat-easy', rune: 'ᚢ', name: 'Юнгу провчено', text: 'Перемога над легким ботом', game: (g) => win(g) && g.mode === 'bot' && g.level === 'easy' },
  { id: 'beat-normal', rune: 'ᚨ', name: 'Воїна здолано', text: 'Перемога над звичайним ботом', game: (g) => win(g) && g.mode === 'bot' && g.level === 'normal' },
  { id: 'beat-hard', rune: 'ᛗ', name: 'Ярла повалено', text: 'Перемога над важким ботом', game: (g) => win(g) && g.mode === 'bot' && g.level === 'hard' },
  { id: 'bot-streak', rune: 'ᛜ', name: 'Гроза машин', text: '5 перемог поспіль проти ботів', game: (_g, c) => c.stats.botStreak >= 5 },
  { id: 'streak-10', rune: 'ᛋ', name: 'Непохитний', text: '10 перемог поспіль у будь-якому режимі, крім гри удвох', game: (_g, c) => c.stats.streak >= 10 },
  { id: 'online-first', rune: 'ᚱ', name: 'Слава мандрує', text: 'Перша перемога в мережевій грі', game: (g) => win(g) && g.mode === 'online' },
  { id: 'online-5', rune: 'ᛖ', name: 'Гість кожного дому', text: '5 перемог у мережевій грі', game: (_g, c) => c.stats.online.wins >= 5 },
  { id: 'wins-10', rune: 'ᛇ', name: 'Загартований', text: '10 перемог загалом', game: (_g, c) => totalWins(c.stats) >= 10 },
  { id: 'wins-50', rune: 'ᛝ', name: 'Легенда фіорду', text: '50 перемог загалом', game: (_g, c) => totalWins(c.stats) >= 50 },
  { id: 'hotseat', rune: 'ᚹ', name: 'За одним столом', text: 'Зіграй двобій удвох на одному екрані', game: (g) => g.mode === 'hotseat' },
  { id: 'regular', rune: 'ᛚ', name: 'Завсідник медової зали', text: 'Зіграй 25 двобоїв', game: (_g, c) => totalGames(c.stats) >= 25 },
  { id: 'rune-variety', rune: 'ᚾ', name: 'Знавець рун', text: 'Перемагай, закликавши 6 різних рун', game: (_g, c) => c.stats.winRunes.length >= 6 },
  {
    id: 'all-runes', rune: 'ᛈ', name: 'Рунічний мудрець', text: `Заклич кожну з ${POWER_IDS.length} рун хоча б раз`,
    game: (_g, c) => POWER_IDS.every((id) => (c.stats.runes[id]?.cast ?? 0) > 0),
  },
  { id: 'saga-first', rune: 'ᛃ', name: 'Початок саги', text: 'Перша перемога в Сазі', game: (g) => win(g) && g.mode === 'campaign' },
  { id: 'saga-5', rune: 'ᛟ', name: 'Скальди співають', text: '5 перемог у Сазі', game: (_g, c) => c.stats.campaign.wins >= 5 },
  { id: 'saga-done', rune: 'ᛞ', name: 'Кінець саги', text: 'Пройди Сагу до кінця', game: (g, c) => g.mode === 'campaign' && campaignDone(c.campaign) },
];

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
    const raw = localStorage.getItem('rf-campaign');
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
 * Follow the app's game state. Call it whenever the state changes; repeated calls with the same
 * state are harmless. `appMode` is App's mode ('local' | 'bot' | 'campaign' | 'host' | 'guest').
 */
export function watchGame(state: GameState | null, appMode: string, seat: Seat, level?: BotLevel) {
  const mode = statMode(appMode);
  if (!state || !mode) {
    tracker = null;
    return;
  }
  const isNew =
    !tracker ||
    tracker.mode !== mode ||
    tracker.seat !== seat ||
    (state.phase === 'draft' && state.round === 1 && (tracker.started || tracker.recorded));
  if (isNew)
    tracker = { mode, level: mode === 'bot' ? level : undefined, seat, started: false, drafted: [], rounds: new Set(), cast: [], stolen: 0, minHp: MAX_HP, recorded: false };
  const t = tracker!;
  if (state.phase === 'draft' || state.phase === 'lobby') return;
  if (!t.started) {
    t.started = true;
    // in hotseat both drafts are made on this device
    const seats: Seat[] = mode === 'hotseat' ? [0, 1] : [seat];
    t.drafted = seats.flatMap((s) => state.players[s].powers);
  }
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
    };
    unlock(checkGame(facts, { stats, campaign: readCampaign() }, loadUnlocked()));
  }
}
