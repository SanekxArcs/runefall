import { ReactNode, useCallback, useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Action, GameState, Seat, apply, newGame, redactFor } from './engine/engine';
import { Link, NetMsg, host, join } from './net/net';
import { Board } from './ui/Board';
import { Coin, Draft, GameOver, Rules } from './ui/Screens';
import { isMuted, setMuted } from './ui/sound';

type Mode = 'menu' | 'local' | 'host' | 'guest';

const W = 1180;
const H = 880;

function Stage({ children }: { children: ReactNode }) {
  const [scale, setScale] = useState(1);
  useLayoutEffect(() => {
    const fit = () => setScale(Math.min(window.innerWidth / W, window.innerHeight / H));
    fit();
    window.addEventListener('resize', fit);
    return () => window.removeEventListener('resize', fit);
  }, []);
  return (
    <div className="stage-wrap">
      <div className="stage" style={{ width: W, height: H, transform: `translate(-50%,-50%) scale(${scale})` }}>
        {children}
      </div>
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

export default function App() {
  const [mode, setMode] = useState<Mode>('menu');
  const [game, setGame] = useState<GameState | null>(null);
  const gameRef = useRef<GameState | null>(null);
  const link = useRef<Link | null>(null);
  const [code, setCode] = useState('');
  const [net, setNet] = useState('');
  const [error, setError] = useState('');
  const [rules, setRules] = useState(false);
  const [muted, setMute] = useState(isMuted());
  const [name1, setName1] = useState(load('rf-name1', 'Гравець 1'));
  const [name2, setName2] = useState(load('rf-name2', 'Гравець 2'));
  const [joinCode, setJoinCode] = useState(() => new URLSearchParams(location.search).get('join') ?? '');

  useEffect(() => save('rf-name1', name1), [name1]);
  useEffect(() => save('rf-name2', name2), [name2]);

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

  const startHost = () => {
    setMode('host');
    setError('');
    setNet('Відкриваю кімнату…');
    link.current = host({
      onOpen: (c) => {
        setCode(c);
        setNet('');
      },
      onGuest: (guestName) => {
        const g = gameRef.current;
        if (!g) commit(newGame([name1 || 'Гравець 1', guestName || 'Гравець 2']));
        else {
          const n = apply(g, { type: 'rename', by: 1, name: guestName });
          commit(n);
        }
        setNet('');
      },
      onMsg: (m: NetMsg) => {
        if (m.k !== 'action') return;
        const g = gameRef.current;
        if (!g) return;
        const n = apply(g, { ...m.action, by: 1 } as Action);
        if (n !== g) commit(n);
        else link.current?.send({ k: 'state', state: redactFor(g, 1) });
      },
      onGuestLeft: () => setNet('Суперник відключився. Чекаю, поки повернеться з тим самим кодом…'),
      onError: (e) => setError(e),
    });
  };

  const startJoin = () => {
    const c = joinCode.trim().toUpperCase();
    if (!c) return;
    setMode('guest');
    setError('');
    setNet('Підключаюсь…');
    link.current = join(c, name1 || 'Гість', {
      onOpen: () => setNet(''),
      onMsg: (m) => {
        if (m.k === 'state') {
          gameRef.current = m.state;
          setGame(m.state);
        }
      },
      onClose: () => setNet('Звʼязок з господарем втрачено.'),
      onError: (e) => setError(e),
    });
  };

  const seat: Seat = mode === 'guest' ? 1 : 0;
  const local = mode === 'local';
  const canAct = useCallback((s: Seat) => (local ? true : s === seat), [local, seat]);

  const toolbar = (
    <div className="toolbar">
      <button className="icon-btn" title="Правила" onClick={() => setRules(true)}>
        ?
      </button>
      <button
        className="icon-btn"
        title={muted ? 'Увімкнути звук' : 'Вимкнути звук'}
        onClick={() => {
          setMuted(!muted);
          setMute(!muted);
        }}
      >
        {muted ? '🔇' : '🔊'}
      </button>
      {mode !== 'menu' && (
        <button className="icon-btn" title="У меню" onClick={() => confirmLeave() && leave()}>
          ⌂
        </button>
      )}
    </div>
  );
  const confirmLeave = () => !game || game.phase === 'over' || window.confirm('Вийти з гри?');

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
                maxLength={5}
                onChange={(e) => setJoinCode(e.target.value.toUpperCase())}
                onKeyDown={(e) => e.key === 'Enter' && startJoin()}
              />
              <button className="btn" onClick={startJoin} disabled={joinCode.trim().length < 5}>
                Приєднатись
              </button>
            </div>
          </section>
        </div>
        <button className="btn ghost" onClick={() => setRules(true)}>
          Правила гри
        </button>
      </div>
    );
  } else if (!game) {
    const url = `${location.origin}${location.pathname}?join=${code}`;
    body = (
      <div className="screen lobby">
        {mode === 'host' ? (
          code ? (
            <>
              <h2>Кімната готова</h2>
              <div className="big-code">{code}</div>
              <p className="muted">Дай цей код суперниці або надішли посилання:</p>
              <div className="link-row">
                <code>{url}</code>
                <button className="btn small" onClick={() => navigator.clipboard?.writeText(url)}>
                  Копіювати
                </button>
              </div>
              <p className="waiting">Чекаю на суперника…</p>
            </>
          ) : (
            <p className="waiting">{net || 'Відкриваю кімнату…'}</p>
          )
        ) : (
          <p className="waiting">{net || 'Чекаю на гру від господаря…'}</p>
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
      />
    );
  } else {
    body = <Board state={game} bottom={seat} canAct={canAct} dispatch={dispatch} local={local} netNote={net || error} />;
  }

  return (
    <>
      <div className="backdrop" />
      <Stage>
        {body}
        {toolbar}
        {rules && <Rules onClose={() => setRules(false)} />}
      </Stage>
    </>
  );
}
