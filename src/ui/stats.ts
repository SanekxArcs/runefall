// Local play statistics, kept per device in localStorage. Every access is guarded: private
// windows and full storage just mean nothing gets remembered.
import type { BotLevel } from '../engine/bot';
import { POWER_IDS, PowerId } from '../engine/data';

export type StatMode = 'hotseat' | 'bot' | 'campaign' | 'online';

export interface ModeStats {
  games: number;
  wins: number;
  losses: number;
}

export interface GameRecord {
  /** ISO date and time the game ended. */
  date: string;
  mode: StatMode;
  level?: BotLevel;
  opponent: string;
  /** From the local player's side; hotseat games have no side, only a winner. */
  result: 'win' | 'loss' | 'draw' | 'hotseat';
  winner?: string;
  rounds: number;
  /** Final health: [local player (seat 0 in hotseat), opponent]. */
  hp: [number, number];
  /** The local player left before the end: counted as a loss. */
  forfeit?: true;
}

export interface RuneCount {
  drafted: number;
  cast: number;
}

export interface Stats {
  v: 1;
  hotseat: ModeStats;
  bot: Record<BotLevel, ModeStats>;
  campaign: ModeStats;
  online: ModeStats;
  /** Wins in a row against the bot, in the campaign or online. */
  streak: number;
  bestStreak: number;
  botStreak: number;
  bestBotStreak: number;
  rounds: number;
  runes: Partial<Record<PowerId, RuneCount>>;
  /** Runes cast at least once in a game the local player went on to win. */
  winRunes: PowerId[];
  recent: GameRecord[];
}

export const STATS_KEY = 'rf-stats';
const RECENT = 20;

const mode = (): ModeStats => ({ games: 0, wins: 0, losses: 0 });

export const emptyStats = (): Stats => ({
  v: 1,
  hotseat: mode(),
  bot: { easy: mode(), normal: mode(), hard: mode() },
  campaign: mode(),
  online: mode(),
  streak: 0,
  bestStreak: 0,
  botStreak: 0,
  bestBotStreak: 0,
  rounds: 0,
  runes: {},
  winRunes: [],
  recent: [],
});

const num = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) && x >= 0 ? Math.floor(x) : 0);
const MODES: StatMode[] = ['hotseat', 'bot', 'campaign', 'online'];
const LEVELS: BotLevel[] = ['easy', 'normal', 'hard'];
const RESULTS: GameRecord['result'][] = ['win', 'loss', 'draw', 'hotseat'];
const str = (x: unknown, max = 40) => (typeof x === 'string' ? x.slice(0, max) : '');

/** One stored game, checked field by field; null when it can't be shown sensibly. */
export function fixRecord(x: unknown): GameRecord | null {
  if (!x || typeof x !== 'object' || Array.isArray(x)) return null;
  const o = x as Record<string, unknown>;
  const mode = o.mode as StatMode;
  const result = o.result as GameRecord['result'];
  if (!MODES.includes(mode) || !RESULTS.includes(result)) return null;
  if (typeof o.date !== 'string' || Number.isNaN(Date.parse(o.date))) return null;
  const hp = Array.isArray(o.hp) ? o.hp : [];
  const r: GameRecord = {
    date: o.date,
    mode,
    opponent: str(o.opponent),
    result,
    rounds: num(o.rounds),
    hp: [Math.min(99, num(hp[0])), Math.min(99, num(hp[1]))],
  };
  if (mode === 'bot' && LEVELS.includes(o.level as BotLevel)) r.level = o.level as BotLevel;
  if (typeof o.winner === 'string') r.winner = str(o.winner);
  if (o.forfeit === true) r.forfeit = true;
  return r;
}

const fixMode = (x: unknown): ModeStats => {
  const o = (x && typeof x === 'object' ? x : {}) as Partial<ModeStats>;
  return { games: num(o.games), wins: num(o.wins), losses: num(o.losses) };
};

