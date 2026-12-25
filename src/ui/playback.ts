// What the board shows at each moment of the battle playback. The engine resolves the whole round
// at once, so the final numbers are in the state from the start: until a beat lands, the screen has
// to show the ones before it. Pure functions, so every frame can be tested without the scene.
import { GameState, ResolveEvent, Seat } from '../engine/engine';
import type { Mark } from '../three/Scene3D';

/**
 * Playback beats: usually one event each, but the gold of both players plays as one beat
 * (UI only, the engine still records two events).
 */
export interface Beat {
  events: ResolveEvent[];
  /** Index of the beat's last event in state.events. */
  last: number;
}
export function toBeats(events: ResolveEvent[]): Beat[] {
  const out: Beat[] = [];
  events.forEach((e, i) => {
    const prev = out[out.length - 1];
    if (e.t === 'gold' && prev && prev.events.every((x) => x.t === 'gold')) {
      prev.events.push(e);
      prev.last = i;
    } else out.push({ events: [e], last: i });
  });
  return out;
}

/** Where the playback stands. The functions below take null when nothing plays. */
export interface Playback {
  beats: Beat[];
  /** The beat on show; -1 = the reveal before the first one. */
  step: number;
  /** The current beat's numbers have landed (always true during the reveal). */
  landed: boolean;
  /** Hits already shown per seat within the current beat, one health each. */
  ticks: [number, number];
}

type Snap = NonNullable<GameState['before']>;

/** Numbers before the current beat; null during the reveal. */
export function snapBefore(state: GameState, { beats, step }: Playback): Snap | null {
  if (step < 0) return null;
  return step > 0 ? state.events[beats[step - 1].last] : state.before;
}

/** Numbers on show, or null when nothing plays (then the players' own are right). */
export function shownSnap(state: GameState, pb: Playback | null): Snap | null {
  if (!pb) return null;
  if (pb.step < 0) return state.before;
  return pb.landed ? state.events[pb.beats[pb.step].last] : snapBefore(state, pb);
}

/** Health on show: within a beat it drops hit by hit, never past the beat's result. */
export function shownHp(state: GameState, pb: Playback | null, s: Seat): number {
  const shown = shownSnap(state, pb);
  if (!pb || !shown) return state.players[s].hp;
  if (pb.step < 0 || pb.landed) return shown.hp[s];
  // not landed yet: `shown` is still the snapshot before this beat
  const prev = shown.hp[s];
  const target = state.events[pb.beats[pb.step].last].hp[s];
  return Math.max(Math.min(target, prev), prev - pb.ticks[s]);
}

export function shownTokens(state: GameState, pb: Playback | null, s: Seat): number {
  const shown = shownSnap(state, pb);
  return shown ? shown.tokens[s] : state.players[s].tokens;
}

/** The beat in which a seat's dice get banned: both players may cast the trick in one round. */
function banBeat(state: GameState, beats: Beat[], s: Seat): number {
  const ev = state.events.findIndex((e) => e.t === 'power' && e.power === 'trick' && e.ok && e.p !== s);
  return ev < 0 ? -1 : beats.findIndex((b) => b.last >= ev);
}

/** Whether a die is crossed out by now: only once the trick that bans it has landed. */
export function isBanned(state: GameState, pb: Playback | null, s: Seat, i: number): boolean {
  if (!state.shattered[s].includes(i)) return false;
  if (!pb) return true;
  const at = banBeat(state, pb.beats, s);
  return pb.step > at || (pb.step === at && pb.landed);
}

/** How the events on show light up a die. */
export function eventMark(events: ResolveEvent[], s: Seat, i: number): Mark {
  for (const e of events) {
    if (e.t === 'gold' && e.p === s && e.dice.includes(i)) return 'gold';
    if (e.t === 'steal' && e.p === s && e.dice.includes(i)) return 'steal';
    if (e.t === 'power' && e.power === 'trick' && e.p !== s && e.targets?.includes(i)) return 'target';
    if (e.t === 'clash') {
      if (e.p === s && e.hitDice.includes(i)) return 'attack';
      if (e.p !== s && e.blockDice.slice(0, Math.min(e.blockDice.length, e.blocked)).includes(i)) return 'block';
    }
  }
  return null;
}
