import { describe, expect, it } from 'vitest';
import { type GameState, newGame } from '../engine/engine';
import { t } from '../i18n';
import { type LeaveCost, type LeaveFacts, leaveCost, picksSide } from './leave';

const at = (phase: GameState['phase'], winner: GameState['winner'] = null): GameState => ({ ...newGame(['A', 'B']), phase, winner });
const cost = (f: Partial<LeaveFacts>) =>
  leaveCost({ game: at('roll'), mode: 'bot', tossed: false, forfeited: false, opponentGone: false, foe: null, trialStreak: 0, ...f });
const free = (note: string): LeaveCost => ({ forfeit: false, note });
const lost = (note: string): LeaveCost => ({ forfeit: true, note });

const saga = { kind: 'saga', index: 2 } as const;
const daily = { kind: 'daily', index: 2 } as const;
const trial = { kind: 'trial', index: 2 } as const;
const MODES = ['learn', 'local', 'bot', 'campaign', 'host', 'guest'];

describe('leaving a game', () => {
  it.each(MODES)('asks nothing when there is nothing to lose: %s', (mode) => {
    const f = { mode, foe: saga };
    expect(cost({ ...f, game: null })).toBe(null);
    expect(cost({ ...f, forfeited: true })).toBe(null);
    // the KO round still plays back
    expect(cost({ ...f, game: at('resolve', 0) })).toBe(null);
    expect(cost({ ...f, game: at('resolve', 'draw') })).toBe(null);
    expect(cost({ ...f, game: at('over') })).toBe(null);
  });

  const cases: [string, Partial<LeaveFacts>, LeaveCost | null][] = [
    ['learn, draft', { mode: 'learn', game: at('draft') }, free(t('learn.leave'))],
    ['learn, coin tossed', { mode: 'learn', game: at('coin'), tossed: true }, free(t('learn.leave'))],
    ['learn, roll', { mode: 'learn' }, free(t('learn.leave'))],
    ['local, draft', { mode: 'local', game: at('draft') }, free(t('confirm.default'))],
    ['local, coin', { mode: 'local', game: at('coin') }, free(t('confirm.default'))],
    ['local, roll', { mode: 'local' }, free(t('confirm.default'))],

    ['bot, draft', { game: at('draft') }, free(t('forfeit.setup'))],
    ['bot, coin not tossed', { game: at('coin') }, free(t('forfeit.untossed'))],
    ['bot, coin tossed', { game: at('coin'), tossed: true }, lost(`${t('forfeit.tossed')} ${t('forfeit.stats')}`)],
    ['bot, roll', { tossed: true }, lost(t('forfeit.stats'))],
    ['bot, battle without a winner', { game: at('resolve'), tossed: true }, lost(t('forfeit.stats'))],

    ['campaign, draft', { mode: 'campaign', foe: saga, game: at('draft') }, free(t('forfeit.setupFoe'))],
    ['campaign, coin not tossed', { mode: 'campaign', foe: saga, game: at('coin') }, free(t('forfeit.untossedFoe'))],
    ['campaign, coin tossed', { mode: 'campaign', foe: saga, game: at('coin'), tossed: true }, lost(`${t('forfeit.tossed')} ${t('forfeit.loss')}`)],
    ['saga, roll', { mode: 'campaign', foe: saga }, lost(t('forfeit.loss'))],
    ['saga foe whose place equals the streak', { mode: 'campaign', foe: saga, trialStreak: 2 }, lost(t('forfeit.loss'))],
    ['daily, roll', { mode: 'campaign', foe: daily, trialStreak: 2 }, lost(t('forfeit.daily'))],
    ['trial, the streak it was made for', { mode: 'campaign', foe: trial, trialStreak: 2 }, lost(t('forfeit.streak', { n: 2 }))],
    ['trial, an old streak', { mode: 'campaign', foe: trial, trialStreak: 3 }, lost(t('forfeit.loss'))],
    ['trial, no streak yet', { mode: 'campaign', foe: { kind: 'trial', index: 0 }, trialStreak: 0 }, lost(t('forfeit.loss'))],
    ['campaign without a foe', { mode: 'campaign' }, free(t('confirm.default'))],

    ['host, draft', { mode: 'host', game: at('draft') }, free(t('forfeit.setup'))],
    ['host, coin', { mode: 'host', game: at('coin') }, free(t('forfeit.setup'))],
    ['host, roll', { mode: 'host' }, lost(t('forfeit.stats'))],
    ['host, the guest left', { mode: 'host', opponentGone: true }, free(t('forfeit.oppGone'))],
    ['host, the guest left at the coin', { mode: 'host', game: at('coin'), opponentGone: true }, free(t('forfeit.setup'))],
    ['guest, coin', { mode: 'guest', game: at('coin') }, free(t('forfeit.setup'))],
    ['guest, roll', { mode: 'guest' }, lost(t('forfeit.stats'))],
    ['guest, the host left', { mode: 'guest', opponentGone: true }, free(t('forfeit.oppGone'))],

    ['any other mode, draft', { mode: 'menu', game: at('draft') }, free(t('forfeit.setup'))],
    ['any other mode, roll', { mode: 'menu' }, null],
  ];
  it.each(cases)('%s', (_, facts, expected) => {
    expect(cost(facts)).toEqual(expected);
  });

  it('lets the player pick a coin side only against the computer', () => {
    expect(MODES.filter(picksSide)).toEqual(['learn', 'bot', 'campaign']);
  });
});
