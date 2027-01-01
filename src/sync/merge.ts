// Joins the saves of two devices. Three versions go in: what this device last had in common with
// the account (`base`), what it has now (`mine`) and what the account has (`theirs`). Each side's
// changes since `base` are kept, so games played apart add up, and a reset or a deleted rune set
// stays deleted. Without a base (the first sign-in on a device) nothing says which games are the
// same ones, so totals take the larger side: never counted twice, and nothing unlocked is lost.
import { DAILY_KEY, SAGA, STORAGE_KEY as CAMPAIGN_KEY, STORY_KEY, sanitize, shiftDateKey } from '../engine/campaign';
import { ACH_KEY } from '../ui/achievements';
import { PURCHASES_KEY, parsePurchases } from '../ui/purchases';
import { isGameKey } from '../ui/progressIO';
import { STATS_KEY, parseStats, type GameRecord, type ModeStats, type Stats } from '../ui/stats';

export type Saves = Record<string, string>;

/** Saved on this device, but a matter of the device: sound, vibration, the second player's name. */
const DEVICE_ONLY = new Set(['runefall-sound', 'runefall-premute', 'runefall-muted', 'rf-haptics', 'rf-name2']);
export const isSyncedKey = (k: string) => isGameKey(k) && !DEVICE_ONLY.has(k);

// ---------- rules for single values; `b` is undefined when there is no common base ----------

/** The side that changed; when both did, `both` decides. */
function pick<T>(b: T | undefined, m: T, t: T, both: (m: T, t: T) => T): T {
  const same = (x: unknown, y: unknown) => JSON.stringify(x) === JSON.stringify(y);
  if (same(m, t)) return m;
  if (b !== undefined && same(m, b)) return t;
  if (b !== undefined && same(t, b)) return m;
  return both(m, t);
}
/** A total that only grows, or starts again from zero after a reset. */
const total = (b: number | undefined, m: number, t: number) => (b === undefined ? Math.max(m, t) : Math.max(0, m + t - b));
/** A record: the larger one, unless a side went down (a reset). */
const best = (b: number | undefined, m: number, t: number) => {
  if (b !== undefined && m < b) return t > b ? t : m;
  if (b !== undefined && t < b) return m > b ? m : t;
  return Math.max(m, t);
};
/** What either side added, without what either side removed. */
function union<T extends string>(b: readonly T[] | undefined, m: readonly T[], t: readonly T[]): T[] {
  const inB = new Set(b ?? []);
  const inM = new Set(m);
  const inT = new Set(t);
  return [...new Set([...t, ...m])].filter((x) => (inM.has(x) && inT.has(x)) || !inB.has(x));
}
/** `f` for every key of the three records; keys left with 0 are dropped. */
function perKey(b: Record<string, number> | undefined, m: Record<string, number>, t: Record<string, number>, f: typeof total) {
  const out: Record<string, number> = {};
  for (const k of new Set([...Object.keys(t), ...Object.keys(m)])) {
    const v = f(b && (b[k] ?? 0), m[k] ?? 0, t[k] ?? 0);
    if (v > 0) out[k] = v;
  }
  return out;
}

const json = (raw: string | undefined): unknown => {
  try {
    return raw === undefined ? null : JSON.parse(raw);
  } catch {
    return null;
  }
};
const obj = (x: unknown) => (x && typeof x === 'object' && !Array.isArray(x) ? (x as Record<string, unknown>) : {});
const strings = (x: unknown) => (Array.isArray(x) ? x.filter((v): v is string => typeof v === 'string') : []);
const numbers = (x: unknown) => Object.fromEntries(Object.entries(obj(x)).filter((e): e is [string, number] => typeof e[1] === 'number' && e[1] > 0));
const num = (x: unknown) => (typeof x === 'number' && Number.isFinite(x) && x > 0 ? Math.floor(x) : 0);

// ---------- rules per key ----------

type Rule = (b: string | undefined, m: string | undefined, t: string | undefined) => string;

const RECENT = 20;
/** Wins in a row at the newest end of the list; `done` when a loss ended it. */
function winsInRow(recent: GameRecord[], counts: (r: GameRecord) => boolean) {
  let n = 0;
  for (const r of recent) {
    if (!counts(r)) continue;
    if (r.result === 'loss') return { n, done: true };
    if (r.result === 'win') n++;
  }
  return { n, done: false };
}

