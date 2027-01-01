import { describe, expect, it } from 'vitest';
import {
  type CampaignOutcome,
  type CampaignProgress,
  DAILY_FIGHTS,
  type DailyProgress,
  type Foe,
  SAGA,
  dailyFoe,
  freshDaily,
  freshProgress,
  recordDaily,
  recordResult,
  trialFoe,
} from '../engine/campaign';
import { t } from '../i18n';
import { foeName, foeText } from '../i18n/game';
import { type CampaignEnd, type CampaignEndFacts, campaignEnd } from './campaignEnd';
import { rewardFor } from './cosmetics';

const DAY = '2026-12-25';
const YESTERDAY = '2026-12-24';
const progress = (p: Partial<CampaignProgress> = {}): CampaignProgress => ({ ...freshProgress(), trialSeed: 7, ...p });
const daily = (p: Partial<DailyProgress> = {}): DailyProgress => ({ ...freshDaily(DAY), ...p });

/** The end screen after a fight that App has booked. */
function booked(foe: Foe, won: boolean, before = progress(), day = daily()): CampaignEnd {
  const outcome: CampaignOutcome = { before, after: recordResult(before, foe, won) };
  if (foe.kind === 'daily') outcome.daily = { before: day, after: recordDaily(day, foe, won) };
  return campaignEnd({ foe, won, outcome, progress: outcome.after, daily: outcome.daily?.after ?? day });
}
/** The first render: the game is over, nothing is booked yet. */
const unbooked = (f: Pick<CampaignEndFacts, 'foe' | 'won'> & Partial<CampaignEndFacts>) =>
  campaignEnd({ outcome: null, progress: progress(), daily: daily(), ...f });

describe('the end of a saga fight', () => {
  const trophy = (foe: Foe) => t('over.trophy', { name: foeText(foe).reward });
  const nextFoe = (foe: Foe) => ({ main: { to: 'foe', foe }, mainLabel: t('over.next', { name: foeName(foe) }), sagaLabel: t('over.toSaga') });
  const again = { main: { to: 'rematch' }, mainLabel: undefined };
  const last = SAGA[SAGA.length - 1];

  it('names the prize of a first win and leads to the next foe', () => {
    const foe = SAGA.find((f) => rewardFor(f.id))!;
    expect(booked(foe, true, progress({ unlocked: foe.index }))).toEqual({
      ...nextFoe(SAGA[foe.index + 1]),
      note: t('over.reward', { name: rewardFor(foe.id)!.name }),
    });
  });

  it('names the trophy when the foe was beaten before', () => {
    expect(booked(SAGA[0], true, progress({ unlocked: 3, wins: { [SAGA[0].id]: 1 } }))).toEqual({ ...nextFoe(SAGA[1]), note: trophy(SAGA[0]) });
  });

  it('names the trophy when a first win brings no prize', () => {
    // every foe on the ladder may have a prize, so this one is made up: same place, unknown id
    const foe = SAGA.find((f) => !rewardFor(f.id)) ?? { ...SAGA[0], id: 'no-prize' };
    expect(rewardFor(foe.id)).toBe(undefined);
    expect(booked(foe, true, progress({ unlocked: foe.index })).note).toBe(trophy(foe));
  });

  it('offers a rematch after the last foe', () => {
    const wins = Object.fromEntries(SAGA.map((f) => [f.id, 1]));
    expect(booked(last, true, progress({ unlocked: last.index, wins }))).toEqual({ ...again, sagaLabel: t('over.onSaga'), note: trophy(last) });
  });

  it('leads through the story first while there is some to tell', () => {
    const facts = (foe: Foe, before: CampaignProgress) => {
      const outcome = { before, after: recordResult(before, foe, true) };
      return campaignEnd({ foe, won: true, outcome, progress: outcome.after, daily: daily(), story: true });
    };
    expect(facts(SAGA[4], progress({ unlocked: 4 }))).toMatchObject({ main: { to: 'foe', foe: SAGA[5] }, mainLabel: t('over.story'), sagaLabel: t('over.toSaga') });
    // the epilogue: nobody is left to fight
    const rest = Object.fromEntries(SAGA.slice(0, -1).map((f) => [f.id, 1]));
    expect(facts(last, progress({ unlocked: last.index, wins: rest }))).toMatchObject({ main: { to: 'saga' }, mainLabel: t('over.story'), sagaLabel: null });
  });

  it('offers a rematch after a loss, even when the next foe is open', () => {
    const lost = { ...again, sagaLabel: t('over.toSaga'), note: undefined };
    expect(booked(SAGA[0], false)).toEqual(lost);
    expect(booked(SAGA[0], false, progress({ unlocked: 5 }))).toEqual(lost);
  });

  it('shows a win before it is booked', () => {
    // the next foe is not open yet, and whether this is the first win is not known
    expect(unbooked({ foe: SAGA[0], won: true })).toEqual({ ...again, sagaLabel: t('over.onSaga'), note: trophy(SAGA[0]) });
    expect(unbooked({ foe: SAGA[0], won: true, progress: progress({ unlocked: 1 }) })).toEqual({ ...nextFoe(SAGA[1]), note: trophy(SAGA[0]) });
  });
});

