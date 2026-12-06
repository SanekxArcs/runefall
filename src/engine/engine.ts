import {
  DICE,
  FaceKind,
  MAX_HP,
  POWERS,
  POWERS_PER_PLAYER,
  PowerId,
  ROLLS_PER_ROUND,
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
        amount?: number;
        sacrificed?: number;
        face?: FaceKind;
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

export type Action =
  | { type: 'draft'; by: Seat; powers: PowerId[] }
  | { type: 'coinDone'; by: Seat }
  | { type: 'roll'; by: Seat; result?: { faces: number[]; poses: number[][] }; anim?: RollAnim }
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
    rollAnim: null,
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
export function apply(prev: GameState, action: Action, rng: Rng = Math.random): GameState {
  let a = action;
  const s = clone(prev);
  if (a.type !== 'roll') s.rollAnim = null;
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
      const free = me.dice.map((d, i) => (d.kept ? -1 : i)).filter((i) => i >= 0);
      const r = a.result;
      const valid =
        !!r &&
        r.faces.length === free.length &&
        r.poses.length === free.length &&
        r.faces.every((f) => Number.isInteger(f) && f >= 0 && f < 6) &&
        r.poses.every((p) => Array.isArray(p) && p.length === 7 && p.every((n) => Number.isFinite(n)));
      me.rolls += 1;
      me.hasRolled = true;
      free.forEach((i, k) => {
        const d = me.dice[i];
        d.face = valid ? r!.faces[k] : Math.floor(rng() * DICE[i].length);
        d.pose = valid ? r!.poses[k] : undefined;
        d.selected = false;
        d.rollId += 1;
      });
      s.rollAnim = valid && a.anim && a.anim.dice.length === free.length ? { ...a.anim, seat: a.by } : null;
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
        if (POWERS[a.pick.power].sacrifice) {
          const x = Math.floor(a.pick.x ?? 0);
          if (x < 0 || x > me.hp - 1) return prev;
          a = { ...a, pick: { ...a.pick, x } };
        } else a = { ...a, pick: { power: a.pick.power, level: a.pick.level } };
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
    const h = Math.max(0, Math.min(n, MAX_HP - pl.hp));
    pl.hp += h;
    return h;
  };
  const damage = (target: Seat, amount: number) => {
    const pl = s.players[target];
    const real = Math.min(pl.hp, amount);
    pl.hp -= real;
    mods[target].taken += amount;
    return amount;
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
      .sort((a, b) => POWERS[picks[a]!.power].priority - POWERS[picks[b]!.power].priority);

  const pay = (p: Seat): { v: number; cost: number; pick: Pick } | null => {
    const pick = picks[p];
    if (!pick) return null;
    const def = POWERS[pick.power];
    const cost = def.costs[pick.level];
    if (s.players[p].tokens < cost) {
      push({ t: 'power', p, power: pick.power, level: pick.level, ok: false, cost, text: `${def.name}: not enough tokens` });
      return null;
    }
    s.players[p].tokens -= cost;
    const o = other(p);
    if (mods[o].vengeance) {
      const h = heal(o, cost * mods[o].vengeance);
      if (h) push({ t: 'effect', p: o, power: 'vengeance', kind: 'heal', amount: h });
    }
    return { v: def.values[pick.level], cost, pick };
  };

  const applyPower = (p: Seat) => {
    const paid = pay(p);
    if (!paid) return;
    const { v, cost, pick } = paid;
    const o = other(p);
    const m = mods[p];
    const base = { t: 'power' as const, p, power: pick.power, level: pick.level, ok: true, cost };
    switch (pick.power) {
      case 'thief': {
        const op = picks[o];
        if (!op) {
          push({ ...base, amount: 0, text: 'nothing to steal' });
          break;
        }
        const lvl = op.level - v;
        picks[o] = lvl < 0 ? null : { ...op, level: lvl as 0 | 1 | 2 };
        push({ ...base, amount: lvl < 0 ? -1 : lvl + 1, text: lvl < 0 ? 'cancelled' : `level ${lvl + 1}` });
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
    }
  }

  // 4. Hands steal tokens.
  for (const p of order) {
    const hands = diceOfKind(s, p, 'hand');
    const n = hands.length + mods[p].extra.hand;
    if (!n) continue;
    const o = other(p);
    const amount = Math.min(n, s.players[o].tokens);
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
