import {
  DICE,
  FaceKind,
  MAX_HP,
  POWERS,
  POWERS_PER_PLAYER,
  PowerId,
  ROLLS_PER_ROUND,
  SURGE_EVERY,
  SURGE_FROM_ROUND,
  isPreCombat,
} from './data';

export type Seat = 0 | 1;

export interface Die {
  /** Index into DICE[i] of the face showing up. -1 before the first roll. */
  face: number;
  /** Locked in for this round: cannot be rerolled. */
  kept: boolean;
  /** Chosen this turn, becomes kept when the turn ends. */
  selected: boolean;
  /** Increments on each roll so the UI can replay the tumble. */
  rollId: number;
  /** Resting pose in the bowl (bowl-local x,y,z,qx,qy,qz,qw) from the physics roll. */
  pose?: number[];
}

/** Recorded physics roll, replayed by every client. */
export interface RollAnim {
  id: string;
  seat: 0 | 1;
  dice: number[];
  frames: number[][];
  fps: number;
}

export interface Pick {
  power: PowerId;
  level: 0 | 1 | 2;
  /** Health to sacrifice, for powers that ask for it. */
  x?: number;
}

export interface PlayerState {
  name: string;
  hp: number;
  tokens: number;
  dice: Die[];
  powers: PowerId[];
  draftDone: boolean;
  pick: Pick | null;
  pickDone: boolean;
  rolls: number;
  /** Player has rolled during their current turn and is now choosing dice. */
  hasRolled: boolean;
  continueReady: boolean;
}

interface Snap {
  hp: [number, number];
  tokens: [number, number];
}

export type ResolveEvent = Snap &
  (
    | { t: 'gold'; p: Seat; dice: number[]; amount: number }
    | {
        t: 'power';
        p: Seat;
        power: PowerId;
        level: number;
        ok: boolean;
        cost: number;
        text: string;
        /** Dice banned on the opponent's side. */
        targets?: number[];
        /** Thief: how many levels the opponent's rune will lose (0 = they called nothing). */
        amount?: number;
        sacrificed?: number;
        face?: FaceKind;
        /** The level the player picked, when a thief lowered it (`level` is what actually fired). */
        from?: number;
        /** A thief cut the rune below level 1: it did not fire and cost nothing (`ok` is false). */
        cancelled?: boolean;
      }
    | {
        t: 'clash';
        kind: 'melee' | 'ranged';
        p: Seat;
        hitDice: number[];
        extraHits: number;
        blockDice: number[];
        extraBlocks: number;
        pierced: number;
        blocked: number;
        dmg: number;
        absorbed: number;
      }
    | { t: 'steal'; p: Seat; dice: number[]; amount: number }
    | { t: 'effect'; p: Seat; power: PowerId; kind: 'heal' | 'tokens'; amount: number }
  );

export type Phase = 'lobby' | 'draft' | 'coin' | 'roll' | 'favor' | 'resolve' | 'over';

export interface GameState {
  opts?: GameOptions;
  phase: Phase;
  round: number;
  first: Seat;
  turn: Seat;
  players: [PlayerState, PlayerState];
  events: ResolveEvent[];
  /** Snapshot of hp/tokens before the current resolution, for playback. */
  before: Snap | null;
  shattered: [number[], number[]];
  winner: Seat | 'draw' | null;
  coinResult: Seat | null;
  rollAnim: RollAnim | null;
  seq: number;
}

/**
 * Where a game stands for leaving it: 'setup' before the first roll (draft, coin: nothing is at
 * stake yet), 'play' while undecided, 'decided' once someone has won (also while the KO round
 * still plays back, before 'over'). Leaving costs a forfeit only in 'play'.
 *
 * `tossed`: the coin has already been tossed in this game (modes where the player picks a side
 * first, see App). Once the toss is under way the first move is drawn, so leaving then counts
 * like 'play': otherwise a player could walk out of every unlucky toss for free.
 */
export type GameStage = 'setup' | 'play' | 'decided';
export function gameStage(g: GameState, opts?: { tossed?: boolean }): GameStage {
  if (g.winner !== null || g.phase === 'over') return 'decided';
  if (g.phase === 'coin' && opts?.tossed) return 'play';
  if (g.phase === 'lobby' || g.phase === 'draft' || g.phase === 'coin') return 'setup';
  return 'play';
}