/** Reads whatever is stored, filling gaps so an old or damaged entry never breaks the UI. */
export function parseStats(raw: string | null): Stats {
  const base = emptyStats();
  if (!raw) return base;
  try {
    const o = JSON.parse(raw) as Partial<Stats>;
    if (!o || typeof o !== 'object') return base;
    const bot = (o.bot && typeof o.bot === 'object' ? o.bot : {}) as Partial<Record<BotLevel, ModeStats>>;
    const runes: Stats['runes'] = {};
    if (o.runes && typeof o.runes === 'object') {
      for (const [k, v] of Object.entries(o.runes)) {
        if (!POWER_IDS.includes(k as PowerId)) continue;
        const c = (v && typeof v === 'object' ? v : {}) as Partial<RuneCount>;
        runes[k as PowerId] = { drafted: num(c.drafted), cast: num(c.cast) };
      }
    }
    return {
      v: 1,
      hotseat: fixMode(o.hotseat),
      bot: { easy: fixMode(bot.easy), normal: fixMode(bot.normal), hard: fixMode(bot.hard) },
      campaign: fixMode(o.campaign),
      online: fixMode(o.online),
      streak: num(o.streak),
      bestStreak: num(o.bestStreak),
      botStreak: num(o.botStreak),
      bestBotStreak: num(o.bestBotStreak),
      rounds: num(o.rounds),
      runes,
      winRunes: Array.isArray(o.winRunes)
        ? Array.from(new Set(o.winRunes.filter((x): x is PowerId => typeof x === 'string' && POWER_IDS.includes(x as PowerId))))
        : [],
      recent: Array.isArray(o.recent)
        ? o.recent.map(fixRecord).filter((r): r is GameRecord => r !== null).slice(0, RECENT)
        : [],
    };
  } catch {
    return base;
  }
}

export function loadStats(): Stats {
  try {
    return parseStats(localStorage.getItem(STATS_KEY));
  } catch {
    return emptyStats();
  }
}

function saveStats(s: Stats) {
  try {
    localStorage.setItem(STATS_KEY, JSON.stringify(s));
  } catch {
    /* ignore */
  }
}

export function resetStats() {
  try {
    localStorage.removeItem(STATS_KEY);
  } catch {
    /* ignore */
  }
}

/** Everything needed to log one finished game. */
export interface FinishedGame {
  record: GameRecord;
  drafted: PowerId[];
  cast: PowerId[];
}

/** Pure: the stats after one more finished game (a forfeit is just a loss with a flag). */
export function addGame(prev: Stats, g: FinishedGame): Stats {
  const s: Stats = structuredClone(prev);
  const r = g.record;
  const bucket = r.mode === 'bot' ? s.bot[r.level ?? 'normal'] : s[r.mode];
  bucket.games += 1;
  if (r.result === 'win') bucket.wins += 1;
  if (r.result === 'loss') bucket.losses += 1;
  if (r.mode !== 'hotseat') {
    if (r.result === 'win') {
      s.streak += 1;
      s.bestStreak = Math.max(s.bestStreak, s.streak);
    } else if (r.result === 'loss') s.streak = 0;
  }
  if (r.mode === 'bot') {
    if (r.result === 'win') {
      s.botStreak += 1;
      s.bestBotStreak = Math.max(s.bestBotStreak, s.botStreak);
    } else if (r.result === 'loss') s.botStreak = 0;
  }
  s.rounds += r.rounds;
  const rune = (id: PowerId) => (s.runes[id] ??= { drafted: 0, cast: 0 });
  g.drafted.forEach((id) => (rune(id).drafted += 1));
  g.cast.forEach((id) => (rune(id).cast += 1));
  if (r.result === 'win') for (const id of g.cast) if (!s.winRunes.includes(id)) s.winRunes.push(id);
  s.recent = [r, ...s.recent].slice(0, RECENT);
  return s;
}

/** Saves one finished game and returns the new totals. */
export function recordGame(g: FinishedGame): Stats {
  const s = addGame(loadStats(), g);
  saveStats(s);
  return s;
}

export const totalWins = (s: Stats) =>
  s.campaign.wins + s.online.wins + s.bot.easy.wins + s.bot.normal.wins + s.bot.hard.wins;
export const totalLosses = (s: Stats) =>
  s.campaign.losses + s.online.losses + s.bot.easy.losses + s.bot.normal.losses + s.bot.hard.losses;
export const totalGames = (s: Stats) =>
  s.hotseat.games + s.campaign.games + s.online.games + s.bot.easy.games + s.bot.normal.games + s.bot.hard.games;

/** Runes by how often they were drafted and cast, most used first. */
export function favouriteRunes(s: Stats, n = 3): { id: PowerId; drafted: number; cast: number }[] {
  return (Object.entries(s.runes) as [PowerId, RuneCount][])
    .map(([id, c]) => ({ id, ...c }))
    .filter((r) => r.drafted + r.cast > 0)
    .sort((a, b) => b.cast + b.drafted - (a.cast + a.drafted) || b.cast - a.cast)
    .slice(0, n);
}