const stats: Rule = (rb, rm, rt) => {
  const b = rb === undefined ? undefined : parseStats(rb);
  const m = parseStats(rm ?? null);
  const t = parseStats(rt ?? null);
  const mode = (f: (s: Stats) => ModeStats): ModeStats => ({
    games: total(b && f(b).games, f(m).games, f(t).games),
    wins: total(b && f(b).wins, f(m).wins, f(t).wins),
    losses: total(b && f(b).losses, f(m).losses, f(t).losses),
  });
  const list = (s: Stats) => s.recent.map((r) => JSON.stringify(r));
  const recent = union(b && list(b), list(m), list(t))
    .map((r) => JSON.parse(r) as GameRecord)
    .sort((x, y) => Date.parse(y.date) - Date.parse(x.date))
    .slice(0, RECENT);
  const streak = (f: (s: Stats) => number, counts: (r: GameRecord) => boolean) =>
    pick(b && f(b), f(m), f(t), (x, y) => {
      const row = winsInRow(recent, counts);
      return row.done ? row.n : Math.max(row.n, x, y);
    });
  const streakNow = streak((s) => s.streak, (r) => r.mode !== 'hotseat');
  const botStreak = streak((s) => s.botStreak, (r) => r.mode === 'bot');
  const runes: Stats['runes'] = {};
  for (const id of new Set([...Object.keys(t.runes), ...Object.keys(m.runes)]) as Set<keyof Stats['runes']>) {
    const c = (s: Stats, k: 'drafted' | 'cast') => s.runes[id]?.[k] ?? 0;
    const drafted = total(b && c(b, 'drafted'), c(m, 'drafted'), c(t, 'drafted'));
    const cast = total(b && c(b, 'cast'), c(m, 'cast'), c(t, 'cast'));
    if (drafted || cast) runes[id] = { drafted, cast };
  }
  const out: Stats = {
    v: 1,
    hotseat: mode((s) => s.hotseat),
    bot: { easy: mode((s) => s.bot.easy), normal: mode((s) => s.bot.normal), hard: mode((s) => s.bot.hard) },
    campaign: mode((s) => s.campaign),
    online: mode((s) => s.online),
    streak: streakNow,
    bestStreak: Math.max(streakNow, best(b?.bestStreak, m.bestStreak, t.bestStreak)),
    botStreak,
    bestBotStreak: Math.max(botStreak, best(b?.bestBotStreak, m.bestBotStreak, t.bestBotStreak)),
    rounds: total(b?.rounds, m.rounds, t.rounds),
    runes,
    winRunes: union(b?.winRunes, m.winRunes, t.winRunes),
    recent,
  };
  return JSON.stringify(out);
};

const campaign: Rule = (rb, rm, rt) => {
  const read = (raw: string | undefined) => {
    const p = sanitize(json(raw));
    // a missing entry gets a random seed: it is no run at all
    return raw ? p : { ...p, trialSeed: 0 };
  };
  const b = rb === undefined ? undefined : read(rb);
  const m = read(rm);
  const t = read(rt);
  const unlocked = best(b?.unlocked, m.unlocked, t.unlocked);
  // the streak belongs to its seed: the two always travel together
  const run = pick(b && [b.trialSeed, b.streak], [m.trialSeed, m.streak], [t.trialSeed, t.streak], (x, y) => (x[1] > y[1] || !y[0] ? x : y));
  const veteran = pick(b && !!b.veteran, !!m.veteran, !!t.veteran, (x, y) => x || y);
  return JSON.stringify({
    unlocked,
    wins: perKey(b?.wins, m.wins, t.wins, total),
    streak: run[1],
    bestStreak: Math.max(run[1], best(b?.bestStreak, m.bestStreak, t.bestStreak)),
    trialSeed: run[0],
    ...(veteran ? { veteran } : {}),
    front: SAGA[unlocked]?.id,
  });
};

const story: Rule = (rb, rm, rt) => {
  const read = (raw: string | undefined) => {
    const o = obj(json(raw));
    return { seen: strings(o.seen), lost: numbers(o.lost), hp: numbers(o.hp) };
  };
  const b = rb === undefined ? undefined : read(rb);
  const m = read(rm);
  const t = read(rt);
  return JSON.stringify({ seen: union(b?.seen, m.seen, t.seen), lost: perKey(b?.lost, m.lost, t.lost, best), hp: perKey(b?.hp, m.hp, t.hp, best) });
};

