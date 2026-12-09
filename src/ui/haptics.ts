// Short vibrations on phones for the moments that matter: your roll starts, you take a hit, the
// duel is decided. Off when the device can't vibrate, when the player turned it off, or while the
// tab is hidden.
//
// Android (and other browsers with navigator.vibrate) get the exact pattern. iOS Safari has no
// vibrate(); there `web-haptics` toggles a hidden `<input type=checkbox switch>` (Safari 17.4+),
// which Safari answers with a native tick. That trick only works inside a tap handler, so on iOS
// only the `gesture` buzzes (own roll, keep, pick) are played and the rest are skipped.
import { WebHaptics } from 'web-haptics';
import { getHaptics } from './prefs';

const hasVibrate = () => typeof navigator !== 'undefined' && typeof navigator.vibrate === 'function';

/** iPhone / iPad (iPadOS reports itself as a Mac with touch). */
const isIOS = () =>
  typeof navigator !== 'undefined' &&
  (/iPad|iPhone|iPod/.test(navigator.userAgent) || (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1));

/** Safari 17.4+ knows the `switch` checkbox; older iOS has nothing to tick. */
const hasSwitch = () => {
  if (typeof HTMLInputElement === 'undefined') return false;
  if ('switch' in HTMLInputElement.prototype) return true;
  const m = /OS (\d+)_(\d+)/.exec(navigator.userAgent);
  return !!m && (+m[1] > 17 || (+m[1] === 17 && +m[2] >= 4));
};

/** iOS without vibrate(), but with the switch tick. */
const iosTick = () => !hasVibrate() && isIOS() && hasSwitch();

/** True when this device can buzz at all (Settings hides the switch otherwise). */
export const canVibrate = () => hasVibrate() || iosTick();

let lib: WebHaptics | null = null;

function buzz(pattern: number | number[], gesture = false) {
  if (!getHaptics() || document.hidden) return;
  try {
    if (hasVibrate()) navigator.vibrate(pattern);
    else if (gesture && iosTick()) {
      lib ??= new WebHaptics();
      // full intensity: the pattern plays as given (lower values chop it into pulses)
      void lib.trigger(pattern, { intensity: 1 });
    }
  } catch {
    /* ignore */
  }
}

export const haptic = {
  /** A tiny tick: your dice leave your hand (call from the tap). */
  roll: () => buzz(8, true),
  /** A light tick for a tap: keep a die, end the throw, pick a rune or a coin side (call from the tap). */
  tap: () => buzz(6, true),
  /** The Settings switch was turned on: one firm pulse so the player feels it (call from the tap). */
  test: () => buzz(30, true),
  /** You take a hit. */
  hit: () => buzz(30),
  /** You won: two quick pulses and a long one. */
  win: () => buzz([50, 60, 50, 60, 160]),
  /** You lost: one heavy pulse fading out. */
  lose: () => buzz([220, 90, 110]),
  /** Someone fell, nobody in particular is "you" (hotseat). */
  ko: () => buzz([120, 70, 120]),
};
