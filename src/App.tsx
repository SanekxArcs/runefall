import { ReactNode, Suspense, lazy, useCallback, useEffect, useRef, useState } from 'react';
import { BOT_LEVELS, BOT_PROFILES, BotLevel, botDraft } from './engine/bot';
import { Foe, recordAndSave } from './engine/campaign';
import { Campaign } from './ui/Campaign';
import { Action, GameState, Seat, apply, newGame, redactFor } from './engine/engine';
import { CODE_LEN, Link, NetMsg, host, join, normalizeCode } from './net/net';
import { Coin, Draft, GameOver, Rules } from './ui/Screens';
import { usePadHandler } from './ui/gamepad';
import { Icon } from './ui/icons';
import { PadBar } from './ui/PadBar';
import { QrCode, Scanner } from './ui/Qr';
import { Settings } from './ui/Settings';
import { getSound, isMuted, onSound, setMuted, sfx } from './ui/sound';
import { watchGame } from './ui/achievements';
import { AchievementToasts, InstallButton, Progress } from './ui/Progress';

// the 3D board pulls in three.js and the physics engine: load it only when a game starts
const Board = lazy(() => import('./ui/Board').then((m) => ({ default: m.Board })));

// 'saga' is the campaign screen, 'campaign' a game against one of its foes
type Mode = 'menu' | 'local' | 'bot' | 'host' | 'guest' | 'saga' | 'campaign';

const BOT_INFO: Record<BotLevel, { label: string; name: string; hint: string }> = {
  easy: { label: 'Легкий', name: 'Юнга', hint: 'Кидає навмання, руни майже не кличе' },
  normal: { label: 'Звичайний', name: 'Воїн', hint: 'Тримає добрі кубики і бʼє рунами' },
  hard: { label: 'Важкий', name: 'Ярл', hint: 'Прораховує раунд наперед і читає твої руни' },
};
const BOT_SEAT: Seat = 1;

function Stage({ children }: { children: ReactNode }) {
  return <div className="stage">{children}</div>;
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

function ConfirmLeave({ onYes, onNo }: { onYes: () => void; onNo: () => void }) {
  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== 'Escape') return;
      // keep Esc from also closing whatever is underneath (e.g. the settings)
      e.stopImmediatePropagation();
      e.preventDefault();
      onNo();
    };
    window.addEventListener('keydown', onKey, true);
    return () => window.removeEventListener('keydown', onKey, true);
  }, [onNo]);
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
    <div className="modal" onClick={onNo}>
      <div
        className="modal-card confirm"
        style={{ maxWidth: 380, textAlign: 'center' }}
        role="dialog"
        aria-modal="true"
        aria-labelledby="confirm-leave-title"
        onClick={(e) => e.stopPropagation()}
      >
        <h3 id="confirm-leave-title">Вийти з гри?</h3>
        <p className="muted">Поточний двобій буде перервано.</p>
        <div className="share-btns">
          <button className="btn primary" onClick={onYes}>
            Вийти
          </button>
          <button className="btn ghost" autoFocus onClick={onNo}>
            Лишитись
          </button>
        </div>
      </div>
    </div>
  );
}

