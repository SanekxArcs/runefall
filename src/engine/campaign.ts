// Single-player campaign: the Saga ladder of fixed foes, endless Trials against generated ones,
// and the Daily challenge (three generated foes per local date, the same for everyone).
// Pure data and progress logic; the screen lives in ui/Campaign.tsx.
import { MAX_HP, POWERS_PER_PLAYER, PowerId } from './data';
import { BotProfile, scaledProfile, seeded } from './bot';
import type { GameOptions, Rng } from './engine';

export interface Foe {
  id: string;
  /** 'saga' foes have a place on the ladder; 'trial' and 'daily' foes are generated from a seed. */
  kind: 'saga' | 'trial' | 'daily';
  /** Place on the ladder, the streak a trial foe was made for, or the slot (0-2) of a daily foe. */
  index: number;
  /** Daily foes: the local date (YYYY-MM-DD) they belong to. */
  day?: string;
  /**
   * Generated foes: indices into the name, epithet, theme, place, blurb and taunt pools. The
   * words themselves live in the i18n dictionaries (src/i18n/game.ts foeText); saga foes are
   * looked up there by id.
   */
  gen?: FoeGen;
  runes: PowerId[];
  profile: BotProfile;
  /** Starting health: [player, foe]. The player always starts at full health. */
  hp: [number, number];
  /** Starting tokens: [player, foe]. Only some trial foes and chapter bosses bring a purse. */
  tokens?: [number, number];
  /** Full health of the fight when it is not MAX_HP: healing stops there, for both sides. */
  maxHp?: number;
  /** Plays with the very runes the player picks (`runes` are only a fallback). */
  mirror?: boolean;
  /** 0 = easy, 1 = normal, 2 = hard (and a bit beyond). */
  strength: number;
}

export interface FoeGen {
  first: number;
  epithet: number;
  theme: number;
  where: number;
  blurb: number;
  taunt: number;
}

/** Game setup for a fight against `foe`: pass it to newGame(names, foeGameOptions(foe)). */
export const foeGameOptions = (foe: Foe): GameOptions => ({
  ...(foe.maxHp ? { maxHp: foe.maxHp } : {}),
  hp: [...foe.hp],
  ...(foe.tokens ? { tokens: [...foe.tokens] } : {}),
});

interface SagaDef {
  id: string;
  runes: [PowerId, PowerId, PowerId];
  strength: number;
  /** The foe's starting health; the player always starts at MAX_HP. */
  foeHp: number;
  /** Chapter bosses: what makes the fight special (told to the player as foe.<id>.edge). */
  maxHp?: number;
  tokens?: [number, number];
  mirror?: boolean;
}

