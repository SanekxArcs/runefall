import {
  DICE,
  FaceKind,
  MAX_HP,
  POWERS,
  POWERS_PER_PLAYER,
  PowerId,
  ROLLS_PER_ROUND,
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
}

export interface Pick {
  power: PowerId;
  level: 0 | 1 | 2;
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
        /** Dice affected on the opponent's side (shatter). */
        targets?: number[];
        amount?: number;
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
  );

export type Phase = 'lobby' | 'draft' | 'coin' | 'roll' | 'favor' | 'resolve' | 'over';

export interface GameState {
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
  seq: number;
}

export type Action =
  | { type: 'draft'; by: Seat; powers: PowerId[] }
  | { type: 'coinDone'; by: Seat }
  | { type: 'roll'; by: Seat }
  | { type: 'toggle'; by: Seat; die: number }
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

export function newGame(names: [string, string]): GameState {
  return {
    phase: 'draft',
    round: 1,
    first: 0,
    turn: 0,
    players: [newPlayer(names[0]), newPlayer(names[1])],
    events: [],
    before: null,
    shattered: [[], []],
    winner: null,
    coinResult: null,
    seq: 0,
  };
}

export const other = (s: Seat): Seat => (s === 0 ? 1 : 0);

/** The face showing on a given die (dice are identical between players). */
export function face(dieIndex: number, d: Die) {
  return d.face < 0 ? null : DICE[dieIndex][d.face];
}

const clone = (s: GameState): GameState => structuredClone(s);

export type Rng = () => number;

