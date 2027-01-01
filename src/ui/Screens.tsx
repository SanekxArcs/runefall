import { useEffect, useId, useRef, useState } from 'react';
import { POWERS, POWERS_PER_PLAYER, POWER_IDS, PowerId } from '../engine/data';
import { powerName } from '../i18n/game';
import { MAX_SETS, addSet, loadSets, removeSet, sameSet } from './runeSets';
import type { GameState, Seat } from '../engine/engine';
import { Coach } from './Coach';
import { FIRST_HAND, ROLE, draftStep } from './lesson';
import { usePadHandler, usePadHints } from './gamepad';
import { FaceGlyph, TokenGlyph } from './icons';
import { Modal, isModalOpen } from './Modal';
import { FavorCard } from './parts';
import { ShareResultButton } from './ShareCardButton';
import { sfx } from './sound';
import { flyTo, nav, reducedMotion } from './transitions';
import { haptic } from './haptics';
import { rich, t, tx } from '../i18n/react';

const setNames = (set: PowerId[]) => set.map(powerName).join(', ');

/** Saved favourite picks: tap one to take it, save the current full pick as a new one. */
function RuneSets({
  sets,
  chosen,
  onUse,
  onRemove,
}: {
  sets: PowerId[][];
  chosen: PowerId[];
  onUse: (set: PowerId[]) => void;
  onRemove: (set: PowerId[]) => void;
}) {
  if (!sets.length) return <p className="sets-hint muted small">{t('draft.setsHint')}</p>;
  return (
    <div className="rune-sets" role="group" aria-label={t('draft.sets')}>
      {sets.length > 0 && (
        <span className="rune-sets-label" aria-hidden>
          {t('draft.sets')}
        </span>
      )}
      {sets.map((set) => {
        const on = sameSet(set, chosen);
        return (
          <span key={set.join()} className={`rune-set ${on ? 'on' : ''}`}>
            <button className="rune-set-use" aria-pressed={on} aria-label={t('draft.useSet', { names: setNames(set) })} title={setNames(set)} onClick={() => onUse(set)}>
              {set.map((id) => (
                <span key={id} className="saga-rune" style={{ ['--hue' as string]: POWERS[id].hue }}>
                  {POWERS[id].rune}
                </span>
              ))}
            </button>
            <button className="rune-set-del" aria-label={t('draft.delSet', { names: setNames(set) })} onClick={() => onRemove(set)}>
              ×
            </button>
          </span>
        );
      })}
    </div>
  );
}