// The story is in docs/saga.md. Order and strengths come from simulation (scripts/saga-odds.mjs: a
// bot preset plays the player's side).
// Strength alone is not the difficulty: the runes matter as much, hence the uneven numbers.
const CHAPTER_DEFS: SagaDef[][] = [
  // 1. The second bowl
  [
    { id: 'gunnvald', strength: 0, foeHp: 10, runes: ['aim', 'apple', 'plenty'] },
    { id: 'solvi', strength: 0.1, foeHp: 10, runes: ['wisdom', 'watch', 'apple'] },
    { id: 'finn', strength: 0.3, foeHp: 11, runes: ['skald', 'might', 'plenty'] },
    { id: 'eyolf', strength: 0.4, foeHp: 12, runes: ['fury', 'grip', 'might'] },
    { id: 'ragna', strength: 0.2, foeHp: 12, tokens: [0, 3], runes: ['unbroken', 'watch', 'thunder'] },
  ],
  // 2. The fair
  [
    { id: 'viglaf', strength: 0.65, foeHp: 13, runes: ['trick', 'thief', 'doom'] },
    { id: 'thorunn', strength: 0.35, foeHp: 12, runes: ['doom', 'skald', 'thunder'] },
    { id: 'bruni', strength: 0.5, foeHp: 13, runes: ['apple', 'grip', 'plenty'] },
    { id: 'hallvard', strength: 0.2, foeHp: 12, tokens: [0, 3], runes: ['skald', 'wisdom', 'thunder'] },
  ],
  // 3. Wolf Pass
  [
    { id: 'ingvild', strength: 0.4, foeHp: 14, runes: ['hunt', 'aim', 'apple'] },
    { id: 'raven', strength: 0.95, foeHp: 13, runes: ['thief', 'trick', 'aim'] },
    { id: 'groa', strength: 0.85, foeHp: 14, runes: ['doom', 'trick', 'wisdom'] },
    { id: 'ulfrik', strength: 0.8, foeHp: 14, tokens: [0, 3], runes: ['fury', 'hunt', 'thief'] },
  ],
  // 4. The Ice Throne
  [
    { id: 'sveinn', strength: 0.7, foeHp: 13, runes: ['offering', 'bloodpledge', 'thunder'] },
    { id: 'harek', strength: 0.8, foeHp: 14, runes: ['might', 'fury', 'apple'] },
    { id: 'sigrun', strength: 1.05, foeHp: 14, runes: ['thunder', 'plenty', 'watch'] },
    { id: 'isgerd', strength: 0.7, foeHp: 14, runes: ['thunder', 'unbroken', 'might'] },
    { id: 'hrimgar', strength: 0.75, foeHp: 16, maxHp: 20, runes: ['thunder', 'fury', 'thief'] },
  ],
  // 5. The thaw
  [
    { id: 'varga', strength: 1.3, foeHp: 14, runes: ['hunt', 'fury', 'grip'] },
    { id: 'thorkel', strength: 1.2, foeHp: 14, runes: ['fury', 'might', 'thunder'] },
    { id: 'asa', strength: 1.25, foeHp: 14, runes: ['thunder', 'watch', 'aim'] },
    { id: 'gudlaug', strength: 1, foeHp: 15, tokens: [3, 7], runes: ['thunder', 'vengeance', 'apple'] },
  ],
  // 6. Under the roots
  [
    { id: 'eldrid', strength: 1.25, foeHp: 15, runes: ['thunder', 'fury', 'apple'] },
    { id: 'urd', strength: 1.35, foeHp: 15, runes: ['thunder', 'thief', 'apple'] },
    { id: 'verdandi', strength: 1.2, foeHp: 15, runes: ['thunder', 'aim', 'might'] },
    { id: 'astrid', strength: 1.45, foeHp: 15, mirror: true, runes: ['thunder', 'fury', 'apple'] },
    { id: 'skuld', strength: 1.1, foeHp: 15, tokens: [0, 4], runes: ['thunder', 'thief', 'fury'] },
  ],
];

const SAGA_DEFS = CHAPTER_DEFS.flat();

export const SAGA: Foe[] = SAGA_DEFS.map(({ foeHp, ...d }, index) => ({
  ...d,
  kind: 'saga',
  index,
  runes: [...d.runes],
  hp: [MAX_HP, foeHp],
  profile: scaledProfile(d.strength, [...d.runes]),
}));

/** One chapter of the Saga: its foes, the last of them the boss. */
export interface Chapter {
  /** 1-based, as in the texts (chapter.1.title). */
  n: number;
  foes: Foe[];
}

export const CHAPTERS: Chapter[] = CHAPTER_DEFS.map((defs, i) => ({
  n: i + 1,
  foes: defs.map((d) => SAGA.find((f) => f.id === d.id)!),
}));

export const chapterOf = (foe: Foe): Chapter => CHAPTERS.find((c) => c.foes.some((f) => f.id === foe.id)) ?? CHAPTERS[0];
export const isBoss = (foe: Foe) => foe.kind === 'saga' && chapterOf(foe).foes.slice(-1)[0].id === foe.id;

/** Trials open once this saga foe (the last one of chapter 2) has been beaten. */
export const TRIALS_AFTER = SAGA.findIndex((f) => f.id === 'hallvard');
/** The last foe of the Saga as it was before it grew to 27. */
const OLD_LAST = 'hrimgar';

// ---------- Trials: endless generated foes ----------