const daily: Rule = (_b, rm, rt) => {
  const read = (raw: string | undefined) => {
    const o = obj(json(raw));
    const day = (x: unknown) => (typeof x === 'string' && /^\d{4}-\d{2}-\d{2}$/.test(x) ? x : '');
    return {
      date: day(o.date),
      results: Array.isArray(o.results) ? o.results.map((x) => x === true) : [],
      streak: num(o.streak),
      bestStreak: num(o.bestStreak),
      lastWin: day(o.lastWin),
    };
  };
  const m = read(rm);
  const t = read(rt);
  const [early, late] = m.lastWin < t.lastWin ? [m, t] : [t, m];
  // each streak is a run of days up to `lastWin`: runs that touch become one
  let streak = late.streak;
  if (early.lastWin && early.streak && late.streak) {
    const start = (d: typeof m) => shiftDateKey(d.lastWin, 1 - d.streak);
    const from = start(early) < start(late) ? start(early) : start(late);
    if (early.lastWin >= shiftDateKey(start(late), -1)) streak = Math.round((Date.parse(late.lastWin) - Date.parse(from)) / 864e5) + 1;
  }
  const results =
    m.date === t.date
      ? Array.from({ length: Math.max(m.results.length, t.results.length) }, (_, i) => !!m.results[i] || !!t.results[i])
      : (m.date > t.date ? m : t).results;
  return JSON.stringify({
    date: m.date > t.date ? m.date : t.date,
    results,
    streak,
    bestStreak: Math.max(streak, m.bestStreak, t.bestStreak),
    lastWin: late.lastWin,
  });
};

const achievements: Rule = (rb, rm, rt) => {
  const m = obj(json(rm));
  const t = obj(json(rt));
  const out: Record<string, unknown> = {};
  for (const id of union(rb === undefined ? undefined : Object.keys(obj(json(rb))), Object.keys(m), Object.keys(t))) {
    const [x, y] = [m[id], t[id]];
    // the earlier date: that is when it was earned
    out[id] = x === undefined ? y : y === undefined ? x : String(x) < String(y) ? x : y;
  }
  return JSON.stringify(out);
};

const seenLooks: Rule = (rb, rm, rt) =>
  JSON.stringify(union(rb === undefined ? undefined : strings(json(rb)), strings(json(rm)), strings(json(rt))));

const purchases: Rule = (rb, rm, rt) => {
  const m = parsePurchases(rm);
  const t = parsePurchases(rt);
  const owned = { ...m.owned, ...t.owned };
  const done = new Set(Object.values(owned));
  const waiting = union(rb === undefined ? undefined : parsePurchases(rb).waiting, m.waiting, t.waiting).filter((c) => !done.has(c));
  return JSON.stringify({ owned, waiting });
};

const RULES: Record<string, Rule> = {
  [STATS_KEY]: stats,
  [CAMPAIGN_KEY]: campaign,
  [STORY_KEY]: story,
  [DAILY_KEY]: daily,
  [ACH_KEY]: achievements,
  'rf-cosmetics-seen': seenLooks,
  [PURCHASES_KEY]: purchases,
};

/** The saves of both sides in one. `base` is null when this device has never synced with the account. */
export function mergeSaves(base: Saves | null, mine: Saves, theirs: Saves): Saves {
  const out: Saves = {};
  for (const k of [...new Set([...Object.keys(theirs), ...Object.keys(mine)])].sort()) {
    if (!isSyncedKey(k)) continue;
    const [b, m, t] = [base?.[k], mine[k], theirs[k]];
    let v: string | undefined;
    if (m === t) v = m;
    else if (base && m === b && k !== PURCHASES_KEY) v = t;
    else if (base && t === b && k !== PURCHASES_KEY) v = m;
    else if (!base && (m === undefined || t === undefined)) v = m ?? t;
    // a key the base did not have yet was empty then, which is not the same as having no base
    else if (RULES[k]) v = RULES[k](base ? (b ?? '') : undefined, m, t);
    // a setting both sides changed: this device's is the one being looked at; on a first sign-in the account's
    else v = base ? (m ?? t) : t;
    if (v !== undefined) out[k] = v;
  }
  return out;
}

export const sameSaves = (a: Saves, b: Saves) => {
  const keys = Object.keys(a);
  return keys.length === Object.keys(b).length && keys.every((k) => a[k] === b[k]);
};
