import { useEffect, useId, useRef, useState } from 'react';
import { POWERS_PER_PLAYER, POWER_IDS, PowerId } from '../engine/data';
import type { GameState, Seat } from '../engine/engine';
import { usePadHandler, usePadHints } from './gamepad';
import { FaceGlyph, TokenGlyph } from './icons';
import { Modal } from './Modal';
import { FavorCard } from './parts';
import { sfx } from './sound';

export function Draft({
  state,
  seat,
  onDone,
  local,
}: {
  state: GameState;
  seat: Seat | null;
  onDone: (s: Seat, powers: PowerId[]) => void;
  local: boolean;
}) {
  const [chosen, setChosen] = useState<PowerId[]>([]);
  useEffect(() => {
    setChosen([]);
    // the next player starts from the first card, not wherever the last one left the focus
    (document.activeElement as HTMLElement | null)?.blur?.();
  }, [seat]);
  usePadHints(
    seat === null
      ? []
      : [
          [['up', 'down', 'left', 'right'], 'Руна'],
          ['a', 'Взяти / прибрати'],
          ['y', 'Підтвердити вибір'],
        ],
  );
  usePadHandler((b) => {
    if (b !== 'y') return false;
    document.querySelector<HTMLButtonElement>('.draft-footer .btn.primary:not([disabled])')?.click();
    return true;
  }, []);
  if (seat === null) {
    return (
      <div className="screen draft">
        <h1 className="title-sm">Вибір рун</h1>
        <p className="waiting">Суперник обирає свої руни…</p>
      </div>
    );
  }
  const toggle = (id: PowerId) => {
    sfx.card();
    setChosen((c) => (c.includes(id) ? c.filter((x) => x !== id) : c.length >= POWERS_PER_PLAYER ? c : [...c, id]));
  };
  return (
    <div className="screen draft">
      <h1 className="title-sm">{local ? `${state.players[seat].name}, ` : ''}обери {POWERS_PER_PLAYER} руни</h1>
      <p className="muted">
        Руни ти береш на всю гру. Щораунду можна закликати одну з них, якщо вистачить жетонів.
      </p>
      <div className={`draft-grid ${chosen.length >= POWERS_PER_PLAYER ? 'full' : ''}`}>
        {POWER_IDS.map((id) => {
          const n = chosen.indexOf(id);
          return (
            <FavorCard
              key={id}
              id={id}
              dense
              selected={n >= 0}
              badge={n >= 0 ? n + 1 : undefined}
              dim={n < 0 && chosen.length >= POWERS_PER_PLAYER}
              onClick={() => toggle(id)}
            />
          );
        })}
      </div>
      <div className="draft-footer">
        <span className="count">
          {chosen.length}/{POWERS_PER_PLAYER}
        </span>
        <button
          className="btn primary big"
          disabled={chosen.length !== POWERS_PER_PLAYER}
          onClick={() => {
            sfx.power();
            onDone(seat, chosen);
          }}
        >
          Взяти руни
        </button>
      </div>
    </div>
  );
}