export type Action =
  | { type: 'draft'; by: Seat; powers: PowerId[] }
  | { type: 'coinDone'; by: Seat }
  | { type: 'roll'; by: Seat; result?: { faces: number[]; poses: number[][] }; anim?: RollAnim }
  /** `on` sets the die's selection explicitly (idempotent); without it the selection flips. */
  | { type: 'toggle'; by: Seat; die: number; on?: boolean }
  | { type: 'endTurn'; by: Seat }
  | { type: 'pick'; by: Seat; pick: Pick | null }
  | { type: 'continue'; by: Seat }
  | { type: 'rematch'; by: Seat }
  | { type: 'rename'; by: Seat; name: string };

const newDice = (): Die[] => DICE.map(() => ({ face: -1, kept: false, selected: false, rollId: 0 }));

const newPlayer = (name: string): PlayerState => ({
  name,
  hp: MAX_HP,
  tokens: 0,
  dice: newDice(),
  powers: [],
  draftDone: false,
  pick: null,
  pickDone: false,
  rolls: 0,
  hasRolled: false,
  continueReady: false,
});

/** Per-game setup, kept in the state so a rematch repeats it. */
export interface GameOptions {
  /** Full health for this game (1..HP_LIMIT, default MAX_HP): both start with it, healing caps at it. */
  maxHp?: number;
  /** Starting health per seat (1..maxHp); healing still caps at maxHp. */
  hp?: [number, number];
  /** Starting tokens per seat (0..20). */
  tokens?: [number, number];
}

/** The most health a game can be set up with (the long variant). */
export const HP_LIMIT = 20;

/** Full health of a game: its `opts.maxHp` when valid, MAX_HP otherwise. */
export function maxHpOf(s: { opts?: GameOptions } | null | undefined): number {
  const m = s?.opts?.maxHp;
  return typeof m === 'number' && Number.isInteger(m) && m >= 1 && m <= HP_LIMIT ? m : MAX_HP;
}

/** Match lengths for quick games (local, vs the computer, online host). */
export type Variant = 'normal' | 'short' | 'long';
export const VARIANTS: Variant[] = ['normal', 'short', 'long'];
export const VARIANT_HP: Record<Variant, number> = { normal: MAX_HP, short: 10, long: HP_LIMIT };
export const isVariant = (x: unknown): x is Variant => typeof x === 'string' && (VARIANTS as string[]).includes(x);
/** Game options of a variant; the normal one adds nothing, so its games look exactly as before. */
export const variantOptions = (v: Variant): GameOptions => (v === 'normal' ? {} : { maxHp: VARIANT_HP[v] });
/** Which variant a game was set up as (games with other setups, e.g. campaign foes, read as 'normal'). */
export function variantOf(s: { opts?: GameOptions } | null | undefined): Variant {
  const m = maxHpOf(s);
  return VARIANTS.find((v) => VARIANT_HP[v] === m) ?? 'normal';
}

export function newGame(names: [string, string], opts: GameOptions = {}): GameState {
  const players: [PlayerState, PlayerState] = [newPlayer(names[0]), newPlayer(names[1])];
  const max = maxHpOf({ opts });
  players.forEach((p) => (p.hp = max));
  opts.hp?.forEach((h, i) => {
    if (i < 2 && Number.isInteger(h) && h >= 1 && h <= max) players[i].hp = h;
  });
  opts.tokens?.forEach((t, i) => {
    if (i < 2 && Number.isInteger(t) && t >= 0 && t <= 20) players[i].tokens = t;
  });
  return {
    opts,
    phase: 'draft',
    round: 1,
    first: 0,
    turn: 0,
    players,
    events: [],
    before: null,
    shattered: [[], []],
    winner: null,
    coinResult: null,
    rollAnim: null,
    seq: 0,
  };
}

export const other = (s: Seat): Seat => (s === 0 ? 1 : 0);

/** The face showing on a given die (dice are identical between players). */
export function face(dieIndex: number, d: Die) {
  return d.face < 0 ? null : DICE[dieIndex][d.face];
}

/** Indexes of the dice still free to roll. */
export const freeDice = (dice: Die[]): number[] => dice.map((d, i) => (d.kept ? -1 : i)).filter((i) => i >= 0);

/** Tokens missing to buy this rune level (0 = affordable). Only the tokens held count, not this round's gold. */
export const tokensShort = (tokens: number, power: PowerId, level: Pick['level']): number => Math.max(0, POWERS[power].costs[level] - tokens);

