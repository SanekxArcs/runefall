// Computer opponent. Pure functions over the game state, so they can be tested without the UI.
// The bot never looks at the other player's secret rune pick.
// Every bot is described by a BotProfile; the three menu levels are just presets.
import { DICE, Face, FaceKind, POWERS, POWERS_PER_PLAYER, POWER_IDS, PowerId, ROLLS_PER_ROUND } from './data';
import { GameState, Pick, Rng, Seat, face, other, resolveRound, surgeHits } from './engine';

export type BotLevel = 'easy' | 'normal' | 'hard';

export const BOT_LEVELS: BotLevel[] = ['easy', 'normal', 'hard'];

export interface BotProfile {
  /** How dice are kept: by feel, one die at a time against an average reroll, or by sampling every keep. */
  keep: 'random' | 'greedy' | 'search';
  /** Random spread added to each rune option's value (± this much). */
  pickNoise: number;
  /** Chance to skip the rune phase outright. */
  skipChance: number;
  /** Per-die chance to flip a keep decision. */
  misjudge: number;
  /** Weigh its rune against what the opponent could call. */
  lookOpponent: boolean;
  /** How much it values keeping tokens for a stronger cast next round (0 = spends freely). */
  saveTokens: number;
  /** Fixed runes, fully random, from the decent ones, or a random strong combination. */
  draft: PowerId[] | 'random' | 'good' | 'strong';
}

export const BOT_PROFILES: Record<BotLevel, BotProfile> = {
  easy: { keep: 'greedy', pickNoise: 6, skipChance: 0.25, misjudge: 0.2, lookOpponent: false, saveTokens: 0, draft: 'good' },
  normal: { keep: 'greedy', pickNoise: 1.5, skipChance: 0, misjudge: 0.05, lookOpponent: false, saveTokens: 0, draft: 'good' },
  hard: { keep: 'search', pickNoise: 0, skipChance: 0, misjudge: 0, lookOpponent: true, saveTokens: 0.35, draft: 'strong' },
};

export const toProfile = (p: BotLevel | BotProfile): BotProfile => (typeof p === 'string' ? BOT_PROFILES[p] : p);