// Sizes of the word pools generated foes pick from (the words are in the i18n dictionaries,
// as gen.first.N, gen.epithet.N, ...). Changing a size changes every generated foe.
export const GEN_POOLS = { first: 24, epithet: 20, where: 8, blurb: 24, taunt: 16 } as const;

/** Rune pools per foe theme; the theme's title is gen.theme.N in the dictionaries. */
export const THEME_POOLS: PowerId[][] = [
  ['fury', 'grip', 'might', 'thunder', 'apple'],
  ['unbroken', 'watch', 'apple', 'thunder', 'wisdom'],
  ['skald', 'wisdom', 'thunder', 'plenty', 'vengeance'],
  ['trick', 'thief', 'doom', 'might', 'skald'],
  ['hunt', 'aim', 'doom', 'apple', 'plenty'],
  ['offering', 'bloodpledge', 'vengeance', 'thunder', 'grip'],
  ['doom', 'wisdom', 'trick', 'thief', 'watch'],
  ['thunder', 'fury', 'might', 'apple', 'thief'],
  ['plenty', 'thunder', 'hunt', 'watch', 'aim'],
  ['apple', 'watch', 'grip', 'wisdom', 'unbroken'],
];

/** Extra edges a trial foe may bring; a few of them, more often deeper into a streak. */
interface Edge {
  from: number;
  tokens: number;
}
const EDGES: Edge[] = [
  { from: 0, tokens: 2 },
  { from: 6, tokens: 4 },
];

const pickOne = <T>(xs: T[], rng: Rng): T => xs[Math.floor(rng() * xs.length)];
const pickIndex = (n: number, rng: Rng): number => Math.floor(rng() * n);

// Trials climb in tiers of four foes: within a tier the foe gets smarter, each new tier adds a
// point of health (13, then 14) and eases the mind back a little, so the chance to win falls
// smoothly instead of in steps. From the third tier on only the mind keeps growing (capped at 2).
// Simulated for a normal-strength player: ~80% at streak 0, ~60% at 4, ~48% at 10, ~38% from 12 on.

/** Strength of a trial foe for a given streak. */
export function trialStrength(streak: number): number {
  const s = Math.max(0, Math.floor(streak));
  const x = s < 4 ? 0.9 + 0.15 * s : s < 8 ? 1.3 + 0.05 * (s - 4) : Math.min(2, 1.1 + 0.1 * (s - 8));
  return Math.round(x * 100) / 100;
}

/** Starting health of a trial foe: 12, then one more every four wins, up to 14. */
export const trialFoeHp = (streak: number) => 12 + Math.min(2, Math.floor(Math.max(0, streak) / 4));

interface GenSpec {
  strength: number;
  foeHp: number;
  /** Purses this foe may bring (none for daily foes, whose strength is fixed). */
  edges: Edge[];
}

/**
 * Mixes a seed and a salt into one 32-bit rng seed. Integer maths only: a plain product of a big
 * seed loses its low digits, and with them the salt, so neighbouring foes came out the same.
 */
function mixSeed(seed: number, salt: number) {
  let h = Math.imul(seed, 0x9e3779b1) ^ Math.imul(salt + 1, 0x85ebca6b);
  h = Math.imul(h ^ (h >>> 16), 0xc2b2ae35);
  return (h ^ (h >>> 13)) >>> 0;
}

/** One generated foe: theme, runes, name and lines picked by an rng made from `seed` and `salt`. */
function generate(seed: number, salt: number, spec: GenSpec) {
  const rng = seeded(mixSeed(seed, salt));
  const theme = pickIndex(THEME_POOLS.length, rng);
  const pool = [...THEME_POOLS[theme]];
  const runes: PowerId[] = [];
  while (runes.length < POWERS_PER_PLAYER) runes.push(pool.splice(Math.floor(rng() * pool.length), 1)[0]);
  const first = pickIndex(GEN_POOLS.first, rng);
  const epithet = pickIndex(GEN_POOLS.epithet, rng);
  const where = pickIndex(GEN_POOLS.where, rng);
  const blurb = pickIndex(GEN_POOLS.blurb, rng);
  // about one foe in four brings a purse; the bigger one only later in a streak
  const edge = rng() < 0.25 && spec.edges.length ? pickOne(spec.edges, rng) : null;
  // picked last, so foes generated before taunts existed keep their names and runes
  const taunt = pickIndex(GEN_POOLS.taunt, rng);
  const gen: FoeGen = { first, epithet, theme, where, blurb, taunt };
  return {
    gen,
    runes,
    profile: scaledProfile(spec.strength, [...runes]),
    hp: [MAX_HP, spec.foeHp] as [number, number],
    ...(edge ? { tokens: [0, edge.tokens] as [number, number] } : {}),
    strength: spec.strength,
  };
}