/** Apply an action. Returns the same object when the action is not allowed. */
export function apply(prev: GameState, a: Action, rng: Rng = Math.random): GameState {
  const s = clone(prev);
  const me = s.players[a.by];
  switch (a.type) {
    case 'rename': {
      me.name = a.name.slice(0, 18) || me.name;
      break;
    }
    case 'draft': {
      if (s.phase !== 'draft' || me.draftDone) return prev;
      const uniq = Array.from(new Set(a.powers)).filter((p) => p in POWERS);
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
      if (s.phase !== 'coin') return prev;
      startRound(s);
      break;
    }
    case 'roll': {
      if (s.phase !== 'roll' || s.turn !== a.by || me.hasRolled) return prev;
      me.rolls += 1;
      me.hasRolled = true;
      me.dice.forEach((d, i) => {
        if (d.kept) return;
        d.face = Math.floor(rng() * DICE[i].length);
        d.selected = false;
        d.rollId += 1;
      });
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
      const d = me.dice[a.die];
      if (!d || d.kept) return prev;
      d.selected = !d.selected;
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
      if (a.pick) {
        if (!me.powers.includes(a.pick.power)) return prev;
        if (![0, 1, 2].includes(a.pick.level)) return prev;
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
      const g = newGame([s.players[0].name, s.players[1].name]);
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

interface Mods {
  extraAxe: number;
  extraHelm: number;
  extraShield: number;
  pierce: number;
  ward: number;
  dealt: number;
  taken: number;
}

export function resolveRound(s: GameState) {
  s.before = snap(s);
  s.phase = 'resolve';
  const ev: ResolveEvent[] = [];
  type DistOmit<T> = T extends unknown ? Omit<T, 'hp' | 'tokens'> : never;
  const push = (e: DistOmit<ResolveEvent>) => ev.push({ ...e, ...snap(s) } as ResolveEvent);
  const order: Seat[] = [s.first, other(s.first)];
  const mods: [Mods, Mods] = [0, 1].map(() => ({
    extraAxe: 0,
    extraHelm: 0,
    extraShield: 0,
    pierce: 0,
    ward: 0,
    dealt: 0,
    taken: 0,
  })) as [Mods, Mods];

  const damage = (target: Seat, amount: number) => {
    const m = mods[target];
    const absorbed = Math.min(m.ward, amount);
    m.ward -= absorbed;
    const real = amount - absorbed;
    const pl = s.players[target];
    const applied = Math.min(pl.hp, real);
    pl.hp -= applied;
    m.taken += real;
    mods[other(target)].dealt += real;
    return { real, absorbed };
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

  const powerEntries = (timing: 'pre' | 'post') =>
    order
      .map((p) => ({ p, pick: s.players[p].pick }))
      .filter((x): x is { p: Seat; pick: Pick } => !!x.pick && POWERS[x.pick.power].timing === timing)
      .sort((a, b) => POWERS[a.pick.power].priority - POWERS[b.pick.power].priority);

  const tryPay = (p: Seat, pick: Pick) => {
    const def = POWERS[pick.power];
    const cost = def.costs[pick.level];
    if (s.players[p].tokens < cost) {
      push({
        t: 'power',
        p,
        power: pick.power,
        level: pick.level,
        ok: false,
        cost,
        text: `${def.name} fails: not enough tokens (${cost} needed)`,
      });
      return null;
    }
    s.players[p].tokens -= cost;
    return { def, cost, v: def.values[pick.level] };
  };

  // 2. Pre-combat powers.
  for (const { p, pick } of powerEntries('pre')) {
    const paid = tryPay(p, pick);
    if (!paid) continue;
    const { def, cost, v } = paid;
    const o = other(p);
    const base = { t: 'power' as const, p, power: pick.power, level: pick.level, ok: true, cost };
    switch (pick.power) {
      case 'shatter': {
        const targets = [...diceOfKind(s, o, 'axe'), ...diceOfKind(s, o, 'arrow')].slice(0, v);
        s.shattered[o].push(...targets);
        push({
          ...base,
          targets,
          text: targets.length ? `${def.name} shatters ${targets.length} enemy ${targets.length > 1 ? 'dice' : 'die'}` : `${def.name} finds nothing to shatter`,
        });
        break;
      }
      case 'serpent': {
        const amount = Math.min(v, s.players[o].tokens);
        s.players[o].tokens -= amount;
        s.players[p].tokens += amount;
        push({ ...base, amount, text: `${def.name} steals ${amount} token${amount === 1 ? '' : 's'}` });
        break;
      }
      case 'ironoath':
        mods[p].extraHelm += v;
        mods[p].extraShield += v;
        push({ ...base, amount: v, text: `${def.name}: +${v} helm, +${v} shield` });
        break;
      case 'berserk':
        mods[p].extraAxe += v;
        push({ ...base, amount: v, text: `${def.name}: +${v} axes` });
        break;
      case 'volley':
        mods[p].pierce += v;
        push({ ...base, amount: v, text: `${def.name}: ${v} arrows pierce shields` });
        break;
      case 'frostward':
        mods[p].ward += v;
        push({ ...base, amount: v, text: `${def.name}: absorbs up to ${v} damage` });
        break;
    }
  }

  // 3. Combat: melee then ranged, first player strikes first.
  for (const kind of ['melee', 'ranged'] as const) {
    for (const p of order) {
      const o = other(p);
      const hitDice = diceOfKind(s, p, kind === 'melee' ? 'axe' : 'arrow');
      const blockDice = diceOfKind(s, o, kind === 'melee' ? 'helm' : 'shield');
      const extraHits = kind === 'melee' ? mods[p].extraAxe : 0;
      const extraBlocks = kind === 'melee' ? mods[o].extraHelm : mods[o].extraShield;
      const hits = hitDice.length + extraHits;
      if (hits === 0) continue;
      const pierced = kind === 'ranged' ? Math.min(mods[p].pierce, hits) : 0;
      const blockable = hits - pierced;
      const blocked = Math.min(blockable, blockDice.length + extraBlocks);
      const raw = hits - blocked;
      const { real, absorbed } = damage(o, raw);
      push({ t: 'clash', kind, p, hitDice, extraHits, blockDice, extraBlocks, pierced, blocked, dmg: real, absorbed });
    }
  }

  // 4. Hands steal tokens.
  for (const p of order) {
    const hands = diceOfKind(s, p, 'hand');
    if (!hands.length) continue;
    const o = other(p);
    const amount = Math.min(hands.length, s.players[o].tokens);
    s.players[o].tokens -= amount;
    s.players[p].tokens += amount;
    push({ t: 'steal', p, dice: hands, amount });
  }

  // 5. Post-combat powers.
  for (const { p, pick } of powerEntries('post')) {
    const paid = tryPay(p, pick);
    if (!paid) continue;
    const { def, cost, v } = paid;
    const o = other(p);
    const base = { t: 'power' as const, p, power: pick.power, level: pick.level, ok: true, cost };
    switch (pick.power) {
      case 'thunder': {
        const { real, absorbed } = damage(o, v);
        push({ ...base, amount: real, text: `${def.name} strikes for ${real}${absorbed ? ` (${absorbed} absorbed)` : ''}` });
        break;
      }
      case 'mead': {
        const pl = s.players[p];
        const healed = Math.min(v, MAX_HP - pl.hp);
        pl.hp += healed;
        push({ ...base, amount: healed, text: `${def.name} heals ${healed}` });
        break;
      }
      case 'laststand': {
        const amount = Math.min(v, mods[p].taken);
        const { real } = amount > 0 ? damage(o, amount) : { real: 0 };
        push({ ...base, amount: real, text: real ? `${def.name} returns ${real} damage` : `${def.name}: no wounds to avenge` });
        break;
      }
      case 'tithe': {
        let gold = 0;
        s.players[p].dice.forEach((d, i) => face(i, d)?.gold && gold++);
        const amount = gold * v;
        s.players[p].tokens += amount;
        push({ ...base, amount, text: `${def.name}: +${amount} tokens` });
        break;
      }
    }
  }

  s.events = ev;
  const dead = s.players.map((p) => p.hp <= 0);
  if (dead[0] && dead[1]) s.winner = 'draw';
  else if (dead[0]) s.winner = 1;
  else if (dead[1]) s.winner = 0;
}

/** Remove other player's secret pick before sending state to them. */
export function redactFor(s: GameState, viewer: Seat): GameState {
  if (s.phase !== 'favor') return s;
  const o = other(viewer);
  const c = clone(s);
  if (c.players[o].pick) c.players[o].pick = { power: c.players[o].powers[0], level: 0 };
  return c;
}

export { POWERS };