const shuffle = <T>(xs: T[], rng: Rng): T[] => {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

/** Small deterministic generator, so the cached estimates below are the same everywhere. */
export function seeded(seed: number): Rng {
  let x = seed >>> 0 || 1;
  return () => {
    x = (Math.imul(x, 1664525) + 1013904223) >>> 0;
    return x / 4294967296;
  };
}

// ---------- Rune worth ----------
// A rough worth of every rune level, measured by playing random rounds with and without it.
// Measured rather than written down, so it follows the rune numbers when they get rebalanced.

const worthCache = new Map<string, number>();

function measureWorth(power: PowerId, level: 0 | 1 | 2): number {
  const rng = seeded(1 + POWER_IDS.indexOf(power) * 7 + level);
  const n = 40;
  let total = 0;
  for (let k = 0; k < n; k++) {
    const mine = DICE.map((d) => Math.floor(rng() * d.length));
    const theirs = DICE.map((d) => Math.floor(rng() * d.length));
    const oppPower = POWER_IDS[Math.floor(rng() * POWER_IDS.length)];
    const oppLevel = (rng() < 0.6 ? 0 : 1) as 0 | 1;
    // the opponent calls a rune a bit more than half the time
    const oppPick: Pick | null = rng() < 0.6 ? { power: oppPower, level: oppLevel, x: 2 } : null;
    const cost = POWERS[power].costs[level];
    const base = {
      phase: 'favor',
      round: 3,
      first: (k % 2) as Seat,
      turn: 0,
      players: [
        { name: 'a', hp: 10, tokens: cost, powers: [power], pick: null },
        { name: 'b', hp: 10, tokens: POWERS[oppPower].costs[oppLevel] + 2, powers: [oppPower], pick: oppPick },
      ],
      winner: null,
    } as unknown as GameState;
    const pick: Pick = POWERS[power].sacrifice ? { power, level, x: 2 } : { power, level };
    // the rune's own price is left out: this is what it does, not what it costs
    const withIt = playOut1(base, 0, mine, theirs, pick, oppPick);
    const without = playOut1(base, 0, mine, theirs, null, oppPick);
    total += withIt.hpSwing - without.hpSwing + (withIt.tokens - without.tokens + cost) * 0.3;
  }
  return total / n;
}

function playOut1(s: GameState, seat: Seat, mine: number[], theirs: number[], plan: Pick | null, theirPlan: Pick | null) {
  const t = lightRound(s, seat, mine, theirs, plan, theirPlan);
  resolveRound(t);
  const o = other(seat);
  const me = t.players[seat];
  const them = t.players[o];
  const hpSwing = t.winner === seat ? 12 : t.winner === o ? -12 : me.hp - them.hp;
  return { hpSwing, tokens: me.tokens - them.tokens };
}

/** Worth of calling `power` at `level` in an ordinary round, in health-point terms. */
export function runeWorth(power: PowerId, level: 0 | 1 | 2): number {
  const key = `${power}:${level}:${POWERS[power].costs.join(',')}:${POWERS[power].values.join(',')}`;
  let v = worthCache.get(key);
  if (v === undefined) {
    v = measureWorth(power, level);
    worthCache.set(key, v);
  }
  return v;
}

/** How good a rune is for drafting: its best level's worth against what that level costs. */
function draftScore(power: PowerId): number {
  let best = -Infinity;
  for (const level of [0, 1, 2] as const) {
    const cost = POWERS[power].costs[level];
    best = Math.max(best, runeWorth(power, level) / (2 + cost * 0.35));
  }
  return best;
}

/** The value of having `tokens` for the next round: the best rune level they (plus a little gold) would buy. */
function futureCast(powers: PowerId[], tokens: number): number {
  let best = 0;
  for (const power of powers) {
    for (const level of [0, 1, 2] as const) {
      if (POWERS[power].costs[level] <= tokens + 2) best = Math.max(best, runeWorth(power, level));
    }
  }
  return best;
}

// ---------- Draft ----------

const GOOD: PowerId[] = ['thunder', 'fury', 'thief', 'trick', 'apple', 'hunt', 'aim', 'grip', 'might', 'watch', 'unbroken'];
/** Runes that hurt the opponent directly; every strong set has at least one. */
const DAMAGE: PowerId[] = ['thunder', 'fury', 'hunt', 'aim', 'might'];

/** A random set from the best runes by measured worth, with at least one damage dealer. */
export function strongDraft(rng: Rng): PowerId[] {
  const ranked = [...POWER_IDS].sort((a, b) => draftScore(b) - draftScore(a));
  const pool = ranked.slice(0, 9);
  for (let tries = 0; tries < 20; tries++) {
    const pick = shuffle(pool, rng).slice(0, POWERS_PER_PLAYER);
    if (pick.some((p) => DAMAGE.includes(p))) return pick;
  }
  const dmg = ranked.filter((p) => DAMAGE.includes(p));
  const first = dmg[Math.floor(rng() * Math.min(3, dmg.length))];
  return [first, ...shuffle(pool.filter((p) => p !== first), rng).slice(0, POWERS_PER_PLAYER - 1)];
}

export function botDraft(who: BotLevel | BotProfile, rng: Rng = Math.random): PowerId[] {
  const d = toProfile(who).draft;
  if (Array.isArray(d)) return [...d];
  if (d === 'random') return shuffle(POWER_IDS, rng).slice(0, POWERS_PER_PLAYER);
  if (d === 'strong') return strongDraft(rng);
  return shuffle(GOOD, rng).slice(0, POWERS_PER_PLAYER);
}

// ---------- Dice ----------

type Counts = Record<FaceKind, number> & { gold: number };
const zero = (): Counts => ({ axe: 0, arrow: 0, helm: 0, shield: 0, hand: 0, gold: 0 });

const addFace = (c: Counts, f: Face, w = 1) => {
  c[f.kind] += w;
  if (f.gold) c.gold += w;
};

/** A die that will still be rolled counts as the average of its faces. */
const addUnknown = (c: Counts, dieIndex: number) => {
  for (const f of DICE[dieIndex]) addFace(c, f, 1 / DICE[dieIndex].length);
};

function countSide(s: GameState, seat: Seat, faces?: (number | null)[]): Counts {
  const c = zero();
  s.players[seat].dice.forEach((d, i) => {
    const fi = faces ? faces[i] : d.face;
    if (fi === null || fi === undefined || fi < 0) addUnknown(c, i);
    else addFace(c, DICE[i][fi]);
  });
  return c;
}

/** Rough value of one finished set of dice for `seat`, against what the opponent shows now. */
function diceValue(s: GameState, seat: Seat, mine: Counts, opp: Counts): number {
  const o = other(seat);
  const me = s.players[seat];
  const them = s.players[o];
  const surge = surgeHits(s.round);
  const dealt = Math.max(0, mine.axe + surge - opp.helm) + Math.max(0, mine.arrow + surge - opp.shield);
  const taken = Math.max(0, opp.axe + surge - mine.helm) + Math.max(0, opp.arrow + surge - mine.shield);
  const stolen = Math.min(mine.hand, them.tokens + opp.gold);
  const lost = Math.min(opp.hand, me.tokens + mine.gold);
  // health matters more as it runs out
  const atk = them.hp <= 6 ? 1.4 : 1;
  const def = me.hp <= 6 ? 1.4 : 1;
  let v = dealt * atk - taken * def + (mine.gold + stolen - lost) * 0.45;
  if (dealt >= them.hp) v += 8;
  if (taken >= me.hp) v -= 8;
  return v;
}

/**
 * Which of the bot's free dice to keep after a roll (indexes into its dice).
 * On the last roll everything stays anyway, so it returns all free dice.
 */
export function botKeep(s: GameState, seat: Seat, who: BotLevel | BotProfile, rng: Rng = Math.random): number[] {
  const prof = toProfile(who);
  const me = s.players[seat];
  const free = me.dice.map((d, i) => (d.kept ? -1 : i)).filter((i) => i >= 0);
  if (me.rolls >= ROLLS_PER_ROUND) return free;

  let keep: number[];
  if (prof.keep === 'random') {
    keep = free.filter((i) => {
      const f = face(i, me.dice[i]);
      const like = f && (f.kind === 'axe' || f.gold) ? 0.65 : 0.35;
      return rng() < like;
    });
  } else if (prof.keep === 'greedy') keep = greedyKeep(s, seat, free);
  else keep = searchKeep(s, seat, free, rng);

  if (prof.misjudge > 0) {
    // now and then it misreads a die
    keep = free.filter((i) => keep.includes(i) !== rng() < prof.misjudge);
  }
  return keep;
}

/** Keep a die when its face beats an average reroll of the same die. */
function greedyKeep(s: GameState, seat: Seat, free: number[]): number[] {
  const current = s.players[seat].dice.map((d) => d.face);
  const opp = countSide(s, other(seat));
  const base = diceValue(s, seat, countSide(s, seat, current), opp);
  return free.filter((i) => {
    const without = [...current] as (number | null)[];
    without[i] = null;
    const v = diceValue(s, seat, countSide(s, seat, without), opp);
    return base - v > 0.15;
  });
}

/**
 * Try every subset of the free dice. For each one, sample the rerolls (and the opponent's
 * dice that are still loose) and play the round out with the bot's best rune.
 */
function searchKeep(s: GameState, seat: Seat, free: number[], rng: Rng): number[] {
  const me = s.players[seat];
  const o = other(seat);
  const samples = 12;
  const plans = runePlans(s, seat);
  const current = me.dice.map((d) => d.face);
  const oppLoose = s.players[o].dice.map((d, i) => (d.kept && d.face >= 0 ? -1 : i)).filter((i) => i >= 0);
  const oppFaces = s.players[o].dice.map((d) => d.face);
  // the same random rolls for every subset, so they are compared fairly
  const rolls = Array.from({ length: samples }, () => ({
    mine: DICE.map((d) => Math.floor(rng() * d.length)),
    theirs: DICE.map((d) => Math.floor(rng() * d.length)),
  }));
  let best: number[] = free;
  let bestV = -Infinity;
  for (let mask = 0; mask < 1 << free.length; mask++) {
    const keep = free.filter((_, k) => mask & (1 << k));
    const reroll = free.filter((_, k) => !(mask & (1 << k)));
    let total = 0;
    for (const r of rolls) {
      const mine = [...current];
      for (const i of reroll) mine[i] = r.mine[i];
      const theirs = [...oppFaces];
      for (const i of oppLoose) theirs[i] = r.theirs[i];
      let v = -Infinity;
      for (const plan of plans) v = Math.max(v, playRound(s, seat, mine, theirs, plan));
      total += v;
    }
    // keeping fewer dice leaves room for later rolls: a small bonus for flexibility
    const v = total / samples + reroll.length * 0.1 * (ROLLS_PER_ROUND - me.rolls - 1);
    if (v > bestV) {
      bestV = v;
      best = keep;
    }
  }
  return best;
}

/** A few runes the bot could call this round: its strongest affordable level of each, or none. */
function runePlans(s: GameState, seat: Seat): (Pick | null)[] {
  const p = s.players[seat];
  const out: (Pick | null)[] = [null];
  for (const power of p.powers) {
    const def = POWERS[power];
    // runes are bought with the tokens held at the start of the round
    const budget = p.tokens;
    for (const level of [2, 1, 0] as const) {
      if (def.costs[level] > budget) continue;
      if (def.sacrifice && p.hp - 2 < 9) continue;
      out.push(def.sacrifice ? { power, level, x: 2 } : { power, level });
      break;
    }
  }
  return out;
}

/** A light copy of the state with the given faces locked in and the given picks. */
function lightRound(s: GameState, seat: Seat, mine: number[], theirs: number[], plan: Pick | null, theirPlan: Pick | null): GameState {
  const faces: [number[], number[]] = seat === 0 ? [mine, theirs] : [theirs, mine];
  return {
    ...s,
    shattered: [[], []],
    events: [],
    winner: null,
    players: s.players.map((p, k) => ({
      ...p,
      dice: faces[k].map((f) => ({ face: f, kept: true, selected: false, rollId: 0 })),
      pick: k === seat ? plan : theirPlan,
    })),
  } as unknown as GameState;
}

/** Resolve a round with the given faces, opponent skipping their rune. */
function playRound(s: GameState, seat: Seat, mine: number[], theirs: number[], plan: Pick | null): number {
  const t = lightRound(s, seat, mine, theirs, plan, null);
  resolveRound(t);
  return score(t, seat);
}

// ---------- Runes ----------

const SACRIFICES = [1, 2, 3, 4, 5, 6];
/** Runes whose worth depends on the opponent's call: they cut it, punish it or starve it of tokens. */
const REACTIVE: PowerId[] = ['thief', 'vengeance', 'doom', 'bloodpledge'];

/** Every pick a player could make this round (null = skip), limited to what they could afford. */
function options(s: GameState, seat: Seat): (Pick | null)[] {
  const p = s.players[seat];
  // only the tokens held at the start of the round can buy a rune
  const budget = p.tokens;
  const out: (Pick | null)[] = [null];
  for (const power of p.powers) {
    const def = POWERS[power];
    for (const level of [0, 1, 2] as const) {
      if (def.costs[level] > budget) continue;
      if (def.sacrifice) {
        // never bleed so much that the next blow could finish the bot
        for (const x of SACRIFICES) if (x <= 2 && p.hp - x >= 9) out.push({ power, level, x });
      } else out.push({ power, level });
    }
  }
  return out;
}

function score(r: GameState, seat: Seat): number {
  const o = other(seat);
  if (r.winner === seat) return 1000 + r.players[seat].hp;
  if (r.winner === o) return -1000 - r.players[o].hp;
  // the engine no longer produces draws, kept for safety
  if (r.winner === 'draw') return -300;
  const me = r.players[seat];
  const them = r.players[o];
  const hpW = (hp: number) => (hp <= 5 ? 1.5 : 1);
  return me.hp * hpW(me.hp) - them.hp * hpW(them.hp) + (tokenWorth(me) - tokenWorth(them)) * 0.3;
}

/** Tokens count in full up to the dearest rune level the player could buy, little beyond that. */
function tokenWorth(p: { tokens: number; powers: PowerId[] }): number {
  const cap = Math.max(0, ...p.powers.map((id) => POWERS[id].costs[2]));
  return Math.min(p.tokens, cap) + Math.max(0, p.tokens - cap) * 0.2;
}

interface Sim {
  v: number;
  /** The bot's rune failed for lack of tokens. */
  failed: boolean;
  /** The bot's tokens after the round. */
  tokens: number;
  over: boolean;
}

function simulate(s: GameState, seat: Seat, mine: Pick | null, theirs: Pick | null): Sim {
  const t = lightRound(
    s,
    seat,
    s.players[seat].dice.map((d) => d.face),
    s.players[other(seat)].dice.map((d) => d.face),
    mine,
    theirs,
  );
  resolveRound(t);
  const failed = t.events.some((e) => e.t === 'power' && e.p === seat && !e.ok);
  return { v: score(t, seat), failed, tokens: t.players[seat].tokens, over: t.winner !== null };
}

/** The bot's rune for this round. Call during the 'favor' phase. */
export function botPick(s: GameState, seat: Seat, who: BotLevel | BotProfile, rng: Rng = Math.random): Pick | null {
  const prof = toProfile(who);
  if (prof.skipChance > 0 && rng() < prof.skipChance) return null;
  const mine = options(s, seat);
  // what the opponent might do: only their runes and tokens are known, not their pick
  const theirOptions = options(s, other(seat));
  const theirs = prof.lookOpponent ? theirOptions : [null];
  const powers = s.players[seat].powers;
  let best: Pick | null = null;
  let bestV = -Infinity;
  for (const m of mine) {
    // never call a rune that can't be paid for, even when the opponent skips
    const alone = simulate(s, seat, m, null);
    if (m && alone.failed) continue;
    const sims = theirs.map((t) => (t === null ? alone : simulate(s, seat, m, t)));
    const vals = sims.map((x) => x.v);
    if (!prof.lookOpponent && m && REACTIVE.includes(m.power)) {
      // a rune that answers the opponent's rune is worth what it changes against their likely
      // calls, even for a bot that otherwise ignores the opponent (or it would never be worth a token)
      const gain = theirOptions.reduce((a, t) => a + simulate(s, seat, m, t).v - simulate(s, seat, null, t).v, 0);
      vals[0] = simulate(s, seat, null, null).v + gain / theirOptions.length;
    }
    const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
    const worst = Math.min(...vals);
    let v = prof.lookOpponent ? avg * 0.6 + worst * 0.4 : avg;
    // tokens left over buy a stronger rune next round
    if (prof.saveTokens > 0 && !alone.over) v += prof.saveTokens * futureCast(powers, alone.tokens);
    if (prof.pickNoise > 0) v += (rng() * 2 - 1) * prof.pickNoise;
    // saving tokens has value too: don't spend for nothing
    if (m === null) v += 0.5;
    if (v > bestV) {
      bestV = v;
      best = m;
    }
  }
  return best;
}

// ---------- Profiles in between ----------

/** A profile between the presets: 0 = easy, 1 = normal, 2 = hard, and a bit beyond. */
export function scaledProfile(strength: number, draft: BotProfile['draft'] = 'good'): BotProfile {
  const x = Math.max(0, Math.min(2.5, strength));
  const lerp = (a: number, b: number, t: number) => a + (b - a) * t;
  if (x <= 1) {
    const e = BOT_PROFILES.easy;
    const n = BOT_PROFILES.normal;
    return {
      keep: 'greedy',
      pickNoise: lerp(e.pickNoise, n.pickNoise, x),
      skipChance: lerp(e.skipChance, n.skipChance, x),
      misjudge: lerp(e.misjudge, n.misjudge, x),
      lookOpponent: false,
      saveTokens: 0,
      draft,
    };
  }
  const t = Math.min(1, x - 1);
  return {
    keep: t >= 0.5 ? 'search' : 'greedy',
    pickNoise: lerp(BOT_PROFILES.normal.pickNoise, 0, t),
    skipChance: 0,
    misjudge: Math.max(0, lerp(BOT_PROFILES.normal.misjudge, 0, t) - (x - 2) * 0.02),
    lookOpponent: t >= 0.3,
    saveTokens: lerp(0, BOT_PROFILES.hard.saveTokens, t),
    draft,
  };
}

