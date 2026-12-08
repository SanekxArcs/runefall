// Computer opponent. Pure functions over the game state, so they can be tested without the UI.
// The bot never looks at the other player's secret rune pick.
import { DICE, Face, FaceKind, POWERS, POWERS_PER_PLAYER, POWER_IDS, PowerId, ROLLS_PER_ROUND } from './data';
import { GameState, Pick, Rng, Seat, face, other, resolveRound } from './engine';

export type BotLevel = 'easy' | 'normal' | 'hard';

export const BOT_LEVELS: BotLevel[] = ['easy', 'normal', 'hard'];

const shuffle = <T>(xs: T[], rng: Rng): T[] => {
  const a = [...xs];
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(rng() * (i + 1));
    [a[i], a[j]] = [a[j], a[i]];
  }
  return a;
};

// ---------- Draft ----------

/** Rune sets that work well together, for the stronger bots. */
const STRONG_SETS: PowerId[][] = [
  ['thunder', 'fury', 'thief'],
  ['thunder', 'trick', 'apple'],
  ['hunt', 'aim', 'thunder'],
  ['fury', 'grip', 'thief'],
  ['unbroken', 'watch', 'thunder'],
  ['might', 'fury', 'apple'],
];
const GOOD: PowerId[] = ['thunder', 'fury', 'thief', 'trick', 'apple', 'hunt', 'aim', 'grip', 'might', 'watch', 'unbroken'];