/** A trial foe made from `seed`, scaled by the current `streak`. Same seed and streak, same foe. */
export function trialFoe(seed: number, streak: number): Foe {
  return {
    id: `trial-${seed}-${streak}`,
    kind: 'trial',
    index: streak,
    ...generate(seed, streak, {
      strength: trialStrength(streak),
      foeHp: trialFoeHp(streak),
      edges: EDGES.filter((e) => streak >= e.from),
    }),
  };
}

// ---------- Daily challenge ----------
// Three generated foes per local date, the same for everyone who plays that day. Each slot is
// fought once, in order; a win or a loss (leaving counts as a loss) uses the slot up.
// The daily streak counts consecutive days with at least one win: three fights at fixed, rising
// strength are a real test, and one win a day keeps the habit without punishing a bad last fight.

export const DAILY_FIGHTS = 3;
/** Bot strength of the three daily foes, easiest first. */
export const DAILY_STRENGTHS = [1.0, 1.3, 1.6] as const;
const DAILY_HP = [12, 13, 14] as const;

const pad2 = (n: number) => String(n).padStart(2, '0');

/** Local date as YYYY-MM-DD (the player's own midnight starts a new day). */
export const dateKey = (d: Date = new Date()) => `${d.getFullYear()}-${pad2(d.getMonth() + 1)}-${pad2(d.getDate())}`;

const KEY_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
export const isDateKey = (k: unknown): k is string => typeof k === 'string' && KEY_RE.test(k);

/** The date `days` after `key` (negative for earlier), as YYYY-MM-DD. */
export function shiftDateKey(key: string, days: number): string {
  const m = KEY_RE.exec(key);
  if (!m) return key;
  // UTC arithmetic: no daylight-saving surprises
  const d = new Date(Date.UTC(+m[1], +m[2] - 1, +m[3] + days));
  return `${d.getUTCFullYear()}-${pad2(d.getUTCMonth() + 1)}-${pad2(d.getUTCDate())}`;
}

/** A stable seed (1..1e9) for a date key: FNV-1a over the text. */
export function dateSeed(key: string): number {
  let h = 2166136261;
  for (const ch of `rf-daily:${key}`) h = Math.imul(h ^ ch.charCodeAt(0), 16777619);
  return ((h >>> 0) % 1e9) + 1;
}

/** The daily foe for `key` in `slot` (0-2). Same date and slot, same foe, on every device. */
export function dailyFoe(key: string, slot: number): Foe {
  const s = Math.max(0, Math.min(DAILY_FIGHTS - 1, Math.floor(slot)));
  return {
    id: `daily-${key}-${s}`,
    kind: 'daily',
    index: s,
    day: key,
    ...generate(dateSeed(key), s, { strength: DAILY_STRENGTHS[s], foeHp: DAILY_HP[s], edges: [] }),
  };
}

export const dailyFoes = (key: string) => Array.from({ length: DAILY_FIGHTS }, (_, i) => dailyFoe(key, i));

export interface DailyProgress {
  /** The day `results` belong to. */
  date: string;
  /** Result per fought slot, in order (true = win). */
  results: boolean[];
  /** Consecutive days with at least one win, ending on `lastWin`. */
  streak: number;
  bestStreak: number;
  /** Last day with a daily win ('' if none yet). */
  lastWin: string;
}

export const DAILY_KEY = 'rf-daily';

export const freshDaily = (today: string): DailyProgress => ({ date: today, results: [], streak: 0, bestStreak: 0, lastWin: '' });