/** The most health a sacrifice rune may take: at least 1 has to stay. */
export const maxSacrifice = (hp: number): number => Math.max(0, hp - 1);

const clone = (s: GameState): GameState => structuredClone(s);

export type Rng = () => number;

/** Apply an action. Returns the same object when the action is not allowed or malformed. */
export function apply(prev: GameState, action: Action, rng: Rng = Math.random): GameState {
  try {
    return applyUnsafe(prev, action, rng);
  } catch {
    return prev;
  }
}

/** Same as Object.hasOwn(POWERS, x): rejects inherited keys like 'constructor' or '__proto__'. */
const isPowerId = (x: unknown): x is PowerId =>
  typeof x === 'string' && Object.prototype.hasOwnProperty.call(POWERS, x);
const isSeat = (x: unknown): x is Seat => x === 0 || x === 1;
const isFiniteNum = (x: unknown): x is number => typeof x === 'number' && Number.isFinite(x);

/** A recorded roll animation from the network, checked against the dice actually rolled. */
function validAnim(anim: unknown, free: number[]): anim is RollAnim {
  if (!anim || typeof anim !== 'object') return false;
  const x = anim as Partial<RollAnim>;
  if (typeof x.id !== 'string') return false;
  if (!Array.isArray(x.dice) || x.dice.length !== free.length) return false;
  if (new Set(x.dice).size !== x.dice.length) return false;
  if (!x.dice.every((d) => Number.isInteger(d) && free.includes(d))) return false;
  if (!isFiniteNum(x.fps) || x.fps < 10 || x.fps > 240) return false;
  if (!Array.isArray(x.frames) || x.frames.length > 900) return false;
  const width = x.dice.length * 7;
  return x.frames.every((f) => Array.isArray(f) && f.length === width && f.every(isFiniteNum));
}