export function Draft({
  state,
  seat,
  onDone,
  local,
  onSkipCoach,
}: {
  state: GameState;
  seat: Seat | null;
  onDone: (s: Seat, powers: PowerId[]) => void;
  local: boolean;
  /** The training match: explain the choice; called when the learner wants no hints. */
  onSkipCoach?: () => void;
}) {
  const [seen, setSeen] = useState<ReadonlySet<string>>(new Set());
  const [chosen, setChosen] = useState<PowerId[]>([]);
  const [sets, setSets] = useState<PowerId[][]>(loadSets);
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
    if (b !== 'y' || isModalOpen()) return false;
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
  const toggle = (id: PowerId, card?: Element) => {
    sfx.card();
    if (chosen.includes(id) || chosen.length < POWERS_PER_PLAYER) haptic.tap();
    // the picked rune flies from its card to the first free slot
    if (card && !chosen.includes(id) && chosen.length < POWERS_PER_PLAYER)
      flyTo(card.querySelector('.card-rune'), document.querySelectorAll('.draft-slot')[chosen.length]);
    setChosen((c) => (c.includes(id) ? c.filter((x) => x !== id) : c.length >= POWERS_PER_PLAYER ? c : [...c, id]));
  };
  const full = chosen.length === POWERS_PER_PLAYER;
  const saved = full && sets.some((x) => sameSet(x, chosen));
  const step = onSkipCoach ? draftStep(chosen.length, seen) : null;
  const canSave = full && !saved && sets.length < MAX_SETS;
  return (
    <div className={`screen draft ${step ? 'coached' : ''}`}>
      <h1 className="title-sm">
        {local ? t('draft.pickNamed', { name: state.players[seat].name, n: POWERS_PER_PLAYER }) : t('draft.pick', { n: POWERS_PER_PLAYER })}
      </h1>
      <p className="muted">{t('draft.text')}</p>
      <RuneSets
        sets={sets}
        chosen={chosen}
        onUse={(set) => {
          sfx.card();
          setChosen([...set]);
        }}
        onRemove={(set) => setSets((v) => removeSet(v, set))}
      />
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
              onClick={(e) => toggle(id, e?.currentTarget)}
            />
          );
        })}
      </div>
      <div className="draft-footer">
        {/* your hand so far: tap a stone to put it back */}
        <div className="draft-slots">
          {Array.from({ length: POWERS_PER_PLAYER }, (_, i) => {
            const id = chosen[i];
            return id ? (
              <button key={id} className="draft-slot on" style={{ ['--hue' as string]: POWERS[id].hue }} aria-label={t('draft.slot', { name: powerName(id) })} title={powerName(id)} onClick={() => toggle(id)}>
                <span>{POWERS[id].rune}</span>
              </button>
            ) : (
              <span key={i} className="draft-slot" role="img" aria-label={t('draft.slotEmpty')} />
            );
          })}
        </div>
        {full && !saved && (
          <button
            className="btn ghost rune-set-save"
            disabled={!canSave}
            title={canSave ? t('draft.saveSet') : t('draft.setsFull', { n: MAX_SETS })}
            aria-label={canSave ? t('draft.saveSet') : t('draft.setsFull', { n: MAX_SETS })}
            onClick={() => {
              sfx.select();
              setSets((v) => addSet(v, chosen));
            }}
          >
            ☆ {t('draft.saveSet')}
          </button>
        )}
        <button
          className={`btn primary big ${full ? 'go' : ''}`}
          disabled={chosen.length !== POWERS_PER_PLAYER}
          onClick={() => {
            sfx.power();
            onDone(seat, chosen);
          }}
        >
          {t('draft.take')}
        </button>
      </div>
      {step && (
        <Coach
          step={step}
          onOk={() => setSeen((s) => new Set(s).add(step.id))}
          onSkip={onSkipCoach!}
          action={
            step.id === 'pick' && (
              <button
                className="btn small"
                onClick={() => {
                  sfx.card();
                  setChosen([...FIRST_HAND]);
                }}
              >
                {t('learn.hand')}
              </button>
            )
          }
        >
          {/* what each rune taken so far is for */}
          {!step.ok && chosen.length > 0 && (
            <div className="coach-role">
              {chosen.map((id) => (
                <p key={id}>{rich(`learn.role.${ROLE[id]}`, { name: powerName(id) })}</p>
              ))}
            </div>
          )}
        </Coach>
      )}
    </div>
  );
}

type CoinSide = 0 | 1; // 0: the bust (Голова), 1: the cross (Хрест)
type CoinMod = typeof import('../three/CoinScene');

/** A small picture of one coin face, cut from the same texture the 3D coin wears. */
function faceImage(side: CoinSide, coinFaceTextures: (s: 'bust' | 'cross') => { map: { image: unknown; dispose(): void }; bump: { dispose(): void } }) {
  const tex = coinFaceTextures(side === 0 ? 'bust' : 'cross');
  try {
    const c = document.createElement('canvas');
    c.width = c.height = 192;
    const x = c.getContext('2d');
    if (!x) return '';
    x.beginPath();
    x.arc(96, 96, 96, 0, Math.PI * 2);
    x.clip();
    x.drawImage(tex.map.image as CanvasImageSource, 0, 0, 192, 192);
    return c.toDataURL('image/png');
  } catch {
    return '';
  } finally {
    tex.map.dispose();
    tex.bump.dispose();
  }
}

/**
 * The coin toss for the first throw. With `pickSide` the player (seat 0) first calls a side; the
 * engine has already decided who starts, so the coin lands on the called side when seat 0 starts
 * and on the other one otherwise. `onToss` fires when the coin leaves the hand.
 */
