import { forwardRef } from 'react';
import { MAX_HP, POWERS, PowerId } from '../engine/data';
import { TokenGlyph } from './icons';

export const HealthStones = forwardRef<HTMLDivElement, { hp: number; flip?: boolean }>(function HealthStones(
  { hp, flip },
  ref,
) {
  return (
    <div ref={ref} className={`stones ${flip ? 'flip' : ''}`} title={`Здоров'я: ${hp}`}>
      {Array.from({ length: MAX_HP }, (_, i) => (
        <span key={i} className={`stone ${i < hp ? 'alive' : 'lost'}`} style={{ ['--i' as string]: i }} />
      ))}
      <b className="hp-num">{hp}</b>
    </div>
  );
});

export const TokenPile = forwardRef<HTMLDivElement, { n: number }>(function TokenPile({ n }, ref) {
  return (
    <div ref={ref} className="tokens" title={`Жетони: ${n}`}>
      <div className="token-stack">
        {Array.from({ length: Math.min(n, 6) }, (_, i) => (
          <span key={i} className="tok" style={{ ['--i' as string]: i }}>
            <TokenGlyph />
          </span>
        ))}
        {n === 0 && <span className="tok empty" />}
      </div>
      <b key={n} className="tok-num">
        {n}
      </b>
    </div>
  );
});

interface TabletProps {
  id: PowerId;
  size?: 'sm' | 'md' | 'lg';
  chosen?: boolean;
  dim?: boolean;
  selectedLevel?: number | null;
  onPickLevel?: (lvl: 0 | 1 | 2) => void;
  onClick?: () => void;
  affordable?: number;
  hidden?: boolean;
  glow?: boolean;
}

export const Tablet = forwardRef<HTMLDivElement, TabletProps>(function Tablet(p, ref) {
  const def = POWERS[p.id];
  if (p.hidden) {
    return (
      <div ref={ref} className={`tablet ${p.size ?? 'sm'} back ${p.glow ? 'glow' : ''}`}>
        <div className="rune">ᛟ</div>
      </div>
    );
  }
  return (
    <div
      ref={ref}
      className={`tablet ${p.size ?? 'sm'} ${p.chosen ? 'chosen' : ''} ${p.dim ? 'dim' : ''} ${p.glow ? 'glow' : ''} ${p.onClick ? 'clickable' : ''}`}
      style={{ ['--hue' as string]: def.hue }}
      onClick={p.onClick}
    >
      <div className="rune">{def.rune}</div>
      <div className="t-name">{def.name}</div>
      {p.size === 'lg' && <div className="t-epithet">{def.epithet}</div>}
      <div className="t-timing">{def.timing === 'pre' ? 'до бою' : 'після бою'}</div>
      {p.size === 'md' && (
        <>
          <div className="t-epithet">{def.epithet}</div>
          <div className="t-desc">{def.describe(def.values.join(' / '))}</div>
          <div className="t-costs">
            <TokenGlyph /> {def.costs.join(' / ')}
          </div>
        </>
      )}
      {p.size === 'lg' && (
        <div className="levels">
          {def.costs.map((c, i) => {
            const lvl = i as 0 | 1 | 2;
            const too = p.affordable !== undefined && c > p.affordable;
            return (
              <button
                key={i}
                type="button"
                className={`lvl ${p.selectedLevel === i ? 'on' : ''} ${too ? 'too' : ''}`}
                disabled={!p.onPickLevel}
                onClick={(e) => {
                  e.stopPropagation();
                  p.onPickLevel?.(lvl);
                }}
              >
                <span className="cost">
                  <TokenGlyph /> {c}
                </span>
                <span className="eff">{def.describe(def.values[i])}</span>
              </button>
            );
          })}
        </div>
      )}
    </div>
  );
});
