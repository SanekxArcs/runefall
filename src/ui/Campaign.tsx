import { useState } from 'react';
import { POWERS, PowerId } from '../engine/data';
import {
  CHAPTERS,
  CampaignProgress,
  Chapter,
  DAILY_FIGHTS,
  DailyProgress,
  Foe,
  SAGA,
  chapterDone,
  chapterOf,
  currentDaily,
  currentTrial,
  dailyFoes,
  dailyStreak,
  dailyWins,
  dateKey,
  isBoss,
  loadDaily,
  loadProgress,
  nextSagaFoe,
  sagaBeaten,
  sagaDone,
  trialsOpen,
} from '../engine/campaign';
import { type Cosmetic, rewardFor } from './cosmetics';
import { usePadHandler } from './gamepad';
import { LockIcon } from './icons';
import { isModalOpen } from './Modal';
import type { ArtId } from './sagaArt';
import { sfx } from './sound';
import { ArtCanvas } from './StoryScene';
import { BOWL_RUNES, type SceneId, chapterScenes, knownName, loadStory, sceneOpen, scenesOf } from './story';
import { type Key, dateLocale, tKey, tn } from '../i18n';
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

/** A saga foe's runes and purse weigh as much as the mind: the place on the ladder says how hard it is. */
const sagaLabel = ({ index: i }: Foe) => t(i < 4 ? 'str.novice' : i < 9 ? 'str.easy' : i < 17 ? 'str.normal' : i < 23 ? 'str.hard' : 'str.legend');

/** The small line above a foe's name on the intro screen. */
export function foeKicker(foe: Foe): string {
  if (foe.kind === 'saga') return t('kicker.saga', { c: chapterOf(foe).n, i: foe.index + 1, n: SAGA.length });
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
  onRead,
  head = true,
}: {
  foe: Foe;
  locked: boolean;
  wins: number;
  onFight: () => void;
  /** Saga foes with scenes to read again. */
  onRead?: () => void;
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
      {foe.mirror ? null : (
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
      )}
      {ft.note && <p className={`saga-note ${foe.kind === 'saga' ? 'edge' : ''}`}>{ft.note}</p>}
      <dl className="saga-facts">
        <dt>{t('saga.k.strength')}</dt>
        <dd>{foe.kind === 'saga' ? sagaLabel(foe) : strengthLabel(foe.strength)}</dd>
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
      {onRead && (
        <button className="btn ghost small saga-reread" onClick={onRead}>
          {t('saga.rereadFoe')}
        </button>
      )}
    </section>
  );
}

const CHAPTER_ART: ArtId[] = ['fjord', 'fair', 'pass', 'throne', 'thaw', 'roots'];

/** A look as a small token, shaped after what it changes: a table, a die, a bowl, a coin, a stone. */
function Prize({ look, got }: { look: Cosmetic; got: boolean }) {
  return (
    <span className={`prize ${look.kind} ${got ? 'got' : ''}`} role="img" aria-label={t(got ? 'saga.prizeGotAria' : 'saga.prizeAria', { name: look.name })} title={look.name}>
      <i style={{ background: look.swatch }} />
    </span>
  );
}

type ChapterState = 'done' | 'now' | 'open' | 'locked';

/** Chapters as the runes of the second bowl: each finished one gives its rune back. */
function ChapterRunes({ states, at, onPick }: { states: ChapterState[]; at: number; onPick: (n: number) => void }) {
  return (
    <nav className="bowl-name" aria-label={t('saga.chaptersAria')}>
      {states.map((st, i) => (
        <button
          key={i}
          className={`bowl-rune ${st} ${at === i + 1 ? 'on' : ''}`}
          aria-current={at === i + 1 ? 'true' : undefined}
          aria-label={t('saga.chapterAria', { n: i + 1, state: t(`saga.state.${st}` as Key) })}
          onClick={() => {
            if (at === i + 1) return;
            sfx.select();
            onPick(i + 1);
          }}
        >
          <span aria-hidden>{st === 'done' ? BOWL_RUNES[i] : st === 'locked' ? <LockIcon /> : i + 1}</span>
        </button>
      ))}
    </nav>
  );
}