function applyUnsafe(prev: GameState, action: Action, rng: Rng): GameState {
  if (!action || typeof action !== 'object' || !isSeat(action.by)) return prev;
  let a = action;
  const s = clone(prev);
  if (a.type !== 'roll') s.rollAnim = null;
  const me = s.players[a.by];
  switch (a.type) {
    case 'rename': {
      if (typeof a.name !== 'string') return prev;
      const name = a.name.trim().slice(0, 18) || me.name;
      if (name === me.name) return prev;
      me.name = name;
      break;
    }
    case 'draft': {
      if (s.phase !== 'draft' || me.draftDone) return prev;
      if (!Array.isArray(a.powers)) return prev;
      if (!a.powers.every((p) => typeof p === 'string' && isPowerId(p))) return prev;
      const uniq = Array.from(new Set(a.powers));
      if (uniq.length !== POWERS_PER_PLAYER) return prev;
      me.powers = uniq;
      me.draftDone = true;
      if (s.players.every((p) => p.draftDone)) {
        s.phase = 'coin';
        s.coinResult = rng() < 0.5 ? 0 : 1;
        s.first = s.coinResult;
        s.turn = s.first;
      }
      break;
    }
    case 'coinDone': {
      // the host (seat 0) drives the coin animation
      if (s.phase !== 'coin' || a.by !== 0) return prev;
      startRound(s);
      break;
    }
    case 'roll': {
      if (s.phase !== 'roll' || s.turn !== a.by || me.hasRolled) return prev;
      const free = freeDice(me.dice);
      const r = a.result;
      const valid =
        !!r &&
        typeof r === 'object' &&
        Array.isArray(r.faces) &&
        Array.isArray(r.poses) &&
        r.faces.length === free.length &&
        r.poses.length === free.length &&
        r.faces.every((f, k) => Number.isInteger(f) && f >= 0 && f < DICE[free[k]].length) &&
        r.poses.every((p) => Array.isArray(p) && p.length === 7 && p.every(isFiniteNum));
      me.rolls += 1;
      me.hasRolled = true;
      free.forEach((i, k) => {
        const d = me.dice[i];
        d.face = valid ? r!.faces[k] : Math.floor(rng() * DICE[i].length);
        d.pose = valid ? r!.poses[k] : undefined;
        d.selected = false;
        d.rollId += 1;
      });
      s.rollAnim =
        valid && validAnim(a.anim, free)
          ? { id: a.anim.id, seat: a.by, dice: a.anim.dice, frames: a.anim.frames, fps: a.anim.fps }
          : null;
      if (me.rolls >= ROLLS_PER_ROUND) {
        me.dice.forEach((d) => {
          d.selected = !d.kept;
        });
      }
      break;
    }
    case 'toggle': {
      if (s.phase !== 'roll' || s.turn !== a.by || !me.hasRolled) return prev;
      if (me.rolls >= ROLLS_PER_ROUND) return prev;
      if (!Number.isInteger(a.die) || a.die < 0 || a.die >= me.dice.length) return prev;
      if (a.on !== undefined && typeof a.on !== 'boolean') return prev;
      const d = me.dice[a.die];
      if (!d || d.kept) return prev;
      const next = a.on === undefined ? !d.selected : a.on;
      if (next === d.selected) return prev;
      d.selected = next;
      break;
    }
    case 'endTurn': {
      if (s.phase !== 'roll' || s.turn !== a.by || !me.hasRolled) return prev;
      me.dice.forEach((d) => {
        if (d.selected) {
          d.kept = true;
          d.selected = false;
        }
      });
      me.hasRolled = false;
      if (me.rolls >= ROLLS_PER_ROUND) me.dice.forEach((d) => (d.kept = true));
      advanceTurn(s);
      break;
    }
    case 'pick': {
      if (s.phase !== 'favor' || me.pickDone) return prev;
      if (a.pick !== null) {
        const pk = a.pick;
        if (!pk || typeof pk !== 'object') return prev;
        if (typeof pk.power !== 'string' || !isPowerId(pk.power)) return prev;
        if (!me.powers.includes(pk.power)) return prev;
        if (!Number.isInteger(pk.level) || ![0, 1, 2].includes(pk.level)) return prev;
        // a rune is bought with the tokens held when the round started; gold faces rolled this
        // round only count when the rune is paid in battle (and steals can still make it fail)
        if (tokensShort(me.tokens, pk.power, pk.level) > 0) return prev;
        if (pk.x !== undefined && !isFiniteNum(pk.x)) return prev;
        if (POWERS[pk.power].sacrifice) {
          const x = Math.floor(pk.x ?? 0);
          if (x < 0 || x > maxSacrifice(me.hp)) return prev;
          a = { ...a, pick: { power: pk.power, level: pk.level, x } };
        } else a = { ...a, pick: { power: pk.power, level: pk.level } };
      }
      me.pick = a.pick;
      me.pickDone = true;
      if (s.players.every((p) => p.pickDone)) resolveRound(s);
      break;
    }
    case 'continue': {
      if (s.phase !== 'resolve') return prev;
      me.continueReady = true;
      if (s.players.every((p) => p.continueReady)) {
        if (s.winner !== null) {
          s.phase = 'over';
        } else {
          s.round += 1;
          s.first = other(s.first);
          startRound(s);
        }
      }
      break;
    }
    case 'rematch': {
      if (s.phase !== 'over') return prev;
      const g = newGame([s.players[0].name, s.players[1].name], s.opts ?? {});
      g.seq = s.seq;
      return { ...g, seq: s.seq + 1 };
    }
  }
  s.seq += 1;
  return s;
}

function startRound(s: GameState) {
  s.phase = 'roll';
  s.turn = s.first;
  s.events = [];
  s.before = null;
  s.shattered = [[], []];
  for (const p of s.players) {
    p.dice = newDice().map((d, i) => ({ ...d, rollId: p.dice[i]?.rollId ?? 0 }));
    p.rolls = 0;
    p.hasRolled = false;
    p.pick = null;
    p.pickDone = false;
    p.continueReady = false;
  }
}

function playerFinished(p: PlayerState) {
  return p.rolls >= ROLLS_PER_ROUND || p.dice.every((d) => d.kept);
}

function advanceTurn(s: GameState) {
  const next = other(s.turn);
  if (!playerFinished(s.players[next])) {
    s.turn = next;
    return;
  }
  if (!playerFinished(s.players[s.turn])) return; // same player rolls again
  // Both done: lock everything and move to the rune phase.
  for (const p of s.players) p.dice.forEach((d) => (d.kept = true));
  s.phase = 'favor';
}

// ---------- Resolution ----------

/** Extra hits every melee and ranged attack gets in a long game: +1 from round 10, +2 from 15, ... */
export const surgeHits = (round: number) =>
  round < SURGE_FROM_ROUND ? 0 : 1 + Math.floor((round - SURGE_FROM_ROUND) / SURGE_EVERY);

