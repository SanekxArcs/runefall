import type { Foe } from '../engine/campaign';
import { gameStage, type GameState } from '../engine/engine';
import { t } from '../i18n';

// What walking out of a game costs. It decides whether a loss is booked and what the player is
// told before leaving, so it lives apart from App and is tested for every mode and stage.

export interface LeaveFacts {
  game: GameState | null;
  /** App's mode. */
  mode: string;
  /** The coin of this game was tossed (only modes where the player picks a side). */
  tossed: boolean;
  /** Already booked as a forfeit. */
  forfeited: boolean;
  opponentGone: boolean;
  foe: Pick<Foe, 'kind' | 'index'> | null;
  /** The saved trial streak. */
  trialStreak: number;
}

export interface LeaveCost {
  forfeit: boolean;
  note: string;
}

/** Bot and campaign games: the player picks a coin side, and the toss itself is the point of no return. */
export const picksSide = (mode: string): boolean => mode === 'bot' || mode === 'learn' || mode === 'campaign';

/**
 * What leaving the current game does: `forfeit` when it is booked as a loss, and the line for
 * the confirmation. Null when there is nothing to confirm: no game, or it is decided (leaving
 * then keeps the real result, see App's settle). One rule for every mode (engine gameStage): before
 * the first roll nothing is at stake, so the foe, the daily slot or the trial stays as it was.
 */
export function leaveCost({ game, mode, tossed, forfeited, opponentGone, foe, trialStreak }: LeaveFacts): LeaveCost | null {
  if (!game || forfeited) return null;
  const stage = gameStage(game, { tossed });
  if (stage === 'decided') return null;
  const free = (note: string) => ({ forfeit: false, note });
  if (mode === 'learn') return free(t('learn.leave'));
  if (mode === 'local') return free(t('confirm.default'));
  if (stage === 'setup') {
    // bot and campaign: the side is picked but the coin is not up yet
    if (game.phase === 'coin' && picksSide(mode)) return free(mode === 'campaign' ? t('forfeit.untossedFoe') : t('forfeit.untossed'));
    return free(mode === 'campaign' ? t('forfeit.setupFoe') : t('forfeit.setup'));
  }
  // the coin is already in the air: leaving now is a loss like any running game
  const lost = (note: string) => ({
    forfeit: true,
    note: game.phase === 'coin' ? `${t('forfeit.tossed')} ${note}` : note,
  });
  if (mode === 'campaign') {
    if (!foe) return free(t('confirm.default'));
    if (foe.kind === 'daily') return lost(t('forfeit.daily'));
    const streak = foe.kind === 'trial' && foe.index === trialStreak ? trialStreak : 0;
    return lost(streak > 0 ? t('forfeit.streak', { n: streak }) : t('forfeit.loss'));
  }
  if (mode === 'host' || mode === 'guest') return opponentGone ? free(t('forfeit.oppGone')) : lost(t('forfeit.stats'));
  if (mode === 'bot') return lost(t('forfeit.stats'));
  return null;
}