/** A chapter ahead: a dim picture, a hint and what can be won there, no names. */
function LockedChapter({ chapter }: { chapter: Chapter }) {
  const looks = chapter.foes.map((f) => rewardFor(f.id)).filter((c): c is Cosmetic => !!c);
  return (
    <section className="menu-card chapter-locked">
      <p className="chapter-tease">{tKey(`chapter.${chapter.n}.tease`)}</p>
      <p className="muted">{t('saga.lockedText')}</p>
      <h4>{t('saga.lockedPrizes')}</h4>
      <div className="prize-row">
        {looks.map((c) => (
          <Prize key={c.id} look={c} got={false} />
        ))}
      </div>
    </section>
  );
}

export function Campaign({
  onFight,
  onRead,
  chapter,
}: {
  onFight: (foe: Foe) => void;
  /** Plays scenes again and comes back to chapter `n`. */
  onRead: (ids: SceneId[], n: number) => void;
  /** The chapter to open on, when coming back to it. */
  chapter?: number;
}) {
  const [progress] = useState<CampaignProgress>(loadProgress);
  const [story] = useState(loadStory);
  const [today] = useState(() => dateKey());
  const [daily] = useState<DailyProgress>(() => loadDaily(today));
  const next = nextSagaFoe(progress);
  const front = next ?? SAGA[SAGA.length - 1];
  const [at, setAt] = useState(() => chapter ?? chapterOf(front).n);
  const [sel, setSel] = useState<string>(() => (next ? next.id : 'trial'));
  const beaten = sagaBeaten(progress);
  const trial = currentTrial(progress);
  const open = trialsOpen(progress);
  const won = (f: Foe) => (progress.wins[f.id] ?? 0) > 0;
  const nextFoe = next ?? trial;

  const states = CHAPTERS.map((c): ChapterState => {
    if (c.foes[0].index > progress.unlocked) return 'locked';
    if (next && chapterOf(next).n === c.n) return 'now';
    return chapterDone(progress, c) ? 'done' : 'open';
  });
  const c = CHAPTERS[at - 1];
  const state = states[at - 1];
  const inChapter = c.foes.filter(won).length;
  const scenes = scenesOf(at);
  const readable = scenes.filter((id) => sceneOpen(id, progress, story));
  const unread = readable.filter((id) => !story.seen.includes(id));
  const pick = (n: number) => setAt(Math.max(1, Math.min(CHAPTERS.length, n)));
  usePadHandler(
    (b) => {
      if ((b !== 'lb' && b !== 'rb') || isModalOpen()) return false;
      sfx.select();
      pick(at + (b === 'rb' ? 1 : -1));
      return true;
    },
    [at],
  );

  return (
    <div className="screen saga">
      <h2 className="title-sm saga-head">{t('saga.title')}</h2>
      {/* the way back into the path stays on top (a new player has the first foe right here anyway) */}
      {beaten > 0 && (
        <button className="btn primary saga-next" onClick={() => onFight(nextFoe)}>
          <small>{t('saga.next')}</small>
          <b>{nextFoe.kind === 'trial' ? t('saga.nextTrial', { n: nextFoe.index + 1 }) : knownName(nextFoe, progress)}</b>
        </button>
      )}
      <div className="saga-cols">
        <div className="saga-main">
          <div className="saga-progress">
            <p className="muted saga-sub">{sagaDone(progress) && !next ? t('saga.done') : t('saga.beaten', { n: beaten, total: SAGA.length })}</p>
          </div>
          <ChapterRunes states={states} at={at} onPick={pick} />
          <section className={`chapter-head ${state}`} key={at} aria-labelledby="chapter-name">
            <ArtCanvas art={CHAPTER_ART[at - 1]} ground={0.56} />
            <div className="chapter-words">
              <small>
                {t('saga.chapter', { n: at })}
                {state === 'locked' ? '' : ` · ${t('saga.inChapter', { n: inChapter, total: c.foes.length })}`}
              </small>
              <h3 id="chapter-name">{state === 'locked' ? tn('saga.lockedFoes', c.foes.length) : tKey(`chapter.${at}.title`)}</h3>
              {state !== 'locked' && <p>{tKey(`chapter.${at}.lead`)}</p>}
            </div>
          </section>
          {state === 'locked' ? (
            <LockedChapter chapter={c} />
          ) : (
            <>
              {readable.length > 0 && (
                <button className={`btn chapter-story ${unread.length ? 'fresh' : ''}`} onClick={() => onRead(unread.length ? unread : readable, at)}>
                  <b>{t('saga.storyOf')}</b>
                  <small>{unread.length ? t('saga.unread') : t('saga.reread')}</small>
                </button>
              )}
              <ol className="saga-path">
                {c.foes.map((f) => {
                  const locked = f.index > progress.unlocked;
                  const done = won(f);
                  const on = sel === f.id;
                  const look = rewardFor(f.id);
                  const beats = chapterScenes(at);
                  const own = [...beats.before[f.id], ...beats.after[f.id]].filter((id) => /^[ab]-/.test(id) && sceneOpen(id, progress, story));
                  const passedBy = !done && !locked && f !== next && f.index < progress.unlocked;
                  return (
                    <li key={f.id} className={`${done ? 'won' : ''} ${f === next ? 'here' : ''}`}>
                      <button
                        className={`saga-step ${on ? 'on' : ''} ${locked ? 'locked' : ''} ${done ? 'won' : ''}`}
                        aria-expanded={on}
                        onClick={() => {
                          sfx.select();
                          setSel(on ? '' : f.id);
                          if (!on) showDetail();
                        }}
                      >
                        <span className="saga-num">{done ? 'ᛟ' : f.index + 1}</span>
                        <span className="saga-who">
                          <b>{locked ? '???' : knownName(f, progress)}</b>
                          <small>
                            {(passedBy || isBoss(f)) && <em>{t(passedBy ? 'saga.fresh' : 'saga.boss')}</em>}
                            {foeText(f).title}
                          </small>
                        </span>
                        {look && <Prize look={look} got={done} />}
                        {locked && (
                          <span className="saga-lock" role="img" aria-label={t('saga.lockAria')}>
                            <LockIcon />
                          </span>
                        )}
                      </button>
                      {on && (
                        <FoeDetail
                          foe={f}
                          locked={locked}
                          head={false}
                          wins={progress.wins[f.id] ?? 0}
                          onFight={() => onFight(f)}
                          onRead={own.length ? () => onRead(own, at) : undefined}
                        />
                      )}
                    </li>
                  );
                })}
              </ol>
            </>
          )}
        </div>
        <div className="saga-side">
          <DailyCard daily={daily} today={today} onFight={onFight} />
          <div className="saga-path">
            <button
              className={`saga-step trial ${sel === 'trial' ? 'on' : ''} ${open ? '' : 'locked'}`}
              aria-expanded={sel === 'trial'}
              onClick={() => {
                sfx.select();
                setSel(sel === 'trial' ? '' : 'trial');
                if (sel !== 'trial') showDetail();
              }}
            >
              <span className="saga-num">∞</span>
              <span className="saga-who">
                <b>{t('trials.title')}</b>
                <small>
                  {open
                    ? t('trials.streak', { s: progress.streak, b: progress.bestStreak })
                    : t('trials.after', { rec: progress.bestStreak ? t('trials.afterRec', { b: progress.bestStreak }) : '' })}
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
                  <p className="saga-blurb">{t('trials.locked')}</p>
                </section>
              ))}
          </div>
        </div>
      </div>
    </div>
  );
}
