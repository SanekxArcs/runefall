import { ReactNode, Suspense, lazy, useCallback, useEffect, useId, useLayoutEffect, useRef, useState } from 'react';
import { BOT_LEVELS, BOT_PROFILES, BotLevel, botDraft } from './engine/bot';
import {
  CampaignOutcome,
  DAILY_FIGHTS,
  Foe,
  SAGA,
  currentDaily,
  currentTrial,
  dailyStreak,
  dailyWins,
  foeGameOptions,
  loadDaily,
  loadProgress,
  recordForfeitFor,
  recordOutcome,
} from './engine/campaign';
import { Campaign, foeKicker, foeRewardLine } from './ui/Campaign';
import { FoeIntro } from './ui/FoeIntro';
import { rewardFor } from './ui/cosmetics';
import { Action, GameState, Seat, apply, newGame, redactFor } from './engine/engine';
import { CODE_LEN, Link, NetMsg, host, join, normalizeCode } from './net/net';
import { Coin, Draft, GameOver, Rules } from './ui/Screens';
import { usePadHandler } from './ui/gamepad';
import { Icon } from './ui/icons';
import { PadBar } from './ui/PadBar';
import { QrCode, Scanner } from './ui/Qr';
import { Settings } from './ui/Settings';
import { getSound, isMuted, onSound, setMuted, sfx } from './ui/sound';
import { recordForfeit, watchGame } from './ui/achievements';
import { ErrorBoundary } from './ui/ErrorBoundary';
import { Modal } from './ui/Modal';
import { isAppReloading } from './reload';
import { AchievementToasts, ImportFromLink, InstallButton, Progress } from './ui/Progress';
import { checkCosmeticUnlocks } from './ui/cosmetics';
import { LANGS, tIn } from './i18n';
import { t, useLang } from './i18n/react';
import { foeName, foeText } from './i18n/game';

// the 3D board pulls in three.js and the physics engine: load it only when a game starts
const Board = lazy(() => import('./ui/Board').then((m) => ({ default: m.Board })));

// 'saga' is the campaign screen, 'intro' a foe stepping up before a fight, 'campaign' a game
// against a saga, trial or daily foe
type Mode = 'menu' | 'local' | 'bot' | 'host' | 'guest' | 'saga' | 'intro' | 'campaign';

/** Label, in-game name and hint of a bot level, in the current language. */
const botInfo = (l: BotLevel) => ({ label: t(`bot.${l}.label`), name: t(`bot.${l}.name`), hint: t(`bot.${l}.hint`) });
const BOT_SEAT: Seat = 1;

/**
 * The scroll container of every screen. `screen` names what is shown: when it changes, the new
 * screen starts at the top instead of inheriting the previous one's scroll position.
 */
function Stage({ screen, children }: { screen: string; children: ReactNode }) {
  const ref = useRef<HTMLDivElement>(null);
  useLayoutEffect(() => {
    if (ref.current) ref.current.scrollTop = 0;
  }, [screen]);
  return (
    <div className="stage" ref={ref}>
      {children}
    </div>
  );
}

const load = (k: string, d: string) => {
  try {
    return localStorage.getItem(k) ?? d;
  } catch {
    return d;
  }
};
const save = (k: string, v: string) => {
  try {
    localStorage.setItem(k, v);
  } catch {
    /* ignore */
  }
};

function ConfirmLeave({ warning, onYes, onNo }: { warning: string; onYes: () => void; onNo: () => void }) {
  const titleId = useId();
  const stay = useRef<HTMLButtonElement>(null);
  // not autoFocus: the shared Modal must first see what had focus, to give it back on close
  useEffect(() => stay.current?.focus({ preventScroll: true }), []);
  usePadHandler(
    (b) => {
      if (b === 'b' || b === 'start') {
        onNo();
        return true;
      }
      return false;
    },
    [onNo],
  );
  return (
    <Modal onClose={onNo} labelledBy={titleId} cardClassName="modal-card confirm">
      <h3 id={titleId}>{t('confirm.title')}</h3>
      <p className="muted">{warning}</p>
      <div className="share-btns">
        <button className="btn primary" onClick={onYes}>
          {t('confirm.yes')}
        </button>
        <button className="btn ghost" ref={stay} onClick={onNo}>
          {t('confirm.stay')}
        </button>
      </div>
    </Modal>
  );
}

