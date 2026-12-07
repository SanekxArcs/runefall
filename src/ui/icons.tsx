import type { FaceKind } from '../engine/data';
import { ICON, IconName } from './gameIcons';

/** Dice face glyph, filled with currentColor. */
export function FaceGlyph({ kind }: { kind: FaceKind }) {
  return <Icon name={kind} />;
}

/** A game-icons.net icon, filled with currentColor. */
export function Icon({ name, className }: { name: IconName; className?: string }) {
  return (
    <svg viewBox="0 0 512 512" aria-hidden className={className}>
      <path d={ICON[name]} fill="currentColor" />
    </svg>
  );
}

export function TokenGlyph() {
  return (
    <svg viewBox="0 0 100 100" aria-hidden>
      <circle cx="50" cy="50" r="44" fill="url(#tokgrad)" stroke="#6b4a10" strokeWidth="4" />
      <circle cx="50" cy="50" r="33" fill="none" stroke="#7a5512" strokeWidth="2" opacity=".6" />
      <path d="M50 26v48M50 40l-12-12M50 40l12-12" stroke="#5a3d0a" strokeWidth="6" strokeLinecap="round" fill="none" />
      <defs>
        <radialGradient id="tokgrad" cx="35%" cy="30%">
          <stop offset="0" stopColor="#fff1b8" />
          <stop offset=".5" stopColor="#e0b040" />
          <stop offset="1" stopColor="#9a6c14" />
        </radialGradient>
      </defs>
    </svg>
  );
}