describe('the end of a daily fight', () => {
  const nextSlot = (slot: number) => ({
    main: { to: 'foe', foe: dailyFoe(DAY, slot) },
    mainLabel: t('over.dailyNext', { i: slot + 1, n: DAILY_FIGHTS }),
    sagaLabel: t('over.toSaga'),
  });
  const dayDone = { main: { to: 'saga' }, mainLabel: t('over.toSaga'), sagaLabel: null };
  const today = (wins: number, fought: number, streak: number, newDay = false) =>
    t('over.dailyToday', { wins, fought, extra: newDay ? t('over.dailyDayCounted') : '', streak });
  const wonToday = { streak: 5, bestStreak: 5, lastWin: DAY };

  it('counts the day with its first win', () => {
    const before = daily({ streak: 4, bestStreak: 4, lastWin: YESTERDAY });
    expect(booked(dailyFoe(DAY, 0), true, progress(), before)).toEqual({ ...nextSlot(1), note: today(1, 1, 5, true) });
  });

  it('counts the day even when the streak stays at 1', () => {
    const before = daily({ streak: 1, bestStreak: 1, lastWin: '2026-12-01' });
    expect(booked(dailyFoe(DAY, 0), true, progress(), before).note).toBe(today(1, 1, 1, true));
  });

  it('does not count the day twice', () => {
    expect(booked(dailyFoe(DAY, 1), true, progress(), daily({ ...wonToday, results: [true] }))).toEqual({ ...nextSlot(2), note: today(2, 2, 5) });
  });

  it('goes on after a loss', () => {
    expect(booked(dailyFoe(DAY, 0), false)).toEqual({ ...nextSlot(1), note: today(0, 1, 0) });
  });

  it('leads to the Saga once all fights are done', () => {
    expect(booked(dailyFoe(DAY, 2), false, progress(), daily({ ...wonToday, results: [true, false] }))).toEqual({ ...dayDone, note: today(1, 3, 5) });
  });

  it('says when the fight did not count', () => {
    const note = t('over.dailyNotCounted');
    const slot0Done = daily({ ...wonToday, results: [true] });
    expect(booked(dailyFoe(DAY, 0), true, progress(), slot0Done)).toEqual({ ...nextSlot(1), note });
    expect(unbooked({ foe: dailyFoe(DAY, 0), won: true })).toEqual({ ...nextSlot(0), note });
  });

  it('takes the next foe from today, not from the day the fight was booked on', () => {
    // the third fight ended after midnight: a new day is waiting
    const foe = dailyFoe(YESTERDAY, 2);
    const before: DailyProgress = { date: YESTERDAY, results: [false, false], streak: 0, bestStreak: 0, lastWin: '' };
    const outcome = { before: progress(), after: progress(), daily: { before, after: recordDaily(before, foe, true) } };
    expect(campaignEnd({ foe, won: true, outcome, progress: outcome.after, daily: daily() })).toEqual({ ...nextSlot(0), note: today(1, 3, 1, true) });
  });
});

describe('the end of a trial', () => {
  const nextTrial = { main: { to: 'trial' }, mainLabel: t('over.trialNext'), sagaLabel: t('over.toSaga') };
  const newRun = { ...nextTrial, mainLabel: t('over.trialNew') };

  it('shows the streak after a win, and a new record', () => {
    expect(booked(trialFoe(7, 2), true, progress({ streak: 2, bestStreak: 2 }))).toEqual({
      ...nextTrial,
      note: t('over.trialStreak', { n: 3, rec: t('over.trialNewRecord') }),
    });
    // reaching the old record is not a new one
    expect(booked(trialFoe(7, 2), true, progress({ streak: 2, bestStreak: 3 }))).toEqual({ ...nextTrial, note: t('over.trialStreak', { n: 3, rec: '' }) });
  });

  it('shows the broken streak after a loss, or only the record when there was none', () => {
    expect(booked(trialFoe(7, 2), false, progress({ streak: 2, bestStreak: 6 }))).toEqual({ ...newRun, note: t('over.trialBroken', { n: 2, best: 6 }) });
    expect(booked(trialFoe(7, 0), false, progress({ bestStreak: 6 }))).toEqual({ ...newRun, note: t('over.trialRecord', { best: 6 }) });
  });

  it('says nothing when the fight did not count or is not booked yet', () => {
    const later = progress({ streak: 4, bestStreak: 4 });
    expect(booked(trialFoe(7, 2), true, later)).toEqual({ ...nextTrial, note: undefined });
    expect(booked(trialFoe(7, 2), false, later)).toEqual({ ...newRun, note: undefined });
    expect(unbooked({ foe: trialFoe(7, 0), won: true })).toEqual({ ...nextTrial, note: undefined });
    expect(unbooked({ foe: trialFoe(7, 0), won: false })).toEqual({ ...newRun, note: undefined });
  });
});
