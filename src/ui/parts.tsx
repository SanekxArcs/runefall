import { forwardRef, useEffect, useRef, useState } from 'react';
import { MAX_HP, POWERS, PowerId, isPreCombat } from '../engine/data';
import { TokenGlyph } from './icons';

export const HealthStones = forwardRef<HTMLDivElement, { hp: number }>(function HealthStones({ hp }, ref) {
  // Gems that just broke or just grew back get a short animation.
  const prev = useRef(hp);
  const [fx, setFx] = useState<{ lo: number; hi: number; kind: 'break' | 'heal' } | null>(null);
  useEffect(() => {
    if (hp === prev.current) return;
    const kind = hp < prev.current ? 'break' : 'heal';
    setFx({ lo: Math.min(hp, prev.current), hi: Math.max(hp, prev.current), kind });
    prev.current = hp;
    const t = setTimeout(() => setFx(null), 900);
    return () => clearTimeout(t);
  }, [hp]);
  const anim = (i: number) => (fx && i >= fx.lo && i < fx.hi ? (fx.kind === 'break' ? 'breaking' : 'healing') : '');
  return (
    <div ref={ref} className="stones" title={`Здоровʼя: ${hp}`}>
      <div className="gem-pile">
        {Array.from({ length: MAX_HP }, (_, i) => (
          <span key={i} className={`gem ${i < hp ? 'alive' : 'lost'} g${i % 4} ${anim(i)}`} style={{ ['--i' as string]: i }} />
        ))}
      </div>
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

/** Small carved stone tablet that sits next to a player. */
export const Tablet = forwardRef<
  HTMLDivElement,
  { id: PowerId; chosen?: boolean; dim?: boolean; glow?: boolean; level?: number | null; onClick?: () => void }
>(function Tablet(p, ref) {
  const def = POWERS[p.id];
  return (
    <div
      ref={ref}
      className={`tablet ${p.chosen ? 'chosen' : ''} ${p.dim ? 'dim' : ''} ${p.glow ? 'glow' : ''}`}
      style={{ ['--hue' as string]: def.hue }}
      title={`${def.name}: ${def.text}`}
      onClick={p.onClick}
    >
      <div className="tab-arch">
        <span className="rune">{def.rune}</span>
      </div>
      <div className="plate">{def.name}</div>
      {p.level != null && <div className="tab-level">{'ᛁ'.repeat(p.level + 1)}</div>}
    </div>
  );
});

interface CardProps {
  id: PowerId;
  selected?: boolean;
  level?: number | null;
  onPickLevel?: (lvl: 0 | 1 | 2) => void;
  onClick?: () => void;
  affordable?: number;
  compact?: boolean;
  dense?: boolean;
}

/** Power card: name, effect, priority, and the three cost tiers. */
export function FavorCard(p: CardProps) {
  const def = POWERS[p.id];
  return (
    <div
      className={`card ${p.selected ? 'selected' : ''} ${p.onClick ? 'clickable' : ''} ${p.compact ? 'compact' : ''} ${p.dense ? 'dense' : ''}`}
      style={{ ['--hue' as string]: def.hue }}
      onClick={p.onClick}
    >
      <span className="corner tl" />
      <span className="corner tr" />
      <span className="corner bl" />
      <span className="corner br" />
      <div className="card-head">
        <span className="card-rune">{def.rune}</span>
        <h4>{def.name}</h4>
      </div>
      <p className="card-text">{def.text}</p>
      <div className="card-prio">
        <span>Пріоритет: {def.priority}</span>
        <small>{isPreCombat(p.id) ? 'до бою' : 'після бою'}</small>
      </div>
      <div className="card-levels">
        {def.costs.map((c, i) => {
          const lvl = i as 0 | 1 | 2;
          const too = p.affordable !== undefined && c > p.affordable;
          const Tag = p.onPickLevel ? 'button' : 'div';
          return (
            <Tag
              key={i}
              type={p.onPickLevel ? 'button' : undefined}
              className={`card-lvl ${p.level === i ? 'on' : ''} ${too ? 'too' : ''}`}
              onClick={
                p.onPickLevel
                  ? (e: React.MouseEvent) => {
                      e.stopPropagation();
                      p.onPickLevel!(lvl);
                    }
                  : undefined
              }
            >
              <span className="cost">
                {c}
                <TokenGlyph />
              </span>
              <span className="eff">{def.level(def.values[i])}</span>
            </Tag>
          );
        })}
      </div>
    </div>
  );
}