export default function App() {
  const [mode, setMode] = useState<Mode>('menu');
  const [game, setGame] = useState<GameState | null>(null);
  const gameRef = useRef<GameState | null>(null);
  const link = useRef<Link | null>(null);
  // bumped on every new online session and on leaving: late callbacks from an old link are ignored
  const session = useRef(0);
  const guestHere = useRef(false);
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
  const [name1, setName1] = useState(load('rf-name1', 'Гравець 1'));
  const [name2, setName2] = useState(load('rf-name2', 'Гравець 2'));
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
    commit(newGame([name1 || 'Гравець 1', name2 || 'Гравець 2']));
  };

  const startBot = () => {
    setMode('bot');
    commit(newGame([name1 || 'Гравець 1', BOT_INFO[botLevel].name]));
  };

  // ---------- Saga (campaign) ----------
  const [foe, setFoe] = useState<Foe | null>(null);
  const [sagaNote, setSagaNote] = useState('');
  const startFoe = (f: Foe) => {
    setFoe(f);
    setSagaNote('');
    setMode('campaign');
    commit(newGame([name1 || 'Гравець 1', f.name], { hp: f.hp }));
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
      return;
    }
    if (sagaRecorded.current) return;
    sagaRecorded.current = true;
    const won = game.winner === 0;
    recordAndSave(foe, won);
    setSagaNote(won ? (foe.kind === 'saga' ? `Трофей: ${foe.reward}` : `Серія: ${foe.index + 1}`) : '');
  }, [mode, foe, game]);

  // the bot picks its runes as soon as the draft opens (again after a rematch)
  useEffect(() => {
    const vsBot = mode === 'bot' || (mode === 'campaign' && foe);
    if (!vsBot || game?.phase !== 'draft' || game.players[BOT_SEAT].draftDone) return;
    const powers = mode === 'campaign' && foe ? botDraft(foe.profile) : botDraft(botLevel);
    const t = setTimeout(() => dispatch({ type: 'draft', by: BOT_SEAT, powers }), 500);
    return () => clearTimeout(t);
  }, [mode, game, botLevel, foe, dispatch]);

  const startHost = () => {
    setMode('host');
    setError('');
    setNet('Відкриваю кімнату…');
    const my = ++session.current;
    const live = () => session.current === my;
    guestHere.current = false;
    link.current = host({
      onOpen: (c) => {
        if (!live()) return;
        setCode(c);
        setNet((t) => (t === 'Відкриваю кімнату…' ? '' : t));
      },
      onGuest: (guestName) => {
        if (!live()) return;
        if (!guestHere.current) sfx.join();
        guestHere.current = true;
        const g = gameRef.current;
        if (!g) commit(newGame([name1 || 'Гравець 1', guestName || 'Гравець 2']));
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
        setNet('Суперник відключився. Чекаю, поки повернеться з тим самим кодом…');
      },
      onError: (e) => live() && setError(e),
    });
  };

  const startJoin = (raw = joinCode) => {
    const c = normalizeCode(raw);
    if (c.length < CODE_LEN) return;
    setMode('guest');
    setError('');
    setNet('Підключаюсь…');
    const my = ++session.current;
    const live = () => session.current === my;
    let lost = false;
    link.current = join(c, name1 || 'Гість', {
      onOpen: () => {
        if (!live()) return;
        sfx.join();
        setNet('');
      },
      onStatus: (t) => live() && setNet(t),
      onMsg: (m) => {
        if (!live() || m.k !== 'state') return;
        const cur = gameRef.current;
        const s = m.state;
        // relay messages can arrive twice or out of order: never step back to an older state,
        // unless the old game is finished and the host started a fresh one
        const fresh = s.phase === 'draft' && s.round === 1;
        if (cur && s.seq < cur.seq && !(cur.phase === 'over' && fresh)) return;
        gameRef.current = s;
        setGame(s);
        // the host is clearly there: drop any stale "connection lost" note
        if (lost) sfx.join();
        lost = false;
        setNet('');
      },
      onClose: () => {
        if (!live()) return;
        if (!lost) sfx.leave();
        lost = true;
        setNet('Звʼязок з господарем втрачено.');
      },
      onError: (e) => live() && setError(e),
    });
  };

  const seat: Seat = mode === 'guest' ? 1 : 0;
  const local = mode === 'local';
  const canAct = useCallback((s: Seat) => (local ? true : s === seat), [local, seat]);

  // stats and achievements: follows every state change, records a finished game once
  const [progress, setProgress] = useState(false);
  useEffect(() => watchGame(game, mode, seat, botLevel), [game, mode, seat, botLevel]);

  const toolbar = (
    <div className="toolbar">
      <button className="icon-btn" title="Правила" aria-label="Правила" onClick={() => setRules(true)}>
        <Icon name="rules" />
      </button>
      <button className="icon-btn" title="Налаштування" aria-label="Налаштування" onClick={() => setSettings(true)}>
        <Icon name="settings" />
      </button>
      <button
        className="icon-btn"
        title={muted ? 'Увімкнути звук' : 'Вимкнути звук'}
        aria-label={muted ? 'Увімкнути звук' : 'Вимкнути звук'}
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
        <button className="icon-btn" title="У меню" aria-label="У меню" onClick={() => confirmLeave(leave)}>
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

  let body: ReactNode;
  if (mode === 'menu') {
    body = (
      <div className="screen menu">
        <div className="logo">
          <div className="logo-runes">ᚱ ᚢ ᚾ ᛖ ᚠ ᚨ ᛚ ᛚ</div>
          <h1>Runefall</h1>
          <div className="logo-sub">кістки · руни · двобій на двох</div>
        </div>
        <div className="menu-cols">
          <section className="menu-card">
            <h3>На одному екрані</h3>
            <label>
              Гравець 1 <input value={name1} maxLength={18} onChange={(e) => setName1(e.target.value)} />
            </label>
            <label>
              Гравець 2 <input value={name2} maxLength={18} onChange={(e) => setName2(e.target.value)} />
            </label>
            <button className="btn primary big" onClick={startLocal}>
              Грати удвох тут
            </button>
          </section>
          <section className="menu-card">
            <h3>Проти бота</h3>
            <label>
              Твоє імʼя <input value={name1} maxLength={18} onChange={(e) => setName1(e.target.value)} />
            </label>
            <div className="level-pick" role="radiogroup" aria-label="Складність">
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
                  {BOT_INFO[l].label}
                </button>
              ))}
            </div>
            <p className="level-hint">{BOT_INFO[botLevel].hint}</p>
            <button className="btn primary big" onClick={startBot}>
              Грати з ботом
            </button>
          </section>
          <section className="menu-card">
            <h3>Сага</h3>
            <p className="level-hint">Тринадцять суперників, кожен сильніший за попереднього. Далі: нескінченні Випробування.</p>
            <button className="btn primary big" onClick={() => setMode('saga')}>
              Відкрити Сагу
            </button>
          </section>
          <section className="menu-card">
            <h3>Через мережу</h3>
            <label>
              Твоє імʼя <input value={name1} maxLength={18} onChange={(e) => setName1(e.target.value)} />
            </label>
            <button className="btn primary" onClick={startHost}>
              Створити кімнату
            </button>
            <div className="or">або</div>
            <div className="join-row">
              <input
                className="code-input"
                placeholder="КОД"
                value={joinCode}
                inputMode="numeric"
                autoComplete="off"
                maxLength={8}
                onChange={(e) => setJoinCode(normalizeCode(e.target.value).slice(0, CODE_LEN))}
                onKeyDown={(e) => e.key === 'Enter' && startJoin()}
              />
              <button className="btn" onClick={() => startJoin()} disabled={normalizeCode(joinCode).length < CODE_LEN}>
                Приєднатись
              </button>
            </div>
            <button className="btn ghost scan-btn" onClick={() => setScan(true)}>
              <Icon name="camera" className="btn-ico" /> Сканувати QR-код
            </button>
          </section>
        </div>
        <button className="btn ghost" onClick={() => setRules(true)}>
          <Icon name="rules" className="btn-ico" /> Правила гри
        </button>
        <button className="btn ghost" onClick={() => setProgress(true)}>
          Досягнення і статистика
        </button>
        <InstallButton />
      </div>
    );
  } else if (mode === 'saga') {
    body = <Campaign onFight={startFoe} onBack={leave} />;
  } else if (!game) {
    const url = `${location.origin}${location.pathname}?join=${code}`;
    body = (
      <div className="screen lobby">
        {mode === 'host' ? (
          code ? (
            <>
              <h2>Кімната готова</h2>
              <div className="lobby-share">
                <QrCode text={url} />
                <div className="lobby-code">
                  <div className="big-code">{code}</div>
                  <p className="muted">Хай суперник наведе камеру на QR-код або введе цей код у меню «Через мережу».</p>
                  <div className="share-btns">
                    <button
                      className="btn small"
                      onClick={() => {
                        void navigator.clipboard?.writeText(url);
                        setCopied(true);
                        setTimeout(() => setCopied(false), 1800);
                      }}
                    >
                      {copied ? 'Скопійовано' : 'Копіювати посилання'}
                    </button>
                    {'share' in navigator && (
                      <button className="btn small" onClick={() => void navigator.share({ title: 'Runefall', text: 'Заходь на двобій!', url }).catch(() => undefined)}>
                        Надіслати
                      </button>
                    )}
                  </div>
                </div>
              </div>
              <p className="waiting">Чекаю на суперника…</p>
            </>
          ) : (
            <p className="waiting">{net || 'Відкриваю кімнату…'}</p>
          )
        ) : (
          !error && <p className="waiting">{net || 'Чекаю на гру від господаря…'}</p>
        )}
        {error && <p className="error">{error}</p>}
        <button className="btn ghost" onClick={leave}>
          Назад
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
    body = (
      <GameOver
        state={game}
        bottom={seat}
        local={local}
        onRematch={() => dispatch({ type: 'rematch', by: seat })}
        onMenu={leave}
        onSaga={mode === 'campaign' ? backToSaga : undefined}
        note={mode === 'campaign' ? sagaNote : undefined}
      />
    );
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
      <Stage>
        <Suspense fallback={<p className="waiting">Завантаження…</p>}>{body}</Suspense>
        {toolbar}
        {rules && <Rules onClose={() => setRules(false)} />}
        {progress && <Progress onClose={() => setProgress(false)} />}
        <AchievementToasts />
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