function snap(s: GameState): Snap {
  return {
    hp: [s.players[0].hp, s.players[1].hp],
    tokens: [s.players[0].tokens, s.players[1].tokens],
  };
}

function diceOfKind(s: GameState, seat: Seat, kind: FaceKind): number[] {
  const out: number[] = [];
  s.players[seat].dice.forEach((d, i) => {
    if (s.shattered[seat].includes(i)) return;
    if (face(i, d)?.kind === kind) out.push(i);
  });
  return out;
}

const KINDS: FaceKind[] = ['axe', 'arrow', 'hand', 'helm', 'shield'];

interface Mods {
  extra: Record<FaceKind, number>;
  axeMult: number;
  arrowPerDie: number;
  blockPerDie: number;
  helmRemoved: number;
  pierce: number;
  watch: number;
  wisdom: number;
  grip: number;
  vengeance: number;
  taken: number;
  meleeDealt: number;
  blocks: number;
}

export function resolveRound(s: GameState) {
  s.before = snap(s);
  s.phase = 'resolve';
  const ev: ResolveEvent[] = [];
  type DistOmit<T> = T extends unknown ? Omit<T, 'hp' | 'tokens'> : never;
  const push = (e: DistOmit<ResolveEvent>) => ev.push({ ...e, ...snap(s) } as ResolveEvent);
  const order: Seat[] = [s.first, other(s.first)];
  const mods = [0, 1].map(() => ({
    extra: { axe: 0, arrow: 0, helm: 0, shield: 0, hand: 0 },
    axeMult: 1,
    arrowPerDie: 0,
    blockPerDie: 0,
    helmRemoved: 0,
    pierce: 0,
    watch: 0,
    wisdom: 0,
    grip: 0,
    vengeance: 0,
    taken: 0,
    meleeDealt: 0,
    blocks: 0,
  })) as [Mods, Mods];
  const picks: [Pick | null, Pick | null] = [s.players[0].pick, s.players[1].pick];

  const heal = (p: Seat, n: number) => {
    const pl = s.players[p];
    const h = Math.max(0, Math.min(n, maxHpOf(s) - pl.hp));
    pl.hp += h;
    return h;
  };
  /** Deals damage and returns how much actually landed (no overkill). */
  const damage = (target: Seat, amount: number) => {
    const pl = s.players[target];
    const real = Math.max(0, Math.min(pl.hp, amount));
    pl.hp -= real;
    mods[target].taken += real;
    if (pl.hp <= 0 && s.winner === null) s.winner = other(target);
    return real;
  };
  /** The first player to fall loses on the spot: the rest of the round never happens. */
  const KO = Symbol('ko');
  const stopIfOver = () => {
    if (s.winner !== null) throw KO;
  };
  const burn = (target: Seat, n: number) => {
    const real = Math.min(n, s.players[target].tokens);
    s.players[target].tokens -= real;
    return real;
  };

  // 1. Gilded faces grant tokens.
  for (const p of order) {
    const gold: number[] = [];
    s.players[p].dice.forEach((d, i) => {
      if (face(i, d)?.gold) gold.push(i);
    });
    if (gold.length) {
      s.players[p].tokens += gold.length;
      push({ t: 'gold', p, dice: gold, amount: gold.length });
    }
  }

  const entries = (pre: boolean) =>
    order
      .filter((p) => picks[p] && isPreCombat(picks[p]!.power) === pre)
      .sort((a, b) => {
        const pa = picks[a]!.power;
        const pb = picks[b]!.power;
        const d = POWERS[pa].priority - POWERS[pb].priority;
        if (d) return d;
        // thief goes before any other rune of the same priority, whoever plays first
        return (pa === 'thief' ? 0 : 1) - (pb === 'thief' ? 0 : 1);
      });

  /** Levels a thief takes off each seat's rune, applied when that rune is paid. */
  const cuts: [number, number] = [0, 0];

  const pay = (p: Seat): { v: number; cost: number; pick: Pick; from?: number } | null => {
    const pick = picks[p];
    if (!pick) return null;
    const def = POWERS[pick.power];
    // affordability is judged on the original pick, at the moment it is paid:
    // a thief never turns a pick the player couldn't pay for into one they can
    const full = def.costs[pick.level];
    if (s.players[p].tokens < full) {
      push({ t: 'power', p, power: pick.power, level: pick.level, ok: false, cost: full, text: `${pick.power}: not enough tokens` });
      return null;
    }
    const level = pick.level - cuts[p];
    if (level < 0) {
      push({ t: 'power', p, power: pick.power, level: pick.level, ok: false, cost: 0, cancelled: true, text: `${pick.power}: cancelled by thief` });
      return null;
    }
    const cost = def.costs[level];
    s.players[p].tokens -= cost;
    const o = other(p);
    // the opponent's vengeance heals v per full pair of tokens spent. Its event goes out here, before
    // the rune acts: its snapshot shows the heal alone, and the rune's own never shows a fake 0 HP
    const healed = mods[o].vengeance ? heal(o, Math.floor(cost / 2) * mods[o].vengeance) : 0;
    if (healed) push({ t: 'effect', p: o, power: 'vengeance', kind: 'heal', amount: healed });
    const paid: Pick = { ...pick, level: level as Pick['level'] };
    return { v: def.values[level], cost, pick: paid, ...(cuts[p] ? { from: pick.level } : {}) };
  };

  const applyPower = (p: Seat) => {
    const paid = pay(p);
    if (!paid) return;
    const { v, cost, pick, from } = paid;
    const o = other(p);
    const m = mods[p];
    const base = { t: 'power' as const, p, power: pick.power, level: pick.level, ok: true, cost, ...(from !== undefined ? { from } : {}) };
    switch (pick.power) {
      case 'thief': {
        // the cut lands when the opponent pays for their rune (now, or after combat)
        if (!picks[o]) {
          push({ ...base, amount: 0, text: 'nothing to steal' });
          break;
        }
        cuts[o] += v;
        push({ ...base, amount: v, text: `cut ${v}` });
        break;
      }
      case 'vengeance':
        m.vengeance = v;
        push({ ...base, text: 'vengeance' });
        break;
      case 'trick': {
        const pool = KINDS.flatMap((k) => diceOfKind(s, o, k));
        const targets = pool.slice(0, v);
        s.shattered[o].push(...targets);
        push({ ...base, targets, amount: targets.length, text: 'ban' });
        break;
      }
      case 'doom': {
        const n = burn(o, v * diceOfKind(s, p, 'arrow').length);
        push({ ...base, amount: n, text: 'burn' });
        break;
      }
      case 'bloodpledge': {
        const x = Math.min(pick.x ?? 0, s.players[p].hp - 1);
        s.players[p].hp -= Math.max(0, x);
        const n = burn(o, v * Math.max(0, x));
        push({ ...base, amount: n, sacrificed: x, text: 'pledge' });
        break;
      }
      case 'plenty': {
        let best: FaceKind = 'axe';
        let bestN = -1;
        for (const k of KINDS) {
          const n = diceOfKind(s, p, k).length;
          if (n > bestN) {
            best = k;
            bestN = n;
          }
        }
        m.extra[best] += v;
        push({ ...base, amount: v, face: best, text: 'plenty' });
        break;
      }
      case 'skald': {
        const n = v * diceOfKind(s, p, 'hand').length;
        s.players[p].tokens += n;
        push({ ...base, amount: n, text: 'skald' });
        break;
      }
      case 'watch':
        m.watch = v;
        push({ ...base, text: 'watch' });
        break;
      case 'wisdom':
        m.wisdom = v;
        push({ ...base, text: 'wisdom' });
        break;
      case 'might':
        mods[o].helmRemoved += v;
        push({ ...base, amount: v, text: 'might' });
        break;
      case 'fury':
        m.axeMult = v;
        push({ ...base, text: 'fury' });
        break;
      case 'grip':
        m.grip = v;
        push({ ...base, text: 'grip' });
        break;
      case 'hunt':
        m.arrowPerDie = v;
        push({ ...base, text: 'hunt' });
        break;
      case 'unbroken':
        m.blockPerDie = v;
        push({ ...base, text: 'unbroken' });
        break;
      case 'aim':
        m.pierce = v;
        push({ ...base, amount: v, text: 'aim' });
        break;
      case 'thunder': {
        const d = damage(o, v);
        push({ ...base, amount: d, text: 'thunder' });
        stopIfOver();
        break;
      }
      case 'apple': {
        const h = heal(p, v);
        push({ ...base, amount: h, text: 'apple' });
        break;
      }
      case 'offering': {
        const x = Math.min(pick.x ?? 0, s.players[p].hp - 1);
        s.players[p].hp -= Math.max(0, x);
        const n = v * Math.max(0, x);
        s.players[p].tokens += n;
        push({ ...base, amount: n, sacrificed: x, text: 'offering' });
        break;
      }
    }
  };

  try {
    resolveFights();
  } catch (e) {
    if (e !== KO) throw e;
  }
  s.events = ev;

  function resolveFights() {
    // 2. Pre-combat powers by priority.
    for (const p of entries(true)) applyPower(p);

    // 3. Combat: axes against helms, then arrows against shields.
    for (const kind of ['melee', 'ranged'] as const) {
      for (const p of order) {
        const o = other(p);
        const hitDice = diceOfKind(s, p, kind === 'melee' ? 'axe' : 'arrow');
        const blockDice = diceOfKind(s, o, kind === 'melee' ? 'helm' : 'shield');
        let hits: number;
        if (kind === 'melee') hits = Math.ceil((hitDice.length + mods[p].extra.axe) * mods[p].axeMult);
        else hits = hitDice.length * (1 + mods[p].arrowPerDie) + mods[p].extra.arrow;
        hits += surgeHits(s.round);
        if (hits === 0) continue;
        const extraHits = hits - hitDice.length;
        let blocks =
          blockDice.length * (1 + mods[o].blockPerDie) + mods[o].extra[kind === 'melee' ? 'helm' : 'shield'];
        if (kind === 'melee') blocks = Math.max(0, blocks - mods[o].helmRemoved);
        const pierced = kind === 'ranged' ? Math.min(mods[p].pierce, hits) : 0;
        const blocked = Math.min(hits - pierced, blocks);
        const dmg = damage(o, hits - blocked);
        mods[o].blocks += blocked;
        if (kind === 'melee') mods[p].meleeDealt += dmg;
        const shownBlockDice = kind === 'melee' && mods[o].helmRemoved ? blockDice.slice(0, Math.max(0, blockDice.length - mods[o].helmRemoved)) : blockDice;
        push({
          t: 'clash', kind, p, hitDice, extraHits, blockDice: shownBlockDice,
          extraBlocks: Math.max(0, blocks - shownBlockDice.length), pierced, blocked, dmg, absorbed: 0,
        });
        stopIfOver();
      }
    }

    // 4. Hands steal tokens, both at once: amounts come from the purses before either steal.
    const steals = order.map((p) => {
      const hands = diceOfKind(s, p, 'hand');
      const n = hands.length + mods[p].extra.hand;
      return { p, hands, n, amount: Math.min(n, s.players[other(p)].tokens) };
    });
    for (const { p, hands, n, amount } of steals) {
      if (!n) continue;
      const o = other(p);
      s.players[o].tokens -= amount;
      s.players[p].tokens += amount;
      push({ t: 'steal', p, dice: hands, amount });
    }

    // 5. Effects that depend on combat results.
    for (const p of order) {
      const m = mods[p];
      if (m.watch && m.blocks) {
        const h = heal(p, m.watch * m.blocks);
        push({ t: 'effect', p, power: 'watch', kind: 'heal', amount: h });
      }
      if (m.grip && m.meleeDealt) {
        const h = heal(p, m.grip * m.meleeDealt);
        push({ t: 'effect', p, power: 'grip', kind: 'heal', amount: h });
      }
      if (m.wisdom && m.taken) {
        const n = m.wisdom * m.taken;
        s.players[p].tokens += n;
        push({ t: 'effect', p, power: 'wisdom', kind: 'tokens', amount: n });
      }
    }

    // 6. Post-combat powers by priority.
    for (const p of entries(false)) applyPower(p);
  }
}

/**
 * Hide the other player's secrets before sending state to `viewer`: their drafted runes until
 * the viewer has drafted too, and their rune pick (a placeholder once they've chosen, so a skip
 * looks the same as a pick).
 */
export function redactFor(s: GameState, viewer: Seat): GameState {
  const o = other(viewer);
  if (s.phase === 'draft') {
    if (s.players[viewer].draftDone || !s.players[o].powers.length) return s;
    const c = clone(s);
    c.players[o].powers = [];
    return c;
  }
  if (s.phase === 'favor') {
    const c = clone(s);
    const op = c.players[o];
    op.pick = op.pickDone ? { power: op.powers[0], level: 0 } : null;
    return c;
  }
  return s;
}

export { POWERS };