export default function App() {
  const lang = useLang();
  const [mode, setMode] = useState<Mode>('menu');
  const [game, setGame] = useState<GameState | null>(null);
  const gameRef = useRef<GameState | null>(null);
  const link = useRef<Link | null>(null);
  // bumped on every new online session and on leaving: late callbacks from an old link are ignored
  const session = useRef(0);
  const guestHere = useRef(false);
  /** The online opponent is gone (left or connection lost): leaving then is no forfeit. */
  const opponentGone = useRef(false);
  /** The running game was already counted as a forfeit (e.g. on pagehide). */
  const forfeited = useRef(false);
  const [ask, setAsk] = useState<null | (() => void)>(null);
  const [code, setCode] = useState('');
  const [net, setNet] = useState('');
  const [error, setError] = useState('');
  const [rules, setRules] = useState(false);
  const [muted, setMute] = useState(isMuted());
  useEffect(() => onSound(() => setMute(isMuted())), []);
  const [settings, setSettings] = useState(false);
  const [scan, setScan] = useState(false);
  const [copied, setCopied] = useState(false);
  // controller: Start opens the settings, Select the rules (and closes them again)
  usePadHandler(
    (b) => {
      if (b === 'start') {
        setRules(false);
        setSettings((v) => !v);
        return true;
      }
      if (b === 'select') {
        setSettings(false);
        setRules((v) => !v);
        return true;
      }
      return false;
    },
    [],
  );
  const [name1, setName1] = useState(() => load('rf-name1', t('player.1')));
  const [name2, setName2] = useState(() => load('rf-name2', t('player.2')));
  // untouched default names follow the language ("Гравець 1" <-> "Player 1")
  useEffect(() => {
    const swap = (key: 'player.1' | 'player.2') => (n: string) =>
      LANGS.some((l) => l !== lang && n === tIn(l, key)) ? t(key) : n;
    setName1(swap('player.1'));
    setName2(swap('player.2'));
  }, [lang]);
  const [joinCode, setJoinCode] = useState(() => normalizeCode(new URLSearchParams(location.search).get('join') ?? ''));

  useEffect(() => save('rf-name1', name1), [name1]);
  useEffect(() => save('rf-name2', name2), [name2]);
  const [botLevel, setBotLevel] = useState<BotLevel>(() => {
    const v = load('rf-bot', 'normal') as BotLevel;
    return BOT_LEVELS.includes(v) ? v : 'normal';
  });
  useEffect(() => save('rf-bot', botLevel), [botLevel]);

  const commit = useCallback((n: GameState) => {
    gameRef.current = n;
    setGame(n);
    if (link.current && modeRef.current === 'host') link.current.send({ k: 'state', state: redactFor(n, 1) });
  }, []);
  const modeRef = useRef(mode);
  modeRef.current = mode;

  const dispatch = useCallback(
    (a: Action) => {
      if (modeRef.current === 'guest') {
        link.current?.send({ k: 'action', action: { ...a, by: 1 } as Action });
        return;
      }
      const g = gameRef.current;
      if (!g) return;
      const n = apply(g, a);
      if (n !== g) commit(n);
    },
    [commit],
  );

  const leave = () => {
    // leaving a running game against someone counts as a loss (no-op outside one)
    forfeit();
    forfeited.current = false;
    opponentGone.current = false;
    session.current += 1;
    guestHere.current = false;
    setAsk(null);
    link.current?.close();
    link.current = null;
    gameRef.current = null;
    setGame(null);
    setNet('');
    setError('');
    setCode('');
    setMode('menu');
    history.replaceState(null, '', location.pathname);
  };

  const startLocal = () => {
    setMode('local');
    commit(newGame([name1 || t('player.1'), name2 || t('player.2')]));
  };

  const startBot = () => {
    setMode('bot');
    commit(newGame([name1 || t('player.1'), botInfo(botLevel).name]));
  };

  // ---------- Saga (campaign) ----------
  const [foe, setFoe] = useState<Foe | null>(null);
  /** What the last finished campaign game actually recorded (null while a game runs). */
  const [sagaResult, setSagaResult] = useState<null | (CampaignOutcome & { won: boolean })>(null);
  const startFoe = (f: Foe) => {
    setFoe(f);
    setSagaResult(null);
    setMode('campaign');
    commit(newGame([name1 || t('player.1'), foeName(f)], foeGameOptions(f)));
  };
  /** Every campaign, trial and daily fight starts with the foe's intro screen. */
  const showIntro = (f: Foe) => {
    gameRef.current = null;
    setGame(null);
    setFoe(f);
    setSagaResult(null);
    setMode('intro');
  };
  const backToSaga = () => {
    gameRef.current = null;
    setGame(null);
    setMode('saga');
  };
  // record each finished campaign game once (a rematch is a new game)
  const sagaRecorded = useRef(false);
  useEffect(() => {
    if (mode !== 'campaign' || !foe || !game) return;
    if (game.phase !== 'over') {
      sagaRecorded.current = false;
      setSagaResult(null);
      return;
    }
    if (sagaRecorded.current) return;
    sagaRecorded.current = true;
    const won = game.winner === 0;
    setSagaResult({ won, ...recordOutcome(foe, won) });
    // a saga win may open a table or dice skin; announce it (listeners live in AchievementToasts)
    checkCosmeticUnlocks();
  }, [mode, foe, game]);

  // the bot picks its runes as soon as the draft opens (again after a rematch)
  useEffect(() => {
    const vsBot = mode === 'bot' || (mode === 'campaign' && foe);
    if (!vsBot || game?.phase !== 'draft' || game.players[BOT_SEAT].draftDone) return;
    const powers = mode === 'campaign' && foe ? botDraft(foe.profile) : botDraft(botLevel);
    const timer = setTimeout(() => dispatch({ type: 'draft', by: BOT_SEAT, powers }), 500);
    return () => clearTimeout(timer);
  }, [mode, game, botLevel, foe, dispatch]);

  const startHost = () => {
    setMode('host');
    setError('');
    setNet(t('net.opening'));
    const my = ++session.current;
    const live = () => session.current === my;
    guestHere.current = false;
    link.current = host({
      onOpen: (c) => {
        if (!live()) return;
        setCode(c);
        setNet((s) => (s === t('net.opening') ? '' : s));
      },
      onGuest: (guestName) => {
        if (!live()) return;
        if (!guestHere.current) sfx.join();
        guestHere.current = true;
        opponentGone.current = false;
        const g = gameRef.current;
        if (!g) commit(newGame([name1 || t('player.1'), guestName || t('player.2')]));
        else {
          let n = g;
          try {
            n = apply(g, { type: 'rename', by: 1, name: String(guestName).slice(0, 18) });
          } catch {
            /* keep the old name */
          }
          commit(n);
        }
        setNet('');
      },
      onMsg: (m: NetMsg) => {
        if (!live() || m.k !== 'action') return;
        const g = gameRef.current;
        if (!g) return;
        let n = g;
        try {
          n = apply(g, { ...m.action, by: 1 } as Action);
        } catch (e) {
          console.warn('Rejected guest action', m.action, e);
        }
        if (n !== g) commit(n);
        else link.current?.send({ k: 'state', state: redactFor(g, 1) });
      },
      onGuestLeft: () => {
        if (!live()) return;
        if (guestHere.current) sfx.leave();
        guestHere.current = false;
        opponentGone.current = true;
        setNet(t('net.guestLeft'));
      },
      onError: (e) => live() && setError(e),
    });
  };

  const startJoin = (raw = joinCode) => {
    const c = normalizeCode(raw);
    if (c.length < CODE_LEN) return;
    setMode('guest');
    setError('');
    setNet(t('net.connecting'));
    const my = ++session.current;
    const live = () => session.current === my;
    let lost = false;
    link.current = join(c, name1 || t('player.guest'), {
      onOpen: () => {
        if (!live()) return;
        sfx.join();
        setNet('');
      },
      onStatus: (s) => live() && setNet(s),
      onMsg: (m) => {
        if (!live() || m.k !== 'state') return;
        const cur = gameRef.current;
        const s = m.state;
        // the host is clearly there: drop any stale "connection lost" note
        if (lost) sfx.join();
        lost = false;
        opponentGone.current = false;
        setNet('');
        // relay messages can arrive twice or out of order: only ever step forward. A rematch
        // continues the old game's seq (engine 'rematch'), so a new game is always newer too.
        if (cur && s.seq <= cur.seq) return;
        gameRef.current = s;
        setGame(s);
      },
      onClose: () => {
        if (!live()) return;
        if (!lost) sfx.leave();
        lost = true;
        opponentGone.current = true;
        setNet(t('net.hostLost'));
      },
      onError: (e) => live() && setError(e),
    });
  };

  const seat: Seat = mode === 'guest' ? 1 : 0;
  const local = mode === 'local';
  const canAct = useCallback((s: Seat) => (local ? true : s === seat), [local, seat]);

  /**
   * What leaving the running game right now costs, as the line for the confirmation; null when
   * it costs nothing (hotseat, no game yet, game over, online opponent already gone).
   */
  const forfeitCost = (): string | null => {
    const g = gameRef.current;
    if (!g || g.phase === 'over' || forfeited.current) return null;
    if (mode === 'campaign') {
      if (!foe) return null;
      const p = loadProgress();
      if (foe.kind === 'daily') return t('forfeit.daily');
      const streak = foe.kind === 'trial' && foe.index === p.streak ? p.streak : 0;
      return streak > 0 ? t('forfeit.streak', { n: streak }) : t('forfeit.loss');
    }
    if (mode === 'bot' || ((mode === 'host' || mode === 'guest') && !opponentGone.current)) return t('forfeit.stats');
    return null;
  };
  /** Counts leaving a running game as a loss: in stats and, in the campaign, against the foe (ends a trial streak). */
  const forfeit = () => {
    if (!forfeitCost()) return;
    forfeited.current = true;
    recordForfeit(gameRef.current, mode, seat, mode === 'bot' ? botLevel : undefined);
    if (mode === 'campaign' && foe) recordForfeitFor(foe);
  };
  // closing or reloading the tab mid-game is leaving too (best effort: pagehide is the last
  // reliable moment, and localStorage writes are synchronous). An automatic reload after a
  // deploy is not the player's choice and does not count.
  const latest = useRef({ forfeit, leave });
  latest.current = { forfeit, leave };
  useEffect(() => {
    const onHide = () => {
      if (!isAppReloading()) latest.current.forfeit();
    };
    // back from the browser's page cache after a forfeit: that game is over, return to the menu
    const onShow = (e: PageTransitionEvent) => {
      if (e.persisted && forfeited.current) latest.current.leave();
    };
    window.addEventListener('pagehide', onHide);
    window.addEventListener('pageshow', onShow);
    return () => {
      window.removeEventListener('pagehide', onHide);
      window.removeEventListener('pageshow', onShow);
    };
  }, []);

  // stats and achievements: follows every state change, records a finished game once
  const [progress, setProgress] = useState(false);
  useEffect(() => watchGame(game, mode, seat, botLevel), [game, mode, seat, botLevel]);

  const toolbar = (
    <div className="toolbar">
      <button className="icon-btn" title={t('toolbar.rules')} aria-label={t('toolbar.rules')} onClick={() => setRules(true)}>
        <Icon name="rules" />
      </button>
      <button className="icon-btn" title={t('toolbar.settings')} aria-label={t('toolbar.settings')} onClick={() => setSettings(true)}>
        <Icon name="settings" />
      </button>
      <button
        className="icon-btn"
        title={muted ? t('toolbar.soundOn') : t('toolbar.soundOff')}
        aria-label={muted ? t('toolbar.soundOn') : t('toolbar.soundOff')}
        onClick={() => {
          const s = getSound();
          // unmuting restores exactly what effects and music were set to before
          if (muted) setMuted(false);
          else if (s.sfx || s.music) setMuted(true);
        }}
      >
        <Icon name={muted ? 'speakerOff' : 'speaker'} />
      </button>
      {mode !== 'menu' && (
        <button className="icon-btn" title={t('common.toMenu')} aria-label={t('common.toMenu')} onClick={() => confirmLeave(leave)}>
          <Icon name="exit" />
        </button>
      )}
    </div>
  );
  /** Runs `then` right away outside a game, otherwise after the player confirms in a modal. */
  const confirmLeave = (then: () => void) => {
    if (!game || game.phase === 'over') then();
    else setAsk(() => then);
  };

  // which screen is shown, for the scroll reset: the in-game phases (roll, pick, ...) are one screen
  const phase = game?.phase;
  const screen = `${mode}:${!game ? 'none' : phase === 'draft' || phase === 'coin' || phase === 'over' ? phase : 'board'}`;

  let body: ReactNode;
  if (mode === 'menu') {
    body = (
      <div className="screen menu">
        <div className="logo">
          <div className="logo-runes">ᚱ ᚢ ᚾ ᛖ ᚠ ᚨ ᛚ ᛚ</div>
          <h1>Runefall</h1>
          <div className="logo-sub">{t('menu.tagline')}</div>
        </div>
        <div className="menu-cols">
          <section className="menu-card">
            <h3>{t('menu.local.title')}</h3>
            <label>
              {t('player.1')} <input value={name1} maxLength={18} onChange={(e) => setName1(e.target.value)} />
            </label>
            <label>
              {t('player.2')} <input value={name2} maxLength={18} onChange={(e) => setName2(e.target.value)} />
            </label>
            <button className="btn primary big" onClick={startLocal}>
              {t('menu.local.play')}
            </button>
          </section>
          <section className="menu-card">
            <h3>{t('menu.bot.title')}</h3>
            <label>
              {t('menu.yourName')} <input value={name1} maxLength={18} onChange={(e) => setName1(e.target.value)} />
            </label>
            <div className="level-pick" role="radiogroup" aria-label={t('menu.difficulty')}>
              {BOT_LEVELS.map((l) => (
                <button
                  key={l}
                  role="radio"
                  aria-checked={botLevel === l}
                  className={`btn small ${botLevel === l ? 'on' : 'ghost'}`}
                  onClick={() => {
                    sfx.select();
                    setBotLevel(l);
                  }}
                >
                  {botInfo(l).label}
                </button>
              ))}
            </div>
            <p className="level-hint">{botInfo(botLevel).hint}</p>
            <button className="btn primary big" onClick={startBot}>
              {t('menu.bot.play')}
            </button>
          </section>
          <section className="menu-card">
            <h3>{t('menu.saga.title')}</h3>
            <p className="level-hint">{t('menu.saga.hint')}</p>
            <button className="btn primary big" onClick={() => setMode('saga')}>
              {t('menu.saga.open')}
            </button>
          </section>
          <section className="menu-card">
            <h3>{t('menu.net.title')}</h3>
            <label>
              {t('menu.yourName')} <input value={name1} maxLength={18} onChange={(e) => setName1(e.target.value)} />
            </label>
            <button className="btn primary" onClick={startHost}>
              {t('menu.net.host')}
            </button>
            <div className="or">{t('menu.or')}</div>
            <div className="join-row">
              <input
                className="code-input"
                placeholder={t('menu.codePlaceholder')}
                value={joinCode}
                inputMode="numeric"
                autoComplete="off"
                maxLength={8}
                onChange={(e) => setJoinCode(normalizeCode(e.target.value).slice(0, CODE_LEN))}
                onKeyDown={(e) => e.key === 'Enter' && startJoin()}
              />
              <button className="btn" onClick={() => startJoin()} disabled={normalizeCode(joinCode).length < CODE_LEN}>
                {t('menu.join')}
              </button>
            </div>
            <button className="btn ghost scan-btn" onClick={() => setScan(true)}>
              <Icon name="camera" className="btn-ico" /> {t('menu.scan')}
            </button>
          </section>
        </div>
        <button className="btn ghost" onClick={() => setRules(true)}>
          <Icon name="rules" className="btn-ico" /> {t('menu.rules')}
        </button>
        <button className="btn ghost" onClick={() => setProgress(true)}>
          {t('menu.progress')}
        </button>
        <InstallButton />
      </div>
    );
  } else if (mode === 'saga') {
    body = <Campaign onFight={showIntro} onBack={leave} />;
  } else if (mode === 'intro' && foe) {
    body = <FoeIntro key={foe.id} foe={foe} kicker={foeKicker(foe)} reward={foeRewardLine(foe)} onFight={() => startFoe(foe)} onBack={backToSaga} />;
  } else if (!game) {
    const url = `${location.origin}${location.pathname}?join=${code}`;
    body = (
      <div className="screen lobby">
        {mode === 'host' ? (
          code ? (
            <>
              <h2>{t('lobby.ready')}</h2>
              <div className="lobby-share">
                <QrCode text={url} />
                <div className="lobby-code">
                  <div className="big-code">{code}</div>
                  <p className="muted">{t('lobby.instructions')}</p>
                  <div className="share-btns">
                    <button
                      className="btn small"
                      onClick={() => {
                        void navigator.clipboard?.writeText(url);
                        setCopied(true);
                        setTimeout(() => setCopied(false), 1800);
                      }}
                    >
                      {copied ? t('lobby.copied') : t('lobby.copy')}
                    </button>
                    {'share' in navigator && (
                      <button className="btn small" onClick={() => void navigator.share({ title: 'Runefall', text: t('lobby.shareText'), url }).catch(() => undefined)}>
                        {t('lobby.send')}
                      </button>
                    )}
                  </div>
                </div>
              </div>
              <p className="waiting">{t('lobby.waiting')}</p>
            </>
          ) : (
            <p className="waiting">{net || t('net.opening')}</p>
          )
        ) : (
          !error && <p className="waiting">{net || t('lobby.waitHost')}</p>
        )}
        {error && <p className="error">{error}</p>}
        <button className="btn ghost" onClick={leave}>
          {t('common.back')}
        </button>
      </div>
    );
  } else if (game.phase === 'draft') {
    const draftSeat: Seat | null = local
      ? game.players[0].draftDone
        ? 1
        : 0
      : game.players[seat].draftDone
        ? null
        : seat;
    body = <Draft state={game} seat={draftSeat} local={local} onDone={(s, powers) => dispatch({ type: 'draft', by: s, powers })} />;
  } else if (game.phase === 'coin') {
    body = <Coin key={game.seq} state={game} onDone={mode === 'guest' ? undefined : () => dispatch({ type: 'coinDone', by: 0 })} />;
  } else if (game.phase === 'over') {
    const rematch = () => dispatch({ type: 'rematch', by: seat });
    if (mode === 'campaign' && foe) {
      const r = sagaResult;
      const won = r ? r.won : game.winner === 0;
      if (foe.kind === 'saga') {
        // after a win: straight on to the next foe's intro, if the ladder goes on
        const after = r?.after ?? loadProgress();
        const next = won && SAGA[foe.index + 1] && after.unlocked > foe.index ? SAGA[foe.index + 1] : null;
        const prize = rewardFor(foe.id);
        const firstWin = !!r && r.won && !(r.before.wins[foe.id] ?? 0);
        const note = !won ? undefined : prize && firstWin ? t('over.reward', { name: prize.name }) : t('over.trophy', { name: foeText(foe).reward });
        body = next ? (
          <GameOver
            state={game}
            bottom={seat}
            local={false}
            onRematch={() => showIntro(next)}
            rematchLabel={t('over.next', { name: foeName(next) })}
            rematchMain
            onMenu={leave}
            onSaga={backToSaga}
            sagaLabel={t('over.toSaga')}
            note={note}
          />
        ) : (
          <GameOver
            state={game}
            bottom={seat}
            local={false}
            onRematch={rematch}
            onMenu={leave}
            onSaga={backToSaga}
            sagaLabel={won ? t('over.onSaga') : t('over.toSaga')}
            note={note}
          />
        );
      } else if (foe.kind === 'daily') {
        // daily: each slot is fought once; go on to the next one or back to the Saga
        const d = r?.daily;
        const counted = !!d && d.after !== d.before;
        const today = loadDaily();
        const next = currentDaily(today);
        let note: string;
        if (!counted) note = t('over.dailyNotCounted');
        else {
          const streak = dailyStreak(d.after, d.after.date);
          const newDay = d.after.streak !== d.before.streak || d.after.lastWin !== d.before.lastWin;
          note = t('over.dailyToday', {
            wins: dailyWins(d.after),
            fought: d.after.results.length,
            extra: newDay ? t('over.dailyDayCounted') : '',
            streak,
          });
        }
        body = (
          <GameOver
            state={game}
            bottom={seat}
            local={false}
            onRematch={next ? () => showIntro(next) : backToSaga}
            rematchLabel={next ? t('over.dailyNext', { i: next.index + 1, n: DAILY_FIGHTS }) : t('over.toSaga')}
            rematchMain
            onMenu={leave}
            onSaga={next ? backToSaga : undefined}
            sagaLabel={t('over.toSaga')}
            note={note}
          />
        );
      } else {
        // trials: no rematch of the same foe. A win moves on to the next generated foe, a loss
        // starts a new run. The note says what was actually recorded.
        const after = r?.after ?? loadProgress();
        const counted = !!r && foe.index === r.before.streak;
        let note: string | undefined;
        if (counted && won)
          note = t('over.trialStreak', { n: after.streak, rec: after.streak > r.before.bestStreak ? t('over.trialNewRecord') : '' });
        else if (counted && r.before.streak > 0) note = t('over.trialBroken', { n: r.before.streak, best: after.bestStreak });
        else if (counted) note = t('over.trialRecord', { best: after.bestStreak });
        body = (
          <GameOver
            state={game}
            bottom={seat}
            local={false}
            onRematch={() => showIntro(currentTrial(loadProgress()))}
            rematchLabel={won ? t('over.trialNext') : t('over.trialNew')}
            rematchMain
            onMenu={leave}
            onSaga={backToSaga}
            sagaLabel={t('over.toSaga')}
            note={note}
          />
        );
      }
    } else
      body = <GameOver state={game} bottom={seat} local={local} onRematch={rematch} onMenu={leave} />;
  } else {
    body = (
      <Board
        state={game}
        bottom={seat}
        canAct={canAct}
        dispatch={dispatch}
        local={local}
        netNote={net || error}
        bot={
          mode === 'bot'
            ? { seat: BOT_SEAT, profile: BOT_PROFILES[botLevel] }
            : mode === 'campaign' && foe
              ? { seat: BOT_SEAT, profile: foe.profile }
              : undefined
        }
      />
    );
  }

  return (
    <>
      <div className="backdrop" />
      <Stage screen={screen}>
        {/* a failed screen (e.g. the 3D chunk gone after a deploy) shows a reload button, not a blank page */}
        <ErrorBoundary key={mode}>
          <Suspense fallback={<p className="waiting">{t('common.loading')}</p>}>{body}</Suspense>
        </ErrorBoundary>
        {toolbar}
        {rules && <Rules onClose={() => setRules(false)} />}
        {progress && <Progress onClose={() => setProgress(false)} />}
        <AchievementToasts />
        <ImportFromLink />
        {settings && (
          <Settings
            onClose={() => setSettings(false)}
            onLeave={
              mode === 'menu'
                ? undefined
                : () =>
                    confirmLeave(() => {
                      setSettings(false);
                      leave();
                    })
            }
          />
        )}
        {ask && (
          <ConfirmLeave
            warning={forfeitCost() ?? t('confirm.default')}
            onYes={() => {
              const f = ask;
              setAsk(null);
              f();
            }}
            onNo={() => setAsk(null)}
          />
        )}
        <PadBar />
        {scan && (
          <Scanner
            onClose={() => setScan(false)}
            onCode={(c) => {
              setScan(false);
              setJoinCode(c);
              sfx.select();
              startJoin(c);
            }}
          />
        )}
      </Stage>
    </>
  );
}
