import { useState } from 'react';
import { POWERS, PowerId } from '../engine/data';
import { CampaignProgress, Foe, SAGA, currentTrial, loadProgress, sagaDone, trialsOpen } from '../engine/campaign';
import { sfx } from './sound';
import '../campaign.css';

/** On phones the details sit under the long list: bring them into view after a pick. */
const showDetail = () =>
  requestAnimationFrame(() => {
    if (window.innerWidth > 720) return;
    document.querySelector('.saga-detail')?.scrollIntoView({ behavior: 'smooth', block: 'nearest' });
  });

const strengthLabel = (x: number) =>
  x < 0.4 ? 'Новачок' : x < 0.9 ? 'Легкий' : x < 1.5 ? 'Звичайний' : x < 2.1 ? 'Важкий' : 'Легендарний';

function RuneChips({ runes, big }: { runes: PowerId[]; big?: boolean }) {
  return (
    <span className={`saga-runes ${big ? 'big' : ''}`}>
      {runes.map((r) => (
        <span key={r} className="saga-rune" style={{ ['--hue' as string]: POWERS[r].hue }} title={POWERS[r].name}>
          {POWERS[r].rune}
        </span>
      ))}
    </span>
  );
}

function FoeDetail({ foe, locked, wins, onFight }: { foe: Foe; locked: boolean; wins: number; onFight: () => void }) {
  return (
    <section className="menu-card saga-detail" aria-live="polite">
      <h3>{foe.name}</h3>
      <div className="saga-title">{foe.title}</div>
      <p className="saga-blurb">{foe.blurb}</p>
      <ul className="saga-rune-list">
        {foe.runes.map((r) => (
          <li key={r}>
            <span className="saga-rune" style={{ ['--hue' as string]: POWERS[r].hue }} aria-hidden>
              {POWERS[r].rune}
            </span>
            <span>
              <b>{POWERS[r].name}</b>
              <small>{POWERS[r].text}</small>
            </span>
          </li>
        ))}
      </ul>
      <div className="saga-facts">
        <span>Сила: {strengthLabel(foe.strength)}</span>
        <span>
          Здоровʼя: ти {foe.hp[0]} ♥ · суперник {foe.hp[1]} ♥
        </span>
        {foe.kind === 'saga' && <span>Трофей: {foe.reward}</span>}
        {wins > 0 && <span>Перемог: {wins}</span>}
      </div>
      <button className="btn primary big" disabled={locked} onClick={onFight}>
        {locked ? 'Ще закрито' : 'До бою'}
      </button>
    </section>
  );
}

export function Campaign({ onFight, onBack }: { onFight: (foe: Foe) => void; onBack: () => void }) {
  const [progress] = useState<CampaignProgress>(loadProgress);
  const [sel, setSel] = useState<number | 'trial'>(() => progress.unlocked);
  const beaten = SAGA.filter((f) => (progress.wins[f.id] ?? 0) > 0).length;
  const trial = currentTrial(progress);
  const open = trialsOpen(progress);
  const selected = sel === 'trial' ? trial : SAGA[sel];

  return (
    <div className="screen saga">
      <h2 className="title-sm saga-head">Сага</h2>
      <p className="muted saga-sub">
        {sagaDone(progress) ? 'Сагу завершено. Чекають Випробування.' : `Переможено ${beaten} з ${SAGA.length}`}
      </p>
      <div className="saga-cols">
        <ol className="saga-path">
          {SAGA.map((f, i) => {
            const locked = i > progress.unlocked;
            const won = (progress.wins[f.id] ?? 0) > 0;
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
                    <b>{locked ? 'Невідомий' : f.name}</b>
                    <small>{f.title}</small>
                  </span>
                  {locked ? <span className="saga-lock" aria-label="закрито">ᛁ</span> : <RuneChips runes={f.runes} />}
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
                <b>Випробування</b>
                <small>
                  {open ? `Серія ${progress.streak} · рекорд ${progress.bestStreak}` : 'Після завершення Саги'}
                </small>
              </span>
              {open && <RuneChips runes={trial.runes} />}
            </button>
          </li>
        </ol>
        {sel === 'trial' && !open ? (
          <section className="menu-card saga-detail">
            <h3>Випробування</h3>
            <p className="saga-blurb">
              Нескінченна низка суперників, кожен новий і трохи сильніший за попереднього. Відкриється, коли здолаєш
              останнього героя Саги.
            </p>
          </section>
        ) : (
          <div className="saga-detail-wrap">
            {sel === 'trial' && (
              <p className="saga-streak">
                Серія: <b>{progress.streak}</b> · рекорд: <b>{progress.bestStreak}</b>
              </p>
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
        Назад
      </button>
    </div>
  );
}
