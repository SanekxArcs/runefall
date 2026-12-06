import { useEffect, useLayoutEffect, useRef } from 'react';
import { DICE } from '../engine/data';
import type { Die } from '../engine/engine';
import { FaceGlyph } from './icons';

const FACE_ROT = [
  'rotateX(0deg) rotateY(0deg)',
  'rotateY(180deg)',
  'rotateY(-90deg)',
  'rotateY(90deg)',
  'rotateX(-90deg)',
  'rotateX(90deg)',
];
const SIDE = ['front', 'back', 'right', 'left', 'top', 'bottom'];

export type Mark = 'attack' | 'block' | 'gold' | 'steal' | 'target' | 'pierce' | null;

interface Props {
  index: number;
  die: Die;
  x: number;
  y: number;
  rot: number;
  /** Top-left position a die would have at the bowl's centre, for the swirl. */
  bowl: { x: number; y: number };
  selected: boolean;
  kept: boolean;
  clickable: boolean;
  shattered: boolean;
  mark: Mark;
  onClick?: () => void;
  innerRef?: (el: HTMLDivElement | null) => void;
  onLanded?: () => void;
}

export function Die3D(p: Props) {
  const cube = useRef<HTMLDivElement>(null);
  const pos = useRef<HTMLDivElement>(null);
  const lastRoll = useRef(p.die.rollId);
  const faces = DICE[p.index];

  useLayoutEffect(() => {
    if (p.die.rollId === lastRoll.current || p.die.face < 0) {
      lastRoll.current = p.die.rollId;
      return;
    }
    lastRoll.current = p.die.rollId;
    const final = FACE_ROT[p.die.face];
    const r = () => Math.floor(Math.random() * 3 + 2) * 360 + Math.random() * 180;
    const delay = p.index * 45 + Math.random() * 60;
    cube.current?.animate(
      [
        { transform: `rotateX(${r()}deg) rotateY(${r()}deg) rotateZ(${r()}deg)` },
        { transform: `rotateX(${r() / 3}deg) rotateY(${r() / 4}deg) rotateZ(40deg)`, offset: 0.55 },
        { transform: `${final} rotateZ(8deg)`, offset: 0.85 },
        { transform: final },
      ],
      { duration: 1150, delay, easing: 'cubic-bezier(.2,.7,.3,1)', fill: 'backwards' },
    );
    // Swirl around the bowl wall before settling.
    const th = Math.random() * Math.PI * 2;
    const spinDir = Math.random() < 0.5 ? 1 : -1;
    const pt = (a: number, r: number) => {
      const ang = th + spinDir * a;
      return `${p.bowl.x + Math.cos(ang) * r - p.x}px, ${p.bowl.y + Math.sin(ang) * r - p.y}px`;
    };
    pos.current?.animate(
      [
        { transform: `translate(${pt(0, 88)}) rotate(${p.rot - 200}deg) scale(1.6)`, opacity: 0 },
        { transform: `translate(${pt(1.6, 84)}) rotate(${p.rot - 120}deg) scale(1.1)`, opacity: 1, offset: 0.3 },
        { transform: `translate(${pt(3.1, 80)}) rotate(${p.rot - 50}deg) scale(1)`, offset: 0.55 },
        { transform: `translate(${pt(4.3, 60)}) rotate(${p.rot - 15}deg) scale(1)`, offset: 0.75 },
        { transform: `translate(0, 0) rotate(${p.rot}deg) scale(1)` },
      ],
      { duration: 1150, delay, easing: 'cubic-bezier(.3,.6,.35,1)', fill: 'backwards' },
    );
    const t = setTimeout(() => p.onLanded?.(), 900 + delay);
    return () => clearTimeout(t);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [p.die.rollId]);

  useEffect(() => {
    p.innerRef?.(pos.current);
    return () => p.innerRef?.(null);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);

  if (p.die.face < 0) return null;
  const cls = [
    'die-pos',
    p.selected && 'selected',
    p.kept && 'kept',
    p.clickable && 'clickable',
    p.shattered && 'shattered',
    p.mark && `mark-${p.mark}`,
  ]
    .filter(Boolean)
    .join(' ');

  return (
    <div
      ref={pos}
      className={cls}
      style={{ left: p.x, top: p.y, transform: `rotate(${p.rot}deg)` }}
      onClick={p.clickable ? p.onClick : undefined}
      role={p.clickable ? 'button' : undefined}
      aria-label={faces[p.die.face].kind}
    >
      <div className="die-shadow" />
      <div className="die-scene">
        <div ref={cube} className="cube" style={{ transform: FACE_ROT[p.die.face] }}>
          {faces.map((fc, i) => (
            <div key={i} className={`face ${SIDE[i]} ${fc.gold ? 'gold' : ''}`}>
              <div className="glyph">
                <FaceGlyph kind={fc.kind} />
              </div>
            </div>
          ))}
        </div>
      </div>
      {p.shattered && <div className="crack" />}
    </div>
  );
}