export function Coin({ state, onDone }: { state: GameState; onDone?: () => void }) {
  const [landed, setLanded] = useState(false);
  const host = useRef<HTMLDivElement>(null);
  const r = (state.coinResult ?? 0) as Seat;
  useEffect(() => {
    // three.js loads on demand, so the menu does not wait for it
    let scene: { dispose(): void } | null = null;
    let t: ReturnType<typeof setTimeout> | undefined;
    let gone = false;
    import('../three/CoinScene').then(
      ({ CoinScene, COIN_TOTAL_MS }) => {
        if (gone || !host.current) return;
        scene = new CoinScene(host.current, r, () => setLanded(true));
        t = setTimeout(() => onDone?.(), COIN_TOTAL_MS + 1600);
      },
      () => {
        // no 3D coin (e.g. offline before it was cached): just show the result
        if (gone) return;
        setLanded(true);
        t = setTimeout(() => onDone?.(), 1800);
      },
    );
    return () => {
      gone = true;
      clearTimeout(t);
      scene?.dispose();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div className="coin-screen3d">
      <div className="scene-host" ref={host} />
      <div className="coin-legend">
        <span>
          <b>Голова</b> · {state.players[0].name}
        </span>
        <span>
          <b>Хрест</b> · {state.players[1].name}
        </span>
      </div>
      <h2 className={`coin-result ${landed ? 'show' : ''}`}>{state.players[r].name} кидає першим</h2>
    </div>
  );
}

export function GameOver({
  state,
  bottom,
  local,
  onRematch,
  onMenu,
  onSaga,
  note,
}: {
  state: GameState;
  bottom: Seat;
  local: boolean;
  onRematch: () => void;
  onMenu: () => void;
  /** Campaign games: back to the Saga screen. */
  onSaga?: () => void;
  /** An extra line under the score (e.g. a campaign reward). */
  note?: string;
}) {
  const w = state.winner;
  const title =
    w === 'draw' ? 'Нічия' : local ? `${state.players[w as Seat].name} перемагає!` : w === bottom ? 'Перемога!' : 'Поразка';
  return (
    <div className="screen over">
      <div className="over-card">
        <div className="over-rune">{w === 'draw' ? 'ᛞ' : 'ᛏ'}</div>
        <h1 className="title-sm">{title}</h1>
        <p className="muted">
          {state.players[0].name}: {state.players[0].hp} ♥ · {state.players[1].name}: {state.players[1].hp} ♥ · раундів: {state.round}
        </p>
        {note && <p className="over-note">{note}</p>}
        <div className="row">
          {onSaga && (
            <button className="btn primary big" onClick={onSaga}>
              Далі в Сагу
            </button>
          )}
          <button className={`btn ${onSaga ? '' : 'primary big'}`} onClick={onRematch}>
            Реванш
          </button>
          <button className="btn ghost" onClick={onMenu}>
            У меню
          </button>
        </div>
      </div>
    </div>
  );
}

export function Rules({ onClose }: { onClose: () => void }) {
  const titleId = useId();
  return (
    <Modal onClose={onClose} labelledBy={titleId} cardClassName="modal-card rules">
      <button className="close" onClick={onClose} aria-label="Закрити">
        ×
      </button>
      <h2 id={titleId}>Як грати</h2>
      <p>
        Двоє воїнів, у кожного <b>15 каменів здоров'я</b> і 6 кістяних кубиків. Хто першим втратить усі камені, програв.
      </p>
      <h3>Грані кубиків</h3>
      <ul className="faces">
        {(['axe', 'arrow', 'helm', 'shield', 'hand'] as const).map((k) => (
          <li key={k}>
            <span className="mini-face">
              <FaceGlyph kind={k} />
            </span>
            {
              {
                axe: 'Сокира: удар зблизька. Кожен шолом суперника блокує одну.',
                arrow: 'Стріла: удар здалеку. Кожен щит суперника блокує одну.',
                helm: 'Шолом: блокує одну сокиру.',
                shield: 'Щит: блокує одну стрілу.',
                hand: 'Рука: краде 1 жетон у суперника.',
              }[k]
            }
          </li>
        ))}
        <li>
          <span className="mini-face gold">
            <TokenGlyph />
          </span>
          Грань у золотій рамці дає +1 жетон рун на самому початку битви. Навіть якщо кубик заблокував Підступ, жетон
          він усе одно дає.
        </li>
      </ul>
      <h3>Раунд</h3>
      <ol>
        <li>
          <b>Кидки.</b> Гравці кидають по черзі, у кожного до 3 кидків. Після кидка вибираєш кубики, які залишаєш. Решту
          перекидаєш у наступний хід. Після третього кидка залишається все.
        </li>
        <li>
          <b>Руни.</b> Кожен таємно обирає одну зі своїх трьох рун і її рівень (1-3) або пропускає. Ціна і пріоритет написані на картці.
        </li>
        <li>
          <b>Битва.</b> Золоті грані дають жетони. Далі руни з пріоритетом 1-5 (менший спрацьовує раніше), потім сокири проти
          шоломів і стріли проти щитів, потім руки крадуть жетони, і насамкінець руни з пріоритетом 6-7. Якщо на руну бракує
          жетонів, вона не спрацьовує і нічого не коштує.
        </li>
        <li>
          <b>Хто впав, той програв.</b> Битва йде по черзі: золото → руни 1-5 → сокири (спершу той, хто кидав першим,
          потім другий) → стріли (так само) → руки → руни 6-7. Хто першим втратив останній камінь, програє одразу, і
          битва на цьому зупиняється. Тож хто перший доб'є, той і переміг, навіть якщо суперник міг би добити у
          відповідь.
        </li>
        <li>Наступний раунд першим кидає інший гравець.</li>
        <li>
          <b>Довгий бій.</b> З 10-го раунду кожна атака сокирами і стрілами отримує +1 удар, навіть якщо такої грані немає. З
          15-го раунду +2, з 20-го +3 і так далі.
        </li>
      </ol>
      <p className="muted">Порада: жетони накопичуються між раундами. Іноді краще пропустити руну і вдарити потужніше потім.</p>
      <h3>Подяки</h3>
      <p className="muted small credits">
        Іконки: <a href="https://game-icons.net" target="_blank" rel="noreferrer">game-icons.net</a> (Lorc, Delapouite), CC BY 3.0.
        Звуки: <a href="https://kenney.nl" target="_blank" rel="noreferrer">Kenney</a>, CC0. Музика: RandomMind («Kings Feast»), Eldritch Grim
        («Viking Tales»), камін: PagDev, усе з <a href="https://opengameart.org" target="_blank" rel="noreferrer">OpenGameArt</a>, CC0.
      </p>
    </Modal>
  );
}