/** Accepts anything and returns valid daily progress for `today` (a new day starts with no fights). */
export function sanitizeDaily(raw: unknown, today: string): DailyProgress {
  const base = freshDaily(today);
  if (!raw || typeof raw !== 'object') return base;
  const r = raw as Partial<DailyProgress>;
  const streak = nonNeg(r.streak);
  const lastWin = isDateKey(r.lastWin) ? r.lastWin : '';
  const sameDay = r.date === today && Array.isArray(r.results);
  return {
    date: today,
    results: sameDay ? r.results!.slice(0, DAILY_FIGHTS).map((x) => x === true) : [],
    streak: lastWin ? streak : 0,
    bestStreak: Math.max(streak, nonNeg(r.bestStreak)),
    lastWin,
  };
}

export function loadDaily(today: string = dateKey()): DailyProgress {
  try {
    const s = localStorage.getItem(DAILY_KEY);
    return sanitizeDaily(s ? JSON.parse(s) : null, today);
  } catch {
    return freshDaily(today);
  }
}

export function saveDaily(p: DailyProgress) {
  try {
    localStorage.setItem(DAILY_KEY, JSON.stringify(p));
  } catch {
    /* storage may be blocked */
  }
}

/** The streak as it stands on `today`: alive while the last win was today or yesterday, else 0. */
export const dailyStreak = (p: DailyProgress, today: string) =>
  p.lastWin === today || p.lastWin === shiftDateKey(today, -1) ? p.streak : 0;

export const dailyWins = (p: DailyProgress) => p.results.filter(Boolean).length;

/** The slot waiting today, or null when all three are fought. */
export const nextDailySlot = (p: DailyProgress): number | null => (p.results.length < DAILY_FIGHTS ? p.results.length : null);

/** The daily foe waiting today, or null when the day is done. */
export const currentDaily = (p: DailyProgress): Foe | null => {
  const s = nextDailySlot(p);
  return s === null ? null : dailyFoe(p.date, s);
};

/**
 * Daily progress after a finished fight with daily `foe`. Pure. Counts only on the foe's own day
 * (`p` must be loaded for it) and only for the slot waiting there; anything else changes nothing.
 */
export function recordDaily(p: DailyProgress, foe: Foe, won: boolean): DailyProgress {
  if (foe.kind !== 'daily' || !foe.day || p.date !== foe.day) return p;
  if (foe.index !== p.results.length || p.results.length >= DAILY_FIGHTS) return p;
  const n: DailyProgress = { ...p, results: [...p.results, won] };
  // only a day after the last daily win extends the streak (a clock set back must not rewind it)
  if (won && foe.day > n.lastWin) {
    n.streak = n.lastWin && n.lastWin === shiftDateKey(foe.day, -1) ? n.streak + 1 : 1;
    n.lastWin = foe.day;
    n.bestStreak = Math.max(n.bestStreak, n.streak);
  }
  return n;
}

/** The date of the stored daily record ('' if none or unreadable). */
function storedDailyDate(): string {
  try {
    const s = localStorage.getItem(DAILY_KEY);
    const d = s ? (JSON.parse(s) as { date?: unknown })?.date : '';
    return isDateKey(d) ? d : '';
  } catch {
    return '';
  }
}

/**
 * Which day a finished daily fight is booked on: the foe's own day, so a fight started before
 * midnight still counts, unless a newer day is already on record (or the foe is from the future).
 */
function dailyBookDay(foe: Foe, today: string): string {
  const stored = storedDailyDate();
  return foe.day && foe.day <= today && (!stored || stored <= foe.day) ? foe.day : today;
}

// ---------- Progress ----------

export interface CampaignProgress {
  /** Index of the furthest saga foe that can be fought. */
  unlocked: number;
  /** Wins per foe id. */
  wins: Record<string, number>;
  /** Current trial streak and the best one ever. */
  streak: number;
  bestStreak: number;
  /** Seed of the current trial run. */
  trialSeed: number;
  /** Finished the Saga when it had 13 foes and ended with Hrimgar: that still counts as done. */
  veteran?: true;
}

