// Online quick reactions: six short lines a player can throw at the other side. They travel as
// their own net message ({ k: 'emote', e }) and never touch the game state.
import { EMOTE_COUNT } from '../net/net';
import { tKey } from '../i18n';

export const EMOTES: number[] = Array.from({ length: EMOTE_COUNT }, (_, i) => i);
/** The reaction's text in the current language. */
export const emoteText = (e: number) => tKey(`emote.${e}`);

/** At most one reaction per this many ms, both for sending and for showing the opponent's. */
export const EMOTE_GAP = 2000;
/** How long a speech bubble stays up. */
export const EMOTE_SHOW = 2500;

/** A rate limiter: `pass(now)` is true at most once per `gap` ms. */
export function rateGate(gap: number) {
  let last = -Infinity;
  return {
    pass(now: number) {
      if (now - last < gap) return false;
      last = now;
      return true;
    },
    reset() {
      last = -Infinity;
    },
  };
}
