import { useEffect, useId, useRef, useState } from 'react';
import { POWERS_PER_PLAYER, POWER_IDS, PowerId } from '../engine/data';
import type { GameState, Seat } from '../engine/engine';
import { usePadHandler, usePadHints } from './gamepad';
import { FaceGlyph, TokenGlyph } from './icons';
import { Modal } from './Modal';
import { FavorCard } from './parts';
import { ShareResultButton } from './ShareCardButton';
import { sfx } from './sound';
import { rich, t, tx } from '../i18n/react';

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
          [['up', 'down', 'left', 'right'], t('draft.padRune')],
          ['a', t('draft.padToggle')],
          ['y', t('draft.padConfirm')],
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
        <h1 className="title-sm">{t('draft.title')}</h1>
        <p className="waiting">{t('draft.waiting')}</p>
      </div>
    );
  }
  const toggle = (id: PowerId) => {
    sfx.card();
    setChosen((c) => (c.includes(id) ? c.filter((x) => x !== id) : c.length >= POWERS_PER_PLAYER ? c : [...c, id]));
  };
  return (
    <div className="screen draft">
      <h1 className="title-sm">
        {local ? t('draft.pickNamed', { name: state.players[seat].name, n: POWERS_PER_PLAYER }) : t('draft.pick', { n: POWERS_PER_PLAYER })}
      </h1>
      <p className="muted">{t('draft.text')}</p>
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
          {t('draft.take')}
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
          <b>{t('coin.heads')}</b> · {state.players[0].name}
        </span>
        <span>
          <b>{t('coin.tails')}</b> · {state.players[1].name}
        </span>
      </div>
      <h2 className={`coin-result ${landed ? 'show' : ''}`}>{t('coin.first', { name: state.players[r].name })}</h2>
    </div>
  );
}

export function GameOver({
  state,
  bottom,
  local,
  onRematch,
  rematchLabel = t('over.rematch'),
  rematchMain = false,
  onMenu,
  onSaga,
  sagaLabel = t('over.onSaga'),
  note,
  shareNote,
}: {
  state: GameState;
  bottom: Seat;
  local: boolean;
  onRematch: () => void;
  /** Label of the rematch button (campaign trials use it for the next foe or a new run). */
  rematchLabel?: string;
  /** Show the rematch button as the main action, ahead of the Saga one. */
  rematchMain?: boolean;
  onMenu: () => void;
  /** Campaign games: back to the Saga screen. */
  onSaga?: () => void;
  sagaLabel?: string;
  /** An extra line under the score (e.g. a campaign reward). */
  note?: string;
  /** Extra line on the share card (Saga foe, trial streak); defaults to `note`. */
  shareNote?: string;
}) {
  const w = state.winner;
  const title =
    w === 'draw'
      ? t('over.draw')
      : local
        ? t('over.wins', { name: state.players[w as Seat].name })
        : w === bottom
          ? t('over.win')
          : t('over.loss');
  const sagaMain = !!onSaga && !rematchMain;
  const rematch = (
    <button className={`btn ${sagaMain ? '' : 'primary big'}`} onClick={onRematch}>
      {rematchLabel}
    </button>
  );
  return (
    <div className="screen over">
      <div className="over-card">
        <div className="over-rune">{w === 'draw' ? 'ᛞ' : 'ᛏ'}</div>
        <h1 className="title-sm">{title}</h1>
        <p className="muted">
          {t('over.score', { n1: state.players[0].name, h1: state.players[0].hp, n2: state.players[1].name, h2: state.players[1].hp, r: state.round })}
        </p>
        {note && <p className="over-note">{note}</p>}
        <div className="row">
          {!sagaMain && rematch}
          {onSaga && (
            <button className={`btn ${sagaMain ? 'primary big' : ''}`} onClick={onSaga}>
              {sagaLabel}
            </button>
          )}
          {sagaMain && rematch}
          <button className="btn ghost" onClick={onMenu}>
            {t('common.toMenu')}
          </button>
          <ShareResultButton state={state} bottom={bottom} local={local} note={shareNote ?? note} />
        </div>
      </div>
    </div>
  );
}

export function Rules({ onClose }: { onClose: () => void }) {
  const titleId = useId();
  return (
    <Modal onClose={onClose} labelledBy={titleId} cardClassName="modal-card rules">
      <button className="close" onClick={onClose} aria-label={t('common.close')}>
        ×
      </button>
      <h2 id={titleId}>{t('rules.title')}</h2>
      <p>{rich('rules.intro')}</p>
      <h3>{t('rules.faces')}</h3>
      <ul className="faces">
        {(['axe', 'arrow', 'helm', 'shield', 'hand'] as const).map((k) => (
          <li key={k}>
            <span className="mini-face">
              <FaceGlyph kind={k} />
            </span>
            {t(`rules.face.${k}`)}
          </li>
        ))}
        <li>
          <span className="mini-face gold">
            <TokenGlyph />
          </span>
          {t('rules.gold')}
        </li>
      </ul>
      <h3>{t('rules.round')}</h3>
      <ol>
        {(['rules.r1', 'rules.r2', 'rules.r3', 'rules.r4', 'rules.r5', 'rules.r6'] as const).map((k) => (
          <li key={k}>{rich(k)}</li>
        ))}
      </ol>
      <p className="muted">{t('rules.tip')}</p>
      <h3>{t('rules.thanks')}</h3>
      <p className="muted small credits">
        {tx('rules.credits', {
          gi: (
            <a href="https://game-icons.net" target="_blank" rel="noreferrer">
              game-icons.net
            </a>
          ),
          kenney: (
            <a href="https://kenney.nl" target="_blank" rel="noreferrer">
              Kenney
            </a>
          ),
          oga: (
            <a href="https://opengameart.org" target="_blank" rel="noreferrer">
              OpenGameArt
            </a>
          ),
        })}
      </p>
    </Modal>
  );
}
