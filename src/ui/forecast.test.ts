import { describe, expect, it } from 'vitest';
import { DICE, FaceKind } from '../engine/data';
import { GameState, Seat, apply, newGame, other } from '../engine/engine';
import { forecast } from './forecast';

const count = (kinds: FaceKind[]) => {
  const c: Record<FaceKind, number> = { axe: 0, arrow: 0, helm: 0, shield: 0, hand: 0 };
  for (const k of kinds) c[k]++;
  return c;
};

/** Plays the battle of a round with these faces and no runes; returns the damage each side deals. */
function battle(round: number, hands: [FaceKind[], FaceKind[]]) {
  let s: GameState = newGame(['A', 'B']);
  s.phase = 'favor';
  s.round = round;
  hands.forEach((kinds, seat) =>
    s.players[seat].dice.forEach((d, i) => {
      d.face = DICE[i].findIndex((f) => f.kind === kinds[i]);
      expect(d.face, `die ${i} has ${kinds[i]}`).toBeGreaterThanOrEqual(0);
      d.kept = true;
    }),
  );
  s = apply(s, { type: 'pick', by: 0, pick: null });
  s = apply(s, { type: 'pick', by: 1, pick: null });
  expect(s.phase).toBe('resolve');
  const dealt = (p: Seat, kind: 'melee' | 'ranged') =>
    s.events.reduce((n, e) => (e.t === 'clash' && e.p === p && e.kind === kind ? n + e.dmg : n), 0);
  return ([0, 1] as Seat[]).map((p) => ({ melee: dealt(p, 'melee'), ranged: dealt(p, 'ranged') }));
}

const HANDS: [string, [FaceKind[], FaceKind[]]][] = [
  ['everything blocked, defender without axes or arrows', [['axe', 'axe', 'axe', 'arrow', 'arrow', 'arrow'], ['helm', 'helm', 'helm', 'shield', 'shield', 'shield']]],
  ['spare helms', [['axe', 'arrow', 'arrow', 'arrow', 'arrow', 'arrow'], ['helm', 'helm', 'helm', 'helm', 'shield', 'shield']]],
  ['open attack', [['axe', 'axe', 'axe', 'axe', 'arrow', 'arrow'], ['axe', 'helm', 'shield', 'arrow', 'arrow', 'arrow']]],
];

describe('battle forecast', () => {
  it.each(HANDS)('matches the engine: %s', (_, hands) => {
    for (const round of [9, 10, 15]) {
      const real = battle(round, hands);
      for (const p of [0, 1] as Seat[]) {
        const { melee, ranged } = forecast(count(hands[p]), count(hands[other(p)]), round);
        expect({ melee, ranged }, `round ${round}, seat ${p}`).toEqual(real[p]);
      }
    }
  });

  it('counts the late-game hits without any axes or arrows, and spare blocks still stop them', () => {
    const none = count([]);
    expect(forecast(none, none, 9)).toEqual({ surge: 0, melee: 0, ranged: 0 });
    expect(forecast(none, none, 10)).toEqual({ surge: 1, melee: 1, ranged: 1 });
    expect(forecast(none, count(['helm', 'helm', 'helm']), 15)).toEqual({ surge: 2, melee: 0, ranged: 2 });
  });
});
