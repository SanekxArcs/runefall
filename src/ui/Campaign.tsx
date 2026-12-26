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

/** After a pick, bring the opened foe (its row and card) into view. */
const showDetail = () =>
  requestAnimationFrame(() => {
    document.querySelector('.saga-step.on')?.scrollIntoView({ behavior: 'smooth', block: 'start' });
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
      {(streak > 0 || daily.bestStreak > 0) && (
        <p className="daily-streak">
          <span title={t('daily.rule')}>{tx('daily.streak', { s: <b>{streak}</b>, b: <b>{daily.bestStreak}</b> })}</span>
        </p>
      )}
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
                  <span className="daily-state">
                    {t(state === 'won' ? 'daily.won' : state === 'lost' ? 'daily.lost' : state === 'next' ? 'daily.next' : 'daily.after')} ·{' '}
                  </span>
                  {strengthLabel(f.strength)}
                </small>
              </span>
              <RuneChips runes={f.runes} />
            </li>
          );
        })}
      </ol>
      {next ? (
        <button className="btn daily-go" onClick={() => onFight(next)}>
          {t('daily.fight')}
        </button>
      ) : (
        <p className="daily-done">{t('daily.done', { w: wins, n: DAILY_FIGHTS })}</p>
      )}
    </section>
  );
}

function FoeDetail({
  foe,
  locked,
  wins,
  onFight,
  head = true,
}: {
  foe: Foe;
  locked: boolean;
  wins: number;
  onFight: () => void;
  /** Name and title on top; off when the row right above already shows them. */
  head?: boolean;
}) {
  const ft = foeText(foe);
  const cosmetic = foe.kind === 'saga' ? rewardFor(foe.id) : undefined;
  return (
    <section className={`menu-card saga-detail ${head ? '' : 'no-head'}`} aria-live="polite">
      {head && (
        <>
          <h3>{locked ? '???' : ft.name}</h3>
          <div className="saga-title">{ft.title}</div>
        </>
      )}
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
      {ft.note && <p className="saga-note">{ft.note}</p>}
      <dl className="saga-facts">
        <dt>{t('saga.k.strength')}</dt>
        <dd>{strengthLabel(foe.strength)}</dd>
        <dt>{t('saga.k.hp')}</dt>
        <dd>{t('saga.hpVal', { a: foe.hp[0], b: foe.hp[1] })}</dd>
        {cosmetic && (
          <>
            <dt>{t('saga.k.prize')}</dt>
            <dd className={wins > 0 ? 'got' : ''}>{t(wins > 0 ? 'saga.prizeValGot' : 'saga.prizeVal', { name: cosmetic.name })}</dd>
          </>
        )}
        {foe.kind === 'saga' && (
          <>
            <dt>{t('saga.k.trophy')}</dt>
            <dd>{ft.reward}</dd>
          </>
        )}
        {wins > 0 && (
          <>
            <dt>{t('saga.k.wins')}</dt>
            <dd>{wins}</dd>
          </>
        )}
      </dl>
      <button className="btn primary big" disabled={locked} onClick={onFight}>
        {locked ? t('saga.locked') : t('saga.fight')}
      </button>
    </section>
  );
}

export function Campaign({ onFight }: { onFight: (foe: Foe) => void }) {
  const [progress] = useState<CampaignProgress>(loadProgress);
  const [today] = useState(() => dateKey());
  const [daily] = useState<DailyProgress>(() => loadDaily(today));
  const [sel, setSel] = useState<number | 'trial'>(() => progress.unlocked);
  const beaten = sagaBeaten(progress);
  const trial = currentTrial(progress);
  const open = trialsOpen(progress);
  const nextFoe = sagaDone(progress) ? trial : SAGA[progress.unlocked];

  return (
    <div className="screen saga">
      <h2 className="title-sm saga-head">{t('saga.title')}</h2>
      {/* the path is long: the way back into it stays on top (a new player has the first foe right here anyway) */}
      {beaten > 0 && (
        <button className="btn primary saga-next" onClick={() => onFight(nextFoe)}>
          <small>{t('saga.next')}</small>
          <b>{nextFoe.kind === 'trial' ? t('saga.nextTrial', { n: nextFoe.index + 1 }) : foeName(nextFoe)}</b>
        </button>
      )}
      {/* a new player starts on the Saga's first foe; the daily card waits below the path */}
      {beaten > 0 && <DailyCard daily={daily} today={today} onFight={onFight} />}
      <div className="saga-progress">
        <p className="muted saga-sub">
          {sagaDone(progress) ? t('saga.done') : t('saga.beaten', { n: beaten, total: SAGA.length })}
        </p>
        {beaten > 0 && (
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
        )}
      </div>
      <ol className="saga-path">
        {SAGA.map((f, i) => {
          const locked = i > progress.unlocked;
          const won = (progress.wins[f.id] ?? 0) > 0;
          return (
            <li key={f.id}>
              <button
                className={`saga-step ${sel === i ? 'on' : ''} ${locked ? 'locked' : ''} ${won ? 'won' : ''}`}
                aria-expanded={sel === i}
                onClick={() => {
                  if (sel === i) return;
                  sfx.select();
                  setSel(i);
                  showDetail();
                }}
              >
                <span className="saga-num">{won ? 'ᛟ' : i + 1}</span>
                <span className="saga-who">
                  <b>{locked ? '???' : foeName(f)}</b>
                  <small>{foeText(f).title}</small>
                </span>
                {locked ? (
                  <span className="saga-lock" role="img" aria-label={t('saga.lockAria')}>
                    <LockIcon />
                  </span>
                ) : sel === i ? null : (
                  <RuneChips runes={f.runes} />
                )}
              </button>
              {sel === i && (
                <FoeDetail key={f.id} foe={f} locked={locked} head={false} wins={progress.wins[f.id] ?? 0} onFight={() => onFight(f)} />
              )}
            </li>
          );
        })}
        <li>
          <button
            className={`saga-step trial ${sel === 'trial' ? 'on' : ''} ${open ? '' : 'locked'}`}
            aria-expanded={sel === 'trial'}
            onClick={() => {
              if (sel === 'trial') return;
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
            {open ? (
              <RuneChips runes={trial.runes} />
            ) : (
              <span className="saga-lock" role="img" aria-label={t('saga.lockAria')}>
                <LockIcon />
              </span>
            )}
          </button>
          {sel === 'trial' &&
            (open ? (
              <div className="saga-detail-wrap">
                <div className="trial-card">
                  <span>{tx('trials.cardStreak', { n: <b>{progress.streak}</b> })}</span>
                  <span>{tx('trials.cardBest', { n: <b>{progress.bestStreak}</b> })}</span>
                </div>
                <FoeDetail key={trial.id} foe={trial} locked={false} wins={progress.wins[trial.id] ?? 0} onFight={() => onFight(trial)} />
              </div>
            ) : (
              <section className="menu-card saga-detail">
                <h3>{t('trials.title')}</h3>
                <p className="saga-blurb">{t('trials.locked')}</p>
              </section>
            ))}
        </li>
      </ol>
      {beaten === 0 && <DailyCard daily={daily} today={today} onFight={onFight} />}
    </div>
  );
}