export function Coin({
  state,
  onDone,
  pickSide = false,
  onToss,
  note,
}: {
  state: GameState;
  onDone?: () => void;
  pickSide?: boolean;
  onToss?: () => void;
  /** Training: what the toss is for. */
  note?: string;
}) {
  const [landed, setLanded] = useState(false);
  const [called, setCalled] = useState<CoinSide | null>(null);
  /** The side just tapped: it lifts off the table for a moment, then the toss begins. */
  const [taken, setTaken] = useState<CoinSide | null>(null);
  useEffect(() => {
    if (taken === null) return;
    const id = setTimeout(() => setCalled(taken), reducedMotion() ? 0 : 420);
    return () => clearTimeout(id);
  }, [taken]);
  const [faces, setFaces] = useState<[string, string] | null>(null);
  const host = useRef<HTMLDivElement>(null);
  const r = (state.coinResult ?? state.first) as Seat;
  const tossing = !pickSide || called !== null;
  // the face that comes up: seat 0 is the bust unless the player called a side
  const up: CoinSide = called === null ? r : r === 0 ? called : ((1 - called) as CoinSide);
  const latest = useRef({ onDone, onToss });
  latest.current = { onDone, onToss };

  // three.js loads on demand, so the menu does not wait for it; fetch it while the player chooses
  const mod = useRef<Promise<CoinMod> | null>(null);
  const load = () => (mod.current ??= import('../three/CoinScene'));
  useEffect(() => {
    if (!pickSide) return;
    let gone = false;
    Promise.all([load(), import('../three/textures')]).then(
      ([, tx]) => {
        if (!gone) setFaces([faceImage(0, tx.coinFaceTextures), faceImage(1, tx.coinFaceTextures)]);
      },
      () => {
        /* no pictures: the buttons still show the names */
      },
    );
    return () => {
      gone = true;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  useEffect(() => {
    if (!tossing) return;
    let scene: { dispose(): void } | null = null;
    let t: ReturnType<typeof setTimeout> | undefined;
    let gone = false;
    load().then(
      ({ CoinScene, COIN_TOTAL_MS }) => {
        if (gone || !host.current) return;
        scene = new CoinScene(host.current, up, () => setLanded(true));
        latest.current.onToss?.();
        t = setTimeout(() => latest.current.onDone?.(), COIN_TOTAL_MS + 1600);
      },
      () => {
        // no 3D coin (e.g. offline before it was cached): just show the result
        if (gone) return;
        latest.current.onToss?.();
        setLanded(true);
        t = setTimeout(() => latest.current.onDone?.(), 1800);
      },
    );
    return () => {
      gone = true;
      clearTimeout(t);
      scene?.dispose();
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [tossing]);

  const sideName = (s: CoinSide) => (s === 0 ? t('coin.heads') : t('coin.tails'));
  // who each face stands for: seat 0 owns the called side (or the bust when nobody called)
  const owner = (s: CoinSide) => state.players[called === null ? s : s === called ? 0 : 1].name;

  return (
    <div className="coin-screen3d">
      <div className="scene-host" ref={host} />
      {!tossing ? (
        <div className={`coin-pick ${taken !== null ? 'done' : ''}`} role="group" aria-labelledby="coin-pick-title">
          <h2 id="coin-pick-title">{t('coin.pickTitle')}</h2>
          <p className="muted">{note ?? t('coin.pickText')}</p>
          <div className="coin-pick-row">
            {([0, 1] as CoinSide[]).map((s) => (
              <button
                key={s}
                className={`coin-side ${s === 0 ? 'heads' : 'tails'} ${taken === s ? 'taken' : ''}`}
                disabled={taken !== null}
                onClick={() => {
                  sfx.select();
                  haptic.tap();
                  setTaken(s);
                }}
              >
                <span className="coin-face" aria-hidden>
                  {faces?.[s] ? <img src={faces[s]} alt="" /> : <i>{s === 0 ? 'ᛟ' : '✚'}</i>}
                </span>
                <span className="coin-side-name">{sideName(s)}</span>
              </button>
            ))}
          </div>
        </div>
      ) : (
        <div className="coin-legend">
          {([0, 1] as CoinSide[]).map((s) => (
            <span key={s}>
              <b>{sideName(s)}</b> · {owner(s)}
            </span>
          ))}
        </div>
      )}
      {/* the result is only in the page once the coin is down: no spoiler for screen readers */}
      <div className={`coin-result ${landed ? 'show' : ''}`} role="status">
        {landed && (
          <>
            <span className="coin-landed">{up === 0 ? t('coin.landedHeads') : t('coin.landedTails')}</span>
            <h2>{t('coin.first', { name: state.players[r].name })}</h2>
          </>
        )}
      </div>
    </div>
  );
}

/** Sparks over the end screen: where, when, how long and how far each one drifts. */
const EMBERS = Array.from({ length: 16 }, (_, i) => ({ x: (i * 37 + 9) % 100, d: -((i * 1.7) % 7), t: 5 + ((i * 13) % 5), s: ((i * 29) % 60) - 30 }));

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
  quote,
  shareNote,
}: {
  state: GameState;
  bottom: Seat;
  local: boolean;
  onRematch: () => void;
  /** Label of the rematch button (campaign trials use it for the next foe or a new run). */
  rematchLabel?: string;
  /** Show the rematch button as the main action, ahead of the Saga one (a loss always does). */
  rematchMain?: boolean;
  onMenu: () => void;
  /** Campaign games: back to the Saga screen. */
  onSaga?: () => void;
  sagaLabel?: string;
  /** An extra line under the score (e.g. a campaign reward). */
  note?: string;
  /** What the Saga foe says about it. */
  quote?: string;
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
  // after a loss the main action is to try again, not to go back to the Saga
  const lost = !local && w !== 'draw' && w !== bottom;
  const sagaMain = !!onSaga && !rematchMain && !lost;
  const rematch = (
    <button className={`btn ${sagaMain ? '' : 'primary big'}`} onClick={nav(onRematch)}>
      {rematchLabel}
    </button>
  );
  return (
    <div className={`screen over ${w === 'draw' ? 'tie' : lost ? 'loss' : 'win'}`}>
      {!lost && w !== 'draw' && <div className="over-rays" aria-hidden />}
      <div className="over-embers" aria-hidden>
        {EMBERS.map((e, i) => (
          <i key={i} style={{ left: `${e.x}%`, animationDelay: `${e.d}s`, animationDuration: `${e.t}s`, ['--drift' as string]: `${e.s}px` }} />
        ))}
      </div>
      <div className="over-card">
        {/* Tiwaz, the rune of victory; upside down it is the rune of defeat */}
        <div className="over-stone" aria-hidden>
          <span className="over-rune">{w === 'draw' ? 'ᛞ' : 'ᛏ'}</span>
        </div>
        <h1 className="title-sm" aria-label={title}>
          {title.split(' ').map((word, i) => (
            <span key={i} style={{ ['--i' as string]: i }} aria-hidden>
              {word}
            </span>
          ))}
        </h1>
        <div className="over-score" aria-label={t('over.score', { n1: state.players[0].name, h1: state.players[0].hp, n2: state.players[1].name, h2: state.players[1].hp, r: state.round })}>
          {state.players.map((p, i) => (
            <span key={i} className={!local && i === bottom ? 'own' : ''} aria-hidden>
              <b>
                {p.name}
                {!local && i === bottom && <span className="plate-you">{t('plate.you')}</span>}
              </b>
              <span className="over-hp">
                <i className="gem-ico" />
                {p.hp}
              </span>
            </span>
          ))}
          <small aria-hidden>{t('over.rounds', { r: state.round })}</small>
        </div>
        {quote && <blockquote className="over-quote">{t('intro.quote', { t: quote })}</blockquote>}
        {note && <p className="over-note">{note}</p>}
        <div className="row">
          {!sagaMain && rematch}
          {onSaga && (
            <button className={`btn ${sagaMain ? 'primary big' : ''}`} onClick={nav(onSaga)}>
              {sagaLabel}
            </button>
          )}
          {sagaMain && rematch}
          <button className="btn ghost" onClick={nav(onMenu)}>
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