/** What is stored: places on the ladder change between versions, so the front is kept by id too. */
type SavedProgress = Partial<CampaignProgress> & { front?: string };

export const STORAGE_KEY = 'rf-campaign';
/** What the player has read of the Saga's story and how the fights went (ui/story.ts). */
export const STORY_KEY = 'rf-saga-story';

export const freshProgress = (): CampaignProgress => ({
  unlocked: 0,
  wins: {},
  streak: 0,
  bestStreak: 0,
  trialSeed: 1 + Math.floor(Math.random() * 1e9),
});

const nonNeg = (x: unknown, d = 0) => (typeof x === 'number' && Number.isFinite(x) && x >= 0 ? Math.floor(x) : d);

/** The ladder of the saves without a `front`: their `unlocked` is a place on this one. */
const OLD_LADDER = ['gunnvald', 'solvi', 'eyolf', 'ragna', 'viglaf', 'hallvard', 'ingvild', 'groa', 'ulfrik', 'sveinn', 'harek', 'sigrun', OLD_LAST];

/** The place on today's ladder of the furthest foe a save had open. */
function savedFront(r: SavedProgress): number {
  // an id this version does not know comes from a newer one: the wins have to do
  const id = typeof r.front === 'string' ? r.front : OLD_LADDER[Math.min(nonNeg(r.unlocked), OLD_LADDER.length - 1)];
  return Math.max(0, SAGA.findIndex((f) => f.id === id));
}

/**
 * The furthest saga foe that can be fought, judged by wins per foe id: one past the furthest foe
 * ever beaten. Ids are stable, places on the ladder are not, so this keeps saves made before the
 * ladder was reordered sensible (an already beaten foe never locks again).
 */
function frontFromWins(wins: Record<string, number>): number {
  let front = 0;
  SAGA.forEach((f, i) => {
    if ((wins[f.id] ?? 0) > 0) front = Math.max(front, i + 1);
  });
  return front;
}

/** Accepts anything (e.g. a stale or edited localStorage value) and returns valid progress. */
export function sanitize(raw: unknown): CampaignProgress {
  const base = freshProgress();
  if (!raw || typeof raw !== 'object') return base;
  const r = raw as SavedProgress;
  const wins: Record<string, number> = {};
  if (r.wins && typeof r.wins === 'object') {
    for (const [k, v] of Object.entries(r.wins)) if (typeof k === 'string' && nonNeg(v) > 0) wins[k] = nonNeg(v);
  }
  const streak = nonNeg(r.streak);
  const veteran = r.veteran === true || (typeof r.front !== 'string' && (wins[OLD_LAST] ?? 0) > 0);
  return {
    unlocked: Math.min(SAGA.length - 1, Math.max(savedFront(r), frontFromWins(wins))),
    wins,
    streak,
    bestStreak: Math.max(streak, nonNeg(r.bestStreak)),
    trialSeed: nonNeg(r.trialSeed, base.trialSeed) || base.trialSeed,
    ...(veteran ? { veteran } : {}),
  };
}

export function loadProgress(): CampaignProgress {
  try {
    const s = localStorage.getItem(STORAGE_KEY);
    return sanitize(s ? JSON.parse(s) : null);
  } catch {
    return freshProgress();
  }
}

export function saveProgress(p: CampaignProgress) {
  const saved: SavedProgress = { ...p, front: SAGA[p.unlocked]?.id };
  try {
    localStorage.setItem(STORAGE_KEY, JSON.stringify(saved));
  } catch {
    /* storage may be blocked: progress just lives for this visit */
  }
}

/** Forget all saga and trial progress (for a "reset the Saga" button). */
export function resetCampaignProgress() {
  try {
    localStorage.removeItem(STORAGE_KEY);
    localStorage.removeItem(STORY_KEY);
  } catch {
    /* ignore */
  }
}

const beat = (p: CampaignProgress, id: string) => (p.wins[id] ?? 0) > 0;

/** The whole saga is beaten once the last foe has a win. */
export const sagaDone = (p: CampaignProgress) => beat(p, SAGA[SAGA.length - 1].id);

