import { useEffect, useId, useState } from 'react';
import { POWERS } from '../engine/data';
import { ACHIEVEMENTS, AchievementDef, loadUnlocked, onUnlock } from './achievements';
import { Modal } from './Modal';
import { GameRecord, Stats, favouriteRunes, loadStats, resetStats, totalGames, totalLosses, totalWins } from './stats';
import '../progress.css';

const MODE_LABEL: Record<GameRecord['mode'], string> = {
  hotseat: 'Удвох',
  bot: 'Бот',
  campaign: 'Сага',
  online: 'Мережа',
};
const LEVEL_LABEL = { easy: 'легкий', normal: 'звичайний', hard: 'важкий' } as const;
const RESULT_LABEL: Record<GameRecord['result'], string> = {
  win: 'Перемога',
  loss: 'Поразка',
  draw: 'Нічия',
  hotseat: 'Удвох',
};

const fmtDate = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString('uk-UA', { day: 'numeric', month: 'short', year: 'numeric' });
};
const fmtShort = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? ''
    : d.toLocaleString('uk-UA', { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
};

function Summary({ s }: { s: Stats }) {
  const w = totalWins(s);
  const l = totalLosses(s);
  const tiles: [string, string | number][] = [
    ['Перемоги', w],
    ['Поразки', l],
    ['Відсоток перемог', w + l ? `${Math.round((w / (w + l)) * 100)}%` : '–'],
    ['Серія зараз', s.streak],
    ['Найкраща серія', s.bestStreak],
    ['Усього двобоїв', totalGames(s)],
    ['Раундів зіграно', s.rounds],
    ['Ігор удвох', s.hotseat.games],
  ];
  const rows: [string, { games: number; wins: number; losses: number }][] = [
    ['Бот: легкий', s.bot.easy],
    ['Бот: звичайний', s.bot.normal],
    ['Бот: важкий', s.bot.hard],
    ['Сага', s.campaign],
    ['Мережа', s.online],
  ];
  const fav = favouriteRunes(s);
  return (
    <>
      <div className="pg-tiles">
        {tiles.map(([k, v]) => (
          <div className="pg-tile" key={k}>
            <b>{v}</b>
            <span>{k}</span>
          </div>
        ))}
      </div>
      <table className="pg-table">
        <thead>
          <tr>
            <th scope="col">Режим</th>
            <th scope="col">Ігор</th>
            <th scope="col">Перемог</th>
            <th scope="col">Поразок</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([k, m]) => (
            <tr key={k}>
              <th scope="row">{k}</th>
              <td>{m.games}</td>
              <td>{m.wins}</td>
              <td>{m.losses}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <h3>Улюблені руни</h3>
      {fav.length ? (
        <ul className="pg-runes">
          {fav.map((r) => (
            <li key={r.id}>
              <span className="pg-glyph" aria-hidden="true">
                {POWERS[r.id]?.rune ?? '?'}
              </span>
              <span>
                <b>{POWERS[r.id]?.name ?? r.id}</b>
                <small>
                  обрано {r.drafted} · закликано {r.cast}
                </small>
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted">Ще жодної руни. Зіграй двобій!</p>
      )}
      <h3>Останні двобої</h3>
      {s.recent.length ? (
        <ol className="pg-recent">
          {s.recent.map((g, i) => (
            <li key={i} className={`pg-${g.result}`}>
              <span className="pg-res">{g.result === 'hotseat' ? (g.winner ? `Переміг ${g.winner}` : 'Удвох') : RESULT_LABEL[g.result]}</span>
              <span className="pg-meta">
                {MODE_LABEL[g.mode] ?? g.mode}
                {g.level ? ` (${LEVEL_LABEL[g.level]})` : ''} · проти {g.opponent} · {g.rounds} р. · {g.hp?.[0] ?? 0}:{g.hp?.[1] ?? 0}
              </span>
              <time dateTime={g.date}>{fmtShort(g.date)}</time>
            </li>
          ))}
        </ol>
      ) : (
        <p className="muted">Тут зʼявляться твої останні 20 двобоїв.</p>
      )}
    </>
  );
}

export function Progress({ onClose }: { onClose: () => void }) {
  const titleId = useId();
  const [stats, setStats] = useState(loadStats);
  const [unlocked, setUnlocked] = useState(loadUnlocked);
  const [confirm, setConfirm] = useState(false);
  useEffect(() => onUnlock(() => setUnlocked(loadUnlocked())), []);
  const got = ACHIEVEMENTS.filter((a) => unlocked[a.id]).length;
  return (
    <Modal onClose={onClose} labelledBy={titleId} cardClassName="modal-card progress">
      <button className="close" onClick={onClose} aria-label="Закрити">
        ×
      </button>
      <h2 id={titleId}>Досягнення і статистика</h2>
      <Summary s={stats} />
      <h3>
        Досягнення{' '}
        <span className="pg-count">
          {got} з {ACHIEVEMENTS.length}
        </span>
      </h3>
      <ul className="pg-ach">
        {ACHIEVEMENTS.map((a) => {
          const at = unlocked[a.id];
          return (
            <li key={a.id} className={at ? 'on' : 'off'}>
              <span className="pg-glyph" aria-hidden="true">
                {a.rune}
              </span>
              <span className="pg-ach-text">
                <b>{a.name}</b>
                <small>{a.text}</small>
                {at ? <small className="pg-date">Здобуто {fmtDate(at)}</small> : <span className="sr-only">Ще не здобуто</span>}
              </span>
            </li>
          );
        })}
      </ul>
      <div className="pg-reset">
        {confirm ? (
          <>
            <p>Стерти всю статистику на цьому пристрої? Досягнення залишаться.</p>
            <div className="share-btns">
              <button
                className="btn small primary"
                onClick={() => {
                  resetStats();
                  setStats(loadStats());
                  setConfirm(false);
                }}
              >
                Так, скинути
              </button>
              <button className="btn small ghost" autoFocus onClick={() => setConfirm(false)}>
                Скасувати
              </button>
            </div>
          </>
        ) : (
          <button className="btn small ghost" onClick={() => setConfirm(true)}>
            Скинути статистику
          </button>
        )}
      </div>
    </Modal>
  );
}

/** Small corner note for each newly unlocked achievement, one at a time. */
export function AchievementToasts() {
  const [queue, setQueue] = useState<AchievementDef[]>([]);
  useEffect(() => onUnlock((a) => setQueue((q) => [...q, a])), []);
  const cur = queue[0];
  useEffect(() => {
    if (!cur) return;
    const t = setTimeout(() => setQueue((q) => q.slice(1)), 3500);
    return () => clearTimeout(t);
  }, [cur]);
  return (
    <div className="ach-toast-wrap" aria-live="polite" role="status">
      {cur && (
        <div className="ach-toast" key={cur.id}>
          <span className="pg-glyph" aria-hidden="true">
            {cur.rune}
          </span>
          <span>
            <small>Нове досягнення</small>
            <b>{cur.name}</b>
          </span>
        </div>
      )}
    </div>
  );
}

// ---------- "install the app" prompt ----------

interface InstallEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}
let deferred: InstallEvent | null = null;
const installListeners = new Set<() => void>();
if (typeof window !== 'undefined') {
  // the browser may fire this before React mounts: catch it at module load
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferred = e as InstallEvent;
    installListeners.forEach((f) => f());
  });
  window.addEventListener('appinstalled', () => {
    deferred = null;
    installListeners.forEach((f) => f());
  });
}

/** "Встановити" button, shown only while the browser offers to install the app. */
export function InstallButton() {
  const [can, setCan] = useState(!!deferred);
  useEffect(() => {
    const f = () => setCan(!!deferred);
    installListeners.add(f);
    f();
    return () => {
      installListeners.delete(f);
    };
  }, []);
  if (!can) return null;
  return (
    <button
      className="btn ghost"
      onClick={() => {
        const e = deferred;
        if (!e) return;
        deferred = null;
        setCan(false);
        void e.prompt().catch(() => undefined);
      }}
    >
      Встановити
    </button>
  );
}
