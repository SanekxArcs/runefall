import { useState } from 'react';
import { POWERS, PowerId } from '../engine/data';
import {
  CampaignProgress,
  DAILY_FIGHTS,
  DailyProgress,
  Foe,
  SAGA,
  TRIALS_AFTER,
  currentDaily,
  currentTrial,
  dailyFoes,
  dailyStreak,
  dailyWins,
  dateKey,
  loadDaily,
  loadProgress,
  sagaBeaten,
  sagaDone,
  trialsOpen,
} from '../engine/campaign';
import { rewardFor } from './cosmetics';
import { LockIcon } from './icons';
import { sfx } from './sound';
import { dateLocale } from '../i18n';
import { t, tx } from '../i18n/react';
import { foeName, foeText, powerName, powerText } from '../i18n/game';
import '../campaign.css';

/** On phones the details sit under the long list: bring them into view after a pick. */
const showDetail = () =>
  requestAnimationFrame(() => {
    if (window.innerWidth > 720) return;
    document.querySelector('.saga-detail')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  });

const strengthLabel = (x: number) =>
  t(x < 0.4 ? 'str.novice' : x < 0.9 ? 'str.easy' : x < 1.5 ? 'str.normal' : x < 2.1 ? 'str.hard' : 'str.legend');

/** The small line above a foe's name on the intro screen. */
export function foeKicker(foe: Foe): string {
  if (foe.kind === 'saga') return t('kicker.saga', { i: foe.index + 1, n: SAGA.length });
  if (foe.kind === 'daily') return t('kicker.daily', { i: foe.index + 1, n: DAILY_FIGHTS });
  return t('kicker.trial', { i: foe.index + 1 });
}

/** What beating `foe` brings, for the intro screen. */
export function foeRewardLine(foe: Foe, progress: CampaignProgress = loadProgress()): string {
  if (foe.kind === 'saga') {
    const c = rewardFor(foe.id);
    const had = (progress.wins[foe.id] ?? 0) > 0;
    if (c) return t(had ? 'reward.owned' : 'over.reward', { name: c.name });
    return t('over.trophy', { name: foeText(foe).reward });
  }
  if (foe.kind === 'daily') {
    const d = loadDaily();
    return t(dailyWins(d) > 0 ? 'reward.dailyMore' : 'reward.dailyDay');
  }
  return t('reward.trial', { n: foe.index + 1 });
}

const dayLabel = (key: string) => {
  const [y, m, d] = key.split('-').map(Number);
  try {
    return new Intl.DateTimeFormat(dateLocale(), { day: 'numeric', month: 'long' }).format(new Date(y, m - 1, d));
  } catch {
    return key;
  }
};

function RuneChips({ runes, big }: { runes: PowerId[]; big?: boolean }) {
  return (
    <span className={`saga-runes ${big ? 'big' : ''}`}>
      {runes.map((r) => (
        <span key={r} className="saga-rune" style={{ ['--hue' as string]: POWERS[r].hue }} title={powerName(r)}>
          {POWERS[r].rune}
        </span>
      ))}
    </span>
  );
}

function DailyCard({ daily, today, onFight }: { daily: DailyProgress; today: string; onFight: (foe: Foe) => void }) {
  const foes = dailyFoes(today);
  const next = currentDaily(daily);
  const streak = dailyStreak(daily, today);
  const wins = dailyWins(daily);
  return (
    <section className="menu-card daily-card" aria-labelledby="daily-head">
      <div className="daily-top">
        <h3 id="daily-head">{t('daily.title')}</h3>
        <span className="daily-date">{dayLabel(today)}</span>
      </div>
      <p className="daily-streak">
        <span>{tx('daily.streak', { s: <b>{streak}</b>, b: <b>{daily.bestStreak}</b> })}</span>
        <small>{t('daily.rule')}</small>
      </p>
      <ol className="daily-foes">
        {foes.map((f, i) => {
          const r = daily.results[i];
          const state = r === true ? 'won' : r === false ? 'lost' : next && next.index === i ? 'next' : 'wait';
          return (
            <li key={f.id} className={`daily-foe ${state}`}>
              <span className="saga-num" aria-hidden>
                {state === 'won' ? 'ᛟ' : state === 'lost' ? '✕' : i + 1}
              </span>
              <span className="saga-who">
                <b>{foeName(f)}</b>
                <small>
                  {t(state === 'won' ? 'daily.won' : state === 'lost' ? 'daily.lost' : state === 'next' ? 'daily.next' : 'daily.after')} ·{' '}
                  {strengthLabel(f.strength)}
                </small>
              </span>
              <RuneChips runes={f.runes} />
            </li>
          );
        })}
      </ol>
      {next ? (
        <button className="btn primary big" onClick={() => onFight(next)}>
          {t('daily.fight', { i: next.index + 1, n: DAILY_FIGHTS })}
        </button>
      ) : (
        <p className="daily-done">{t('daily.done', { w: wins, n: DAILY_FIGHTS })}</p>
      )}
    </section>
  );
}