export function botDraft(level: BotLevel, rng: Rng = Math.random): PowerId[] {
  if (level === 'easy') return shuffle(POWER_IDS, rng).slice(0, POWERS_PER_PLAYER);
  if (level === 'hard') return [...STRONG_SETS[Math.floor(rng() * STRONG_SETS.length)]];
  // normal: always some direct damage, the rest from the decent ones
  const rest = shuffle(
    GOOD.filter((p) => p !== 'thunder'),
    rng,
  ).slice(0, POWERS_PER_PLAYER - 1);
  return ['thunder', ...rest];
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
  const dealt = Math.max(0, mine.axe - opp.helm) + Math.max(0, mine.arrow - opp.shield);
  const taken = Math.max(0, opp.axe - mine.helm) + Math.max(0, opp.arrow - mine.shield);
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
export function botKeep(s: GameState, seat: Seat, level: BotLevel, rng: Rng = Math.random): number[] {
  const me = s.players[seat];
  const free = me.dice.map((d, i) => (d.kept ? -1 : i)).filter((i) => i >= 0);
  if (me.rolls >= ROLLS_PER_ROUND) return free;
  const o = other(seat);
  const opp = countSide(s, o);

  if (level === 'easy') {
    return free.filter((i) => {
      const f = face(i, me.dice[i]);
      const like = f && (f.kind === 'axe' || f.gold) ? 0.65 : 0.35;
      return rng() < like;
    });
  }

  const current = me.dice.map((d) => d.face);
  if (level === 'normal') {
    // greedy: keep a die when its face beats an average reroll of the same die
    const base = diceValue(s, seat, countSide(s, seat, current), opp);
    const keep = free.filter((i) => {
      const without = [...current] as (number | null)[];
      without[i] = null;
      const v = diceValue(s, seat, countSide(s, seat, without), opp);
      return base - v > 0.15;
    });
    // now and then it misjudges a die
    if (free.length && rng() < 0.15) {
      const i = free[Math.floor(rng() * free.length)];
      return keep.includes(i) ? keep.filter((x) => x !== i) : [...keep, i];
    }
    return keep;
  }

  // hard: try every subset of the free dice. For each one, sample the rerolls (and the
  // opponent's dice that are still loose) and play the round out with the bot's best rune.
  const samples = 14;
  const plans = runePlans(s, seat);
  const oppLoose = s.players[o].dice.map((d, i) => (d.kept && d.face >= 0 ? -1 : i)).filter((i) => i >= 0);
  const oppFaces = s.players[o].dice.map((d) => d.face);
  let best: number[] = free;
  let bestV = -Infinity;
  for (let mask = 0; mask < 1 << free.length; mask++) {
    const keep = free.filter((_, k) => mask & (1 << k));
    const reroll = free.filter((_, k) => !(mask & (1 << k)));
    let total = 0;
    for (let n = 0; n < samples; n++) {
      const mine = [...current];
      for (const i of reroll) mine[i] = Math.floor(rng() * DICE[i].length);
      const theirs = [...oppFaces];
      for (const i of oppLoose) theirs[i] = Math.floor(rng() * DICE[i].length);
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
    // assume a couple of gold faces will come
    const budget = p.tokens + 2;
    for (const level of [2, 1, 0] as const) {
      if (def.costs[level] > budget) continue;
      out.push(def.sacrifice ? { power, level, x: Math.min(2, p.hp - 1) } : { power, level });
      break;
    }
  }
  return out;
}

/** Resolve a round on a light copy of the state with the given faces, opponent skipping their rune. */
function playRound(s: GameState, seat: Seat, mine: number[], theirs: number[], plan: Pick | null): number {
  const faces: [number[], number[]] = seat === 0 ? [mine, theirs] : [theirs, mine];
  const t = {
    ...s,
    shattered: [[], []],
    events: [],
    players: s.players.map((p, k) => ({
      ...p,
      dice: p.dice.map((_, i) => ({ face: faces[k][i], kept: true, selected: false, rollId: 0 })),
      pick: k === seat ? plan : null,
    })),
  } as unknown as GameState;
  resolveRound(t);
  return score(t, seat);
}

// ---------- Runes ----------

const SACRIFICES = [1, 2, 3, 4, 5, 6];

/** Every pick a player could make this round (null = skip), limited to what they could afford. */
function options(s: GameState, seat: Seat): (Pick | null)[] {
  const p = s.players[seat];
  const gold = p.dice.reduce((n, d, i) => n + (face(i, d)?.gold ? 1 : 0), 0);
  const budget = p.tokens + gold;
  const out: (Pick | null)[] = [null];
  for (const power of p.powers) {
    const def = POWERS[power];
    for (const level of [0, 1, 2] as const) {
      if (def.costs[level] > budget) continue;
      if (def.sacrifice) {
        for (const x of SACRIFICES) if (x <= p.hp - 1) out.push({ power, level, x });
      } else out.push({ power, level });
    }
  }
  return out;
}

function score(r: GameState, seat: Seat): number {
  const o = other(seat);
  if (r.winner === seat) return 1000 + r.players[seat].hp;
  if (r.winner === o) return -1000 - r.players[o].hp;
  if (r.winner === 'draw') return -300;
  const me = r.players[seat];
  const them = r.players[o];
  const hpW = (hp: number) => (hp <= 5 ? 1.5 : 1);
  return me.hp * hpW(me.hp) - them.hp * hpW(them.hp) + (me.tokens - them.tokens) * 0.3;
}

function simulate(s: GameState, seat: Seat, mine: Pick | null, theirs: Pick | null): number {
  const t = structuredClone(s);
  t.players[seat].pick = mine;
  t.players[other(seat)].pick = theirs;
  resolveRound(t);
  return score(t, seat);
}

/** The bot's rune for this round. Call during the 'favor' phase. */
export function botPick(s: GameState, seat: Seat, level: BotLevel, rng: Rng = Math.random): Pick | null {
  const mine = options(s, seat);
  if (level === 'easy') {
    if (rng() < 0.45) return null;
    const cheap = mine.filter((p) => p && p.level === 0 && (!p.x || p.x <= 2));
    return cheap.length ? cheap[Math.floor(rng() * cheap.length)] : null;
  }

  // what the opponent might do: only their runes and tokens are known, not their pick
  const theirs = level === 'hard' ? options(s, other(seat)) : [null];
  let best: Pick | null = null;
  let bestV = -Infinity;
  for (const m of mine) {
    const vals = theirs.map((t) => simulate(s, seat, m, t));
    const avg = vals.reduce((a, b) => a + b, 0) / vals.length;
    const worst = Math.min(...vals);
    let v = level === 'hard' ? avg * 0.6 + worst * 0.4 : avg;
    // normal plays a bit loose
    if (level === 'normal') v += (rng() - 0.5) * 3;
    // saving tokens has value too: don't spend for nothing
    if (m === null) v += 0.5;
    if (v > bestV) {
      bestV = v;
      best = m;
    }
  }
  return best;
}