/** Trials open with chapter 2 done. Whoever beat Hrimgar had them open, even in very old saves. */
export const trialsOpen = (p: CampaignProgress) => beat(p, SAGA[TRIALS_AFTER].id) || beat(p, OLD_LAST) || sagaDone(p);

/** The chapter's boss has fallen. */
export const chapterDone = (p: CampaignProgress, c: Chapter) => beat(p, c.foes[c.foes.length - 1].id);

/**
 * The saga foe to fight next: the furthest open one, or, once that has fallen, the first foe that
 * was passed by (foes added later stand open before the front of an older save). Null when all are beaten.
 */
export const nextSagaFoe = (p: CampaignProgress): Foe | null => {
  const front = SAGA[p.unlocked];
  return beat(p, front.id) ? (SAGA.find((f) => !beat(p, f.id)) ?? null) : front;
};

/** Where a win over `foe` leads: the next open foe not beaten yet, or simply the next one on the ladder. */
export function foeAfter(p: CampaignProgress, foe: Foe): Foe | undefined {
  const ahead = SAGA.slice(foe.index + 1, p.unlocked + 1);
  return ahead.find((f) => !beat(p, f.id)) ?? nextSagaFoe(p) ?? ahead[0];
}

/** Saga foes beaten at least once. */
export const sagaBeaten = (p: CampaignProgress) => SAGA.filter((f) => (p.wins[f.id] ?? 0) > 0).length;

/** Progress after a finished game against `foe`. Pure: returns a new object. */
export function recordResult(p: CampaignProgress, foe: Foe, won: boolean): CampaignProgress {
  const n: CampaignProgress = { ...p, wins: { ...p.wins } };
  if (foe.kind === 'saga') {
    if (won) {
      n.wins[foe.id] = (n.wins[foe.id] ?? 0) + 1;
      n.unlocked = Math.min(SAGA.length - 1, Math.max(n.unlocked, foe.index + 1));
    }
    return n;
  }
  // daily fights live in their own progress (recordDaily)
  if (foe.kind === 'daily') return n;
  // a trial counts only for the foe of the current streak (not a rematch of an older one)
  if (foe.index !== p.streak) return n;
  if (won) {
    n.streak = p.streak + 1;
    n.bestStreak = Math.max(p.bestStreak, n.streak);
  } else {
    n.streak = 0;
    n.trialSeed = (Math.imul(p.trialSeed, 48271) >>> 0) % 2147483647 || 1;
  }
  return n;
}

/** The trial foe waiting at the current streak. */
export const currentTrial = (p: CampaignProgress) => trialFoe(p.trialSeed, p.streak);

/** Progress before and after one recorded game (e.g. for "streak ended at N · best M"). */
export interface CampaignOutcome {
  before: CampaignProgress;
  after: CampaignProgress;
  /** Daily fights: the daily progress on both sides of the change. */
  daily?: { before: DailyProgress; after: DailyProgress };
}

/** Load, record and save in one go, keeping both sides of the change. `today` is for tests. */
export function recordOutcome(foe: Foe, won: boolean, today: string = dateKey()): CampaignOutcome {
  const before = loadProgress();
  const after = recordResult(before, foe, won);
  saveProgress(after);
  if (foe.kind !== 'daily') return { before, after };
  // the saved daily record is from a later day than the clock says (clock set back): leave it be
  const saved = storedDailyDate();
  if (saved && saved > today) {
    const kept = loadDaily(saved);
    return { before, after, daily: { before: kept, after: kept } };
  }
  const stored = loadDaily(dailyBookDay(foe, today));
  const dAfter = recordDaily(stored, foe, won);
  if (dAfter !== stored) saveDaily(dAfter);
  return { before, after, daily: { before: stored, after: dAfter } };
}

/**
 * The player walked away from a running fight with `foe`: it counts as a loss (a trial streak
 * ends, a daily slot is used up, a saga foe stays where it was). Call it once per abandoned game.
 */
export const recordForfeitFor = (foe: Foe, today?: string): CampaignOutcome => recordOutcome(foe, false, today);
