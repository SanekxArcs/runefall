import { useEffect, useState } from 'react';
import { Icon } from './icons';
import { TABLES, getTable, onTable, setTable } from './prefs';
import { getSound, onSound, setSound, sfx } from './sound';

export function Settings({ onClose, onLeave }: { onClose: () => void; onLeave?: () => void }) {
  const [snd, setSnd] = useState(getSound());
  const [table, setT] = useState(getTable());
  useEffect(() => onSound(() => setSnd(getSound())), []);
  useEffect(() => onTable(setT), []);

  return (
    <div className="modal" onClick={onClose}>
      <div className="modal-card settings" onClick={(e) => e.stopPropagation()}>
        <button className="close" onClick={onClose} aria-label="Закрити">
          ×
        </button>
        <h2>Налаштування</h2>

        <section>
          <h4>Звук</h4>
          <div className="set-row">
            <button className={`toggle ${snd.sfx ? 'on' : ''}`} onClick={() => setSound({ sfx: !snd.sfx })} aria-pressed={snd.sfx}>
              <Icon name={snd.sfx ? 'speaker' : 'speakerOff'} />
              Ефекти
            </button>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={snd.sfxVol}
              disabled={!snd.sfx}
              aria-label="Гучність ефектів"
              onChange={(e) => setSound({ sfxVol: Number(e.target.value) })}
              onPointerUp={() => sfx.select()}
            />
          </div>
          <div className="set-row">
            <button className={`toggle ${snd.music ? 'on' : ''}`} onClick={() => setSound({ music: !snd.music })} aria-pressed={snd.music}>
              <Icon name="music" />
              Музика і камін
            </button>
            <input
              type="range"
              min={0}
              max={1}
              step={0.05}
              value={snd.musicVol}
              disabled={!snd.music}
              aria-label="Гучність музики"
              onChange={(e) => setSound({ musicVol: Number(e.target.value) })}
            />
          </div>
        </section>

        <section>
          <h4>Стіл</h4>
          <div className="tables">
            {TABLES.map((t) => (
              <button
                key={t.id}
                className={`table-pick ${table === t.id ? 'on' : ''}`}
                onClick={() => {
                  sfx.select();
                  setTable(t.id);
                }}
              >
                <i style={{ background: t.swatch }} />
                {t.name}
              </button>
            ))}
          </div>
          <p className="muted small">Стіл кожен обирає для себе: суперник бачить свій.</p>
        </section>

        <div className="settings-foot">
          {onLeave && (
            <button className="btn ghost dark" onClick={onLeave}>
              <Icon name="exit" className="btn-ico" /> Вийти в меню
            </button>
          )}
          <button className="btn primary" onClick={onClose}>
            Готово
          </button>
        </div>
      </div>
    </div>
  );
}
