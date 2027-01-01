import {
  type CampaignOutcome,
  type CampaignProgress,
  DAILY_FIGHTS,
  type DailyProgress,
  type Foe,
  currentDaily,
  dailyStreak,
  dailyWins,
  foeAfter,
} from '../engine/campaign';
import { t } from '../i18n';
import { foeText } from '../i18n/game';
import { rewardFor } from './cosmetics';
import { knownName } from './story';

// What the end screen of a campaign fight says and where its buttons lead. The note must match what
// was really booked (a fight may not count), so it lives apart from App and is tested for every kind of foe.

export interface CampaignEndFacts {
  foe: Foe;
  won: boolean;
  /** What the fight recorded. Null for the first render, before App has booked the game. */
  outcome: CampaignOutcome | null;
  /** Saga and trial progress after the fight. */
  progress: CampaignProgress;
  /** Daily progress as of now: midnight may have passed since the fight was booked. */
  daily: DailyProgress;
  /** Saga wins: the story goes on, and the buttons lead through it first. */
  story?: boolean;
}

export interface CampaignEnd {
  /** Where the first button leads. A trial foe is not named here: App reads it when the button is pressed. */
  main: { to: 'foe'; foe: Foe } | { to: 'trial' } | { to: 'rematch' } | { to: 'saga' };
  /** Undefined keeps GameOver's own label. */
  mainLabel?: string;
  /** Null when the first button already leads to the Saga. */
  sagaLabel: string | null;
  note?: string;
}

/** After a win: straight on to the next foe's intro, if the ladder goes on. Unread story comes first. */
function sagaEnd({ foe, won, outcome, progress, story }: CampaignEndFacts): CampaignEnd {
  const after = won ? foeAfter(progress, foe) : undefined;
  // not booked yet: the furthest open foe is still this one
  const next = after?.id === foe.id ? undefined : after;
  const prize = rewardFor(foe.id);
  const firstWin = !!outcome && won && !(outcome.before.wins[foe.id] ?? 0);
  const note = !won ? undefined : prize && firstWin ? t('over.reward', { name: prize.name }) : t('over.trophy', { name: foeText(foe).reward });
  if (next) return { main: { to: 'foe', foe: next }, mainLabel: story ? t('over.story') : t('over.next', { name: knownName(next, progress) }), sagaLabel: t('over.toSaga'), note };
  // the end of the whole Saga
  if (won && story) return { main: { to: 'saga' }, mainLabel: t('over.story'), sagaLabel: null, note };
  return { main: { to: 'rematch' }, sagaLabel: won ? t('over.onSaga') : t('over.toSaga'), note };
}

/** Each daily slot is fought once: go on to the next one or back to the Saga. */
function dailyEnd({ outcome, daily }: CampaignEndFacts): CampaignEnd {
  const next = currentDaily(daily);
  const note = dailyNote(outcome?.daily);
  if (next) return { main: { to: 'foe', foe: next }, mainLabel: t('over.dailyNext', { i: next.index + 1, n: DAILY_FIGHTS }), sagaLabel: t('over.toSaga'), note };
  return { main: { to: 'saga' }, mainLabel: t('over.toSaga'), sagaLabel: null, note };
}

function dailyNote(d: CampaignOutcome['daily']): string {
  // recordDaily hands back the same object when the fight does not count
  if (!d || d.after === d.before) return t('over.dailyNotCounted');
  const newDay = d.after.streak !== d.before.streak || d.after.lastWin !== d.before.lastWin;
  return t('over.dailyToday', {
    wins: dailyWins(d.after),
    fought: d.after.results.length,
    extra: newDay ? t('over.dailyDayCounted') : '',
    streak: dailyStreak(d.after, d.after.date),
  });
}

/** No rematch of the same foe: a win moves on to the next generated foe, a loss starts a new run. */
function trialEnd(f: CampaignEndFacts): CampaignEnd {
  return { main: { to: 'trial' }, mainLabel: f.won ? t('over.trialNext') : t('over.trialNew'), sagaLabel: t('over.toSaga'), note: trialNote(f) };
}

function trialNote({ foe, won, outcome, progress }: CampaignEndFacts): string | undefined {
  // only the foe of the current streak counts (recordResult)
  if (!outcome || foe.index !== outcome.before.streak) return undefined;
  const { before } = outcome;
  if (won) return t('over.trialStreak', { n: progress.streak, rec: progress.streak > before.bestStreak ? t('over.trialNewRecord') : '' });
  if (before.streak > 0) return t('over.trialBroken', { n: before.streak, best: progress.bestStreak });
  return t('over.trialRecord', { best: progress.bestStreak });
}

/** The end screen of a finished campaign fight: its note, its button labels and where the first button leads. */
export function campaignEnd(f: CampaignEndFacts): CampaignEnd {
  if (f.foe.kind === 'saga') return sagaEnd(f);
  return f.foe.kind === 'daily' ? dailyEnd(f) : trialEnd(f);
}
