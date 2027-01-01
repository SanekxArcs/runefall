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

/** Padlock, filled with currentColor (closed Saga steps). */
export function LockIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className={className}>
      <path d="M8 10V7.5a4 4 0 0 1 8 0V10" fill="none" stroke="currentColor" strokeWidth="2.4" strokeLinecap="round" />
      <rect x="4.5" y="10" width="15" height="11" rx="2.5" fill="currentColor" />
      <path d="M12 13.6v3.6" stroke="#1a0f07" strokeWidth="2.2" strokeLinecap="round" />
    </svg>
  );
}

/** Five-pointed star, filled with currentColor (achievement medal). */
export function StarIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className={className}>
      <path d="M12 2.6l2.8 6.1 6.6.7-4.9 4.5 1.4 6.6L12 17.2l-5.9 3.3 1.4-6.6-4.9-4.5 6.6-.7z" fill="currentColor" />
    </svg>
  );
}

/** Speech bubble, filled with currentColor (online quick reactions). */
export function SpeechIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className={className}>
      <path d="M4 4.5h16a1.5 1.5 0 0 1 1.5 1.5v9.5A1.5 1.5 0 0 1 20 17h-9.2L6 20.8V17H4a1.5 1.5 0 0 1-1.5-1.5V6A1.5 1.5 0 0 1 4 4.5z" fill="currentColor" />
      <circle cx="8" cy="10.8" r="1.3" fill="#1a0f07" />
      <circle cx="12" cy="10.8" r="1.3" fill="#1a0f07" />
      <circle cx="16" cy="10.8" r="1.3" fill="#1a0f07" />
    </svg>
  );
}

/** A battery, for the switch that shows the charge. */
export function BatteryIcon({ className }: { className?: string }) {
  return (
    <svg viewBox="0 0 24 24" aria-hidden className={className}>
      <rect x="2" y="7" width="17" height="10" rx="2.5" fill="none" stroke="currentColor" strokeWidth="1.8" />
      <rect x="20.4" y="10" width="2" height="4" rx="1" fill="currentColor" />
      <rect x="4.4" y="9.4" width="8" height="5.2" rx="1" fill="currentColor" />
    </svg>
  );
}