function FoeDetail({ foe, locked, wins, onFight }: { foe: Foe; locked: boolean; wins: number; onFight: () => void }) {
  const cosmetic = foe.kind === 'saga' ? rewardFor(foe.id) : undefined;
  const ft = foeText(foe);
  return (
    <section className="menu-card saga-detail" aria-live="polite">
      <h3>{locked ? '???' : ft.name}</h3>
      <div className="saga-title">{ft.title}</div>
      <p className="saga-blurb">{ft.blurb}</p>
      <ul className="saga-rune-list">
        {foe.runes.map((r) => (
          <li key={r}>
            <span className="saga-rune" style={{ ['--hue' as string]: POWERS[r].hue }} aria-hidden>
              {POWERS[r].rune}
            </span>
            <span>
              <b>{powerName(r)}</b>
              <small>{powerText(r)}</small>
            </span>
          </li>
        ))}
      </ul>
      <div className="saga-facts">
        <span>{t('saga.strength', { s: strengthLabel(foe.strength) })}</span>
        <span>{t('saga.hp', { a: foe.hp[0], b: foe.hp[1] })}</span>
        {ft.note && <span>{ft.note}</span>}
        {foe.kind === 'saga' && <span>{t('over.trophy', { name: ft.reward })}</span>}
        {cosmetic && (
          <span className={`saga-prize ${wins > 0 ? 'got' : ''}`}>
            {t(wins > 0 ? 'saga.prizeGot' : 'saga.prizeFirst', { name: cosmetic.name })}
          </span>
        )}
        {wins > 0 && <span>{t('saga.wins', { n: wins })}</span>}
      </div>
      <button className="btn primary big" disabled={locked} onClick={onFight}>
        {locked ? t('saga.locked') : t('saga.fight')}
      </button>
    </section>
  );
}

export function Campaign({ onFight, onBack }: { onFight: (foe: Foe) => void; onBack: () => void }) {
  const [progress] = useState<CampaignProgress>(loadProgress);
  const [today] = useState(() => dateKey());
  const [daily] = useState<DailyProgress>(() => loadDaily(today));
  const [sel, setSel] = useState<number | 'trial'>(() => progress.unlocked);
  const beaten = sagaBeaten(progress);
  const trial = currentTrial(progress);
  const open = trialsOpen(progress);
  const selected = sel === 'trial' ? trial : SAGA[sel];

  return (
    <div className="screen saga">
      <h2 className="title-sm saga-head">{t('saga.title')}</h2>
      <DailyCard daily={daily} today={today} onFight={onFight} />
      <div className="saga-progress">
        <p className="muted saga-sub">
          {sagaDone(progress) ? t('saga.done') : t('saga.beaten', { n: beaten, total: SAGA.length })}
        </p>
        <div
          className="saga-bar"
          role="progressbar"
          aria-label={t('saga.barAria')}
          aria-valuemin={0}
          aria-valuemax={SAGA.length}
          aria-valuenow={beaten}
        >
          <i style={{ width: `${(beaten / SAGA.length) * 100}%` }} />
        </div>
      </div>
      <div className="saga-cols">
        <ol className="saga-path">
          {SAGA.map((f, i) => {
            const locked = i > progress.unlocked;
            const won = (progress.wins[f.id] ?? 0) > 0;
            const prize = rewardFor(f.id);
            return (
              <li key={f.id}>
                <button
                  className={`saga-step ${sel === i ? 'on' : ''} ${locked ? 'locked' : ''} ${won ? 'won' : ''}`}
                  aria-current={sel === i}
                  onClick={() => {
                    sfx.select();
                    setSel(i);
                    showDetail();
                  }}
                >
                  <span className="saga-num">{won ? 'ᛟ' : i + 1}</span>
                  <span className="saga-who">
                    <b>{locked ? '???' : foeName(f)}</b>
                    <small>{foeText(f).title}</small>
                    {prize && (
                      <small className={`saga-prize ${won ? 'got' : ''}`}>
                        {won ? t('over.reward', { name: prize.name }) : t('saga.prizeLocked')}
                      </small>
                    )}
                  </span>
                  {locked ? (
                    <span className="saga-lock" role="img" aria-label={t('saga.lockAria')}>
                      <LockIcon />
                    </span>
                  ) : (
                    <RuneChips runes={f.runes} />
                  )}
                </button>
              </li>
            );
          })}
          <li>
            <button
              className={`saga-step trial ${sel === 'trial' ? 'on' : ''} ${open ? '' : 'locked'}`}
              aria-current={sel === 'trial'}
              onClick={() => {
                sfx.select();
                setSel('trial');
                showDetail();
              }}
            >
              <span className="saga-num">∞</span>
              <span className="saga-who">
                <b>{t('trials.title')}</b>
                <small>
                  {open
                    ? t('trials.streak', { s: progress.streak, b: progress.bestStreak })
                    : t('trials.after', {
                        n: TRIALS_AFTER + 1,
                        rec: progress.bestStreak ? t('trials.afterRec', { b: progress.bestStreak }) : '',
                      })}
                </small>
              </span>
              {open && <RuneChips runes={trial.runes} />}
            </button>
          </li>
        </ol>
        {sel === 'trial' && !open ? (
          <section className="menu-card saga-detail">
            <h3>{t('trials.title')}</h3>
            <p className="saga-blurb">{t('trials.locked')}</p>
          </section>
        ) : (
          <div className="saga-detail-wrap">
            {sel === 'trial' && (
              <div className="trial-card">
                <span>{tx('trials.cardStreak', { n: <b>{progress.streak}</b> })}</span>
                <span>{tx('trials.cardBest', { n: <b>{progress.bestStreak}</b> })}</span>
              </div>
            )}
            <FoeDetail
              key={selected.id}
              foe={selected}
              locked={sel !== 'trial' && sel > progress.unlocked}
              wins={progress.wins[selected.id] ?? 0}
              onFight={() => onFight(selected)}
            />
          </div>
        )}
      </div>
      <button className="btn ghost" onClick={onBack}>
        {t('common.back')}
      </button>
    </div>
  );
}
