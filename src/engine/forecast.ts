import type { FaceKind } from './data';
import { surgeHits } from './engine';

type Faces = Record<FaceKind, number>;

/**
 * What one side's faces would do to the other in this round's battle, without runes. `surge` is the
 * late-game bonus: the engine adds it to axes and arrows separately, even when there are none.
 * Shared by the dice tally and the bot, which also passes fractions for dice still to be rolled.
 */
export function forecast(own: Faces, foe: Faces, round: number) {
  const surge = surgeHits(round);
  return {
    surge,
    melee: Math.max(0, own.axe + surge - foe.helm),
    ranged: Math.max(0, own.arrow + surge - foe.shield),
  };
}
