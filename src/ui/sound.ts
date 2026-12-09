// Sound: recorded effects (Kenney, CC0), tavern music and a crackling hearth (OpenGameArt, CC0).
// Effects are decoded into Web Audio buffers on first use; music streams through media elements.
// A couple of sounds with no good recording (the battle horn, rune shimmer) are synthesised.

type Group =
  | 'roll' | 'die' | 'shake' | 'clack' | 'select' | 'token' | 'steal' | 'chop' | 'punch' | 'clang' | 'glass'
  | 'thud' | 'ting' | 'bell' | 'fail' | 'page' | 'card' | 'draw' | 'coinland' | 'ui';

const FILES: Record<Group, string[]> = {
  roll: ['roll-1', 'roll-2', 'roll-3'],
  die: ['die-1', 'die-2', 'die-3', 'die-4'],
  shake: ['shake-1', 'shake-2'],
  clack: ['clack-0', 'clack-1', 'clack-2', 'clack-3', 'clack-4'],
  select: ['select-1', 'select-2', 'select-3'],
  token: ['token-1', 'token-2', 'token-3', 'token-4'],
  steal: ['steal-1', 'steal-2'],
  chop: ['chop-1'],
  punch: ['punch-0', 'punch-1', 'punch-2'],
  clang: ['clang-0', 'clang-1', 'clang-2'],
  glass: ['glass-0', 'glass-1', 'glass-2'],
  thud: ['thud-0', 'thud-1', 'thud-2'],
  ting: ['ting-0', 'ting-1', 'ting-2'],
  bell: ['bell-1', 'bell-2'],
  fail: ['fail-1'],
  page: ['page-1', 'page-2'],
  card: ['card-1', 'card-2', 'card-3'],
  draw: ['draw-1'],
  coinland: ['coinland-1', 'coinland-2'],
  ui: ['ui-1', 'ui-2', 'ui-3'],
};

const TRACKS = ['kings-feast', 'vikings-at-shore', 'ditty-at-the-camp'];
const BASE = `${import.meta.env.BASE_URL}audio/`;

// ---------- settings ----------

export interface SoundSettings {
  sfx: boolean;
  music: boolean;
  sfxVol: number;
  musicVol: number;
}
const KEY = 'runefall-sound';
/** Bumped when stored settings need a migration (2: music default 0.45 -> 0.6). */
const SETTINGS_VERSION = 2;
const OLD_MUSIC_DEFAULT = 0.45;
const DEFAULTS: SoundSettings = { sfx: true, music: true, sfxVol: 0.8, musicVol: 0.6 };

const isVol = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0 && v <= 1;
/** Keeps only well-formed values (finite volumes in 0..1, real booleans); anything else falls back. */
function sanitize(raw: unknown, fallback: SoundSettings): SoundSettings {
  const o = (raw && typeof raw === 'object' ? raw : {}) as Record<string, unknown>;
  return {
    sfx: typeof o.sfx === 'boolean' ? o.sfx : fallback.sfx,
    music: typeof o.music === 'boolean' ? o.music : fallback.music,
    sfxVol: isVol(o.sfxVol) ? o.sfxVol : fallback.sfxVol,
    musicVol: isVol(o.musicVol) ? o.musicVol : fallback.musicVol,
  };
}

function saveSettings() {
  try {
    localStorage.setItem(KEY, JSON.stringify({ ...settings, v: SETTINGS_VERSION }));
  } catch {
    /* ignore */
  }
}

function loadSettings(): SoundSettings {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) {
      const parsed: unknown = JSON.parse(raw);
      const s = sanitize(parsed, DEFAULTS);
      const v = parsed && typeof parsed === 'object' ? (parsed as { v?: unknown }).v : undefined;
      if (v !== SETTINGS_VERSION) {
        // one-time migration: the old music default sounded too quiet next to the effects
        if (s.musicVol === OLD_MUSIC_DEFAULT) s.musicVol = DEFAULTS.musicVol;
        try {
          localStorage.setItem(KEY, JSON.stringify({ ...s, v: SETTINGS_VERSION }));
        } catch {
          /* ignore */
        }
      }
      return s;
    }
    // older versions only stored a mute flag
    if (localStorage.getItem('runefall-muted') === '1') return { ...DEFAULTS, sfx: false, music: false };
  } catch {
    /* storage blocked or bad JSON */
  }
  return { ...DEFAULTS };
}
let settings = loadSettings();
const listeners = new Set<() => void>();

// What effects/music were set to before the quick mute button silenced both, so unmuting
// restores exactly that (and doesn't switch on music the player had turned off).
const PREMUTE_KEY = 'runefall-premute';
type Premute = { sfx: boolean; music: boolean };
function loadPremute(): Premute | null {
  try {
    const raw = localStorage.getItem(PREMUTE_KEY);
    const p: unknown = raw ? JSON.parse(raw) : null;
    if (!p || typeof p !== 'object') return null;
    const { sfx: a, music: b } = p as Record<string, unknown>;
    return typeof a === 'boolean' && typeof b === 'boolean' ? { sfx: a, music: b } : null;
  } catch {
    return null;
  }
}
function savePremute(p: Premute | null) {
  premute = p;
  try {
    if (p) localStorage.setItem(PREMUTE_KEY, JSON.stringify(p));
    else localStorage.removeItem(PREMUTE_KEY);
  } catch {
    /* ignore */
  }
}
let premute = loadPremute();

export const getSound = () => settings;
export function setSound(patch: Partial<SoundSettings>) {
  // a manual change of the toggles in the settings forgets the quick-mute memory
  if ('sfx' in patch || 'music' in patch) savePremute(null);
  writeSound(patch);
}
function writeSound(patch: Partial<SoundSettings>) {
  settings = sanitize({ ...settings, ...patch }, settings);
  saveSettings();
  applyGains();
  if (settings.music) {
    // the music tracks are only fetched once music is wanted (this runs from the settings click)
    if (unlocked) primeDeck();
    startMusic();
  } else stopMusic();
  if (settings.sfx) prefetchAll();
  listeners.forEach((f) => f());
}
export function onSound(f: () => void) {
  listeners.add(f);
  return () => {
    listeners.delete(f);
  };
}
/** Kept for the quick mute button: true when both effects and music are off. */
export const isMuted = () => !settings.sfx && !settings.music;
export function setMuted(m: boolean) {
  if (m) {
    if (isMuted()) return;
    savePremute({ sfx: settings.sfx, music: settings.music });
    writeSound({ sfx: false, music: false });
  } else {
    // nothing remembered (e.g. both were switched off in the settings): bring back the effects only
    const p = premute ?? { sfx: true, music: false };
    savePremute(null);
    writeSound(p.sfx || p.music ? p : { sfx: true });
  }
}

// ---------- audio graph ----------

let ctx: AudioContext | null = null;
let sfxBus: GainNode;
let musicBus: GainNode;
let ducked = false;

function ac() {
  if (!ctx) {
    ctx = new AudioContext();
    sfxBus = ctx.createGain();
    musicBus = ctx.createGain();
    // A gentle limiter on the effects only, so stacked hits don't clip. Music bypasses it:
    // sharing one compressor made the music pump under every hit. The compressor's automatic
    // makeup gain is small at these settings (~+2.7 dB vs ~+5.5 dB before); together with the
    // higher music default the overall loudness stays about where it was.
    const limiter = ctx.createDynamicsCompressor();
    limiter.threshold.value = -6;
    limiter.knee.value = 4;
    limiter.ratio.value = 4;
    limiter.attack.value = 0.002;
    limiter.release.value = 0.15;
    sfxBus.connect(limiter);
    limiter.connect(ctx.destination);
    musicBus.connect(ctx.destination);
    applyGains();
  }
  resume();
  return ctx;
}

/** Wakes the context up; iOS can leave it 'interrupted' after a call or Siri. */
function resume() {
  if (ctx && (ctx.state as string) !== 'running' && ctx.state !== 'closed') void ctx.resume().catch(() => undefined);
}

// sliders are linear 0..1; loudness is not, so square them for an even feel
const curve = (v: number) => Math.max(0, Math.min(1, v)) ** 2;

function applyGains() {
  if (!ctx) return;
  const t = ctx.currentTime;
  sfxBus.gain.setTargetAtTime(settings.sfx ? curve(settings.sfxVol) : 0, t, 0.05);
  musicBus.gain.setTargetAtTime(settings.music ? curve(settings.musicVol) * (ducked ? 0.45 : 1) : 0, t, ducked ? 0.25 : 0.3);
}

const buffers = new Map<string, AudioBuffer>();
const loading = new Map<string, Promise<void>>();
// raw files fetched ahead of the first gesture (fetching needs no gesture, decoding needs the context)
const raw = new Map<string, Promise<ArrayBuffer | null>>();
function fetchRaw(name: string) {
  let p = raw.get(name);
  if (!p) {
    p = fetch(`${BASE}sfx/${name}.mp3`)
      .then((r) => (r.ok ? r.arrayBuffer() : null))
      .catch(() => null);
    raw.set(name, p);
  }
  return p;
}
function load(name: string) {
  if (buffers.has(name) || loading.has(name)) return loading.get(name);
  const p = fetchRaw(name)
    .then((a) => (a ? ac().decodeAudioData(a) : null))
    .then((b) => void (b && buffers.set(name, b)))
    .catch(() => undefined);
  loading.set(name, p);
  return p;
}
function preloadAll() {
  for (const names of Object.values(FILES)) names.forEach(load);
}
let prefetched = false;
/** Downloads the effect files in the background so the very first tap already has its sound. */
function prefetchAll() {
  if (prefetched || typeof fetch === 'undefined') return;
  prefetched = true;
  for (const names of Object.values(FILES)) names.forEach(fetchRaw);
}

// Browsers only allow sound after a user gesture: unlock, preload and start music on the first one.
// For touch, pointerdown is NOT a user-activation event (only touchend/pointerup/click are), so
// the first pointerdown creates the context but its resume()/play() may be refused: every later
// gesture retries whatever is still stuck (suspended context, unprimed deck, paused track).
let unlocked = false;
function unlock() {
  if (unlocked) {
    // everything already runs: gestures have nothing left to retry
    if (settled()) return;
    resume();
    if (settings.music) {
      primeDeck();
      retryMusic();
    }
    return;
  }
  unlocked = true;
  // iOS: 'ambient' mixes with whatever the player is already listening to (their own music,
  // a podcast) instead of stopping it; note it also follows the silent switch.
  try {
    const nav = navigator as Navigator & { audioSession?: { type: string } };
    if ('audioSession' in navigator && nav.audioSession) nav.audioSession.type = 'ambient';
  } catch {
    /* not supported */
  }
  ac();
  preloadAll();
  if (settings.music) {
    primeDeck();
    startMusic();
  }
}
if (typeof window !== 'undefined') {
  // capture phase on window runs before any element's own handler (the 3D canvas plays a sound
  // on pointerdown), so the very first gesture already has a running context
  for (const ev of ['pointerdown', 'pointerup', 'touchend', 'click', 'keydown'] as const)
    window.addEventListener(ev, unlock, { capture: true, passive: true });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) {
      pauseMusic();
      cancelSfx(true);
    } else {
      resume();
      if (settings.music && unlocked) startMusic();
    }
  });
  if (settings.sfx) {
    const idle = (window as Window & { requestIdleCallback?: (f: () => void) => number }).requestIdleCallback;
    if (idle) idle(prefetchAll);
    else setTimeout(prefetchAll, 1500);
  }
}

// ---------- voices ----------

/** A sound that was started (or scheduled), so it can be counted and cut short. */
interface Voice {
  start: number;
  end: number;
  cut: (at: number, fade?: number) => void;
}
let voices: Voice[] = [];
/** Hard cap on simultaneous voices (counting each synth partial); phones choke on more. */
const MAX_VOICES = 16;
/** Stings (win/lose) may go over the cap a little, so their tails aren't cut off. */
const STING_VOICES = 24;
/** >0 while effects are being skipped: nothing may make a sound. */
let hush = 0;
/** >0 while an online call-back sound plays (turn, join, leave): allowed in a hidden tab. */
let urgent = 0;
/** >0 while a win/lose sting is being scheduled: uses the larger voice cap. */
let stinging = 0;
/** Bumped whenever pending sounds are cancelled, so late-loading ones don't sneak in afterwards. */
let epoch = 0;

/**
 * Whether a new sound may start now. Drops it while the tab is hidden, while effects are being
 * skipped, when too many voices already play, and when the context isn't running outside a
 * user gesture (a suspended context would queue them all and play them in one burst later).
 */
function canPlay(n = 1) {
  if (!settings.sfx || !unlocked || hush > 0) return false;
  const hidden = typeof document !== 'undefined' && document.hidden;
  // a hidden tab only lets the online call-backs through (they bring the player back)
  if (hidden && urgent <= 0) return false;
  const c = ac();
  if (c.state !== 'running') {
    // hidden: a suspended context would hold the sound and play it late, so drop it
    if (hidden) return false;
    const ua = (navigator as Navigator & { userActivation?: { isActive: boolean } }).userActivation;
    // inside a gesture resume() is already on its way: let this one through
    if (!ua || !ua.isActive) return false;
  }
  const now = c.currentTime;
  voices = voices.filter((v) => v.end > now);
  return voices.length + n <= (stinging > 0 ? STING_VOICES : MAX_VOICES);
}
function urgently(fn: () => void) {
  urgent++;
  try {
    fn();
  } finally {
    urgent--;
  }
}
/** Fades out the battle sounds still ringing (heal shimmer tails etc.), then plays a sting. */
function sting(fn: () => void) {
  if (!settings.sfx || !unlocked || hush > 0) return;
  fadeSfx();
  stinging++;
  try {
    fn();
  } finally {
    stinging--;
  }
}
/**
 * Notice chimes (toast, reward): they come rarely and must not be starved by a busy board or a
 * sting still ringing, so they get the larger voice cap too (without fading anything out).
 */
function chime(fn: () => void) {
  stinging++;
  try {
    fn();
  } finally {
    stinging--;
  }
}
function addVoice(start: number, end: number, gain: GainNode, nodes: AudioScheduledSourceNode[]) {
  voices.push({
    start,
    end,
    cut: (at, fade = 0.015) => {
      if (at < start) {
        // not started yet: drop it outright (cancelling its ramp would leave the gain at 1 -> a click)
        gain.gain.cancelScheduledValues(0);
        gain.gain.setValueAtTime(0, at);
        for (const n of nodes)
          try {
            n.stop(at);
          } catch {
            /* already stopped */
          }
        return;
      }
      gain.gain.cancelScheduledValues(at);
      gain.gain.setTargetAtTime(0, at, fade);
      for (const n of nodes)
        try {
          n.stop(at + fade * 6 + 0.01);
        } catch {
          /* already stopped */
        }
    },
  });
}

/**
 * Cuts every effect sound that is pending or still ringing (quick fade). Sounds started in this
 * very moment (e.g. the click of the skip button itself) are kept unless `all` is set.
 */
export function cancelSfx(all = false) {
  epoch++;
  if (!ctx) return;
  const now = ctx.currentTime;
  voices = voices.filter((v) => {
    if (v.end <= now) return false;
    if (!all && Math.abs(v.start - now) < 0.03) return true;
    v.cut(now);
    return false;
  });
}

/** Like cancelSfx(true) but with a softer fade (~0.1 s), for clearing the way before a sting. */
function fadeSfx() {
  epoch++;
  if (!ctx) return;
  const now = ctx.currentTime;
  for (const v of voices) if (v.end > now) v.cut(now, 0.04);
  voices = [];
}

/** Runs `fn` with all effect sounds suppressed (used while skipping animations to their end). */
export function withoutSfx<T>(fn: () => T): T {
  hush++;
  try {
    return fn();
  } finally {
    hush--;
  }
}

interface PlayOpts {
  vol?: number;
  rate?: number;
  delay?: number;
}
const lastPick = new Map<Group, number>();
// start times (context clock) of recent voices per group, to keep pile-ups from clipping
const recent = new Map<Group, number[]>();
const VOICE_WINDOW = 0.06;
const VOICE_LEVELS = [1, 0.75, 0.55]; // a 4th voice inside the window is dropped

function play(group: Group, o: PlayOpts = {}) {
  if (!canPlay()) return;
  const names = FILES[group];
  // never the same variant twice in a row
  let i = Math.floor(Math.random() * names.length);
  if (names.length > 1 && i === lastPick.get(group)) i = (i + 1) % names.length;
  lastPick.set(group, i);
  const buf = buffers.get(names[i]);
  if (buf) return start(group, buf, o);
  // not decoded yet (usually the very first sound): play it if it arrives almost at once
  const asked = performance.now();
  const ep = epoch;
  void load(names[i])?.then(() => {
    const late = (performance.now() - asked) / 1000;
    const b = buffers.get(names[i]);
    if (b && late <= 0.15 && ep === epoch && canPlay()) start(group, b, { ...o, delay: Math.max(0, (o.delay ?? 0) - late) });
  });
}

function start(group: Group, buf: AudioBuffer, o: PlayOpts) {
  const c = ac();
  const at = c.currentTime + (o.delay ?? 0);
  const times = (recent.get(group) ?? []).filter((t) => t > c.currentTime - VOICE_WINDOW);
  const near = times.filter((t) => Math.abs(t - at) < VOICE_WINDOW).length;
  recent.set(group, times);
  if (near >= VOICE_LEVELS.length) return;
  times.push(at);
  // groups with a single recording get a wider spread so repeats don't sound identical
  const single = FILES[group].length === 1;
  const spread = single ? 0.26 : 0.12;
  const src = c.createBufferSource();
  src.buffer = buf;
  const rate = (o.rate ?? 1) * (1 - spread / 2 + Math.random() * spread);
  src.playbackRate.value = rate;
  const g = c.createGain();
  g.gain.value = (o.vol ?? 1) * VOICE_LEVELS[near] * (single ? 0.85 + Math.random() * 0.15 : 1);
  src.connect(g).connect(sfxBus);
  src.start(at);
  addVoice(at, at + buf.duration / rate, g, [src]);
}

function tone(freq: number, dur: number, type: OscillatorType, gain: number, delay = 0, slide = 0) {
  if (!canPlay()) return;
  const c = ac();
  const o = c.createOscillator();
  o.type = type;
  const t = c.currentTime + delay;
  o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t + dur);
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + 0.02);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(sfxBus);
  o.start(t);
  o.stop(t + dur + 0.05);
  addVoice(t, t + dur + 0.05, g, [o]);
}

/** A war horn: two detuned saws through a soft low-pass, with a slow swell and a little vibrato. */
function horn(base: number, dur: number, delay = 0, level = 0.11) {
  if (!canPlay(3)) return;
  const c = ac();
  const t = c.currentTime + delay;
  const lp = c.createBiquadFilter();
  lp.type = 'lowpass';
  lp.frequency.setValueAtTime(300, t);
  lp.frequency.linearRampToValueAtTime(1100, t + 0.35);
  lp.frequency.linearRampToValueAtTime(700, t + dur);
  lp.Q.value = 2;
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(level, t + 0.3);
  g.gain.setValueAtTime(level, t + dur - 0.4);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  const vib = c.createOscillator();
  vib.frequency.value = 5;
  const vibAmt = c.createGain();
  vibAmt.gain.value = 1.5;
  vib.connect(vibAmt);
  const oscs: OscillatorNode[] = [vib];
  for (const [mul, det] of [
    [1, -6],
    [1, 7],
    [1.5, 0],
  ] as const) {
    const o = c.createOscillator();
    o.type = 'sawtooth';
    o.frequency.setValueAtTime(base * mul * 0.94, t);
    o.frequency.linearRampToValueAtTime(base * mul, t + 0.18);
    o.detune.value = det;
    vibAmt.connect(o.frequency);
    const og = c.createGain();
    og.gain.value = mul === 1 ? 0.5 : 0.25;
    o.connect(og).connect(lp);
    o.start(t);
    o.stop(t + dur + 0.1);
    oscs.push(o);
  }
  vib.start(t);
  vib.stop(t + dur + 0.1);
  lp.connect(g).connect(sfxBus);
  // three saws count as three voices
  for (let k = 0; k < 3; k++) addVoice(t, t + dur + 0.1, g, k ? [] : oscs);
}

/** A soft rising shimmer for runes. */
function shimmer(delay = 0) {
  [523, 659, 784, 1047].forEach((f, k) => tone(f, 0.9, 'sine', 0.035, delay + k * 0.06));
}

export const sfx = {
  roll(n = 6) {
    play('roll', { vol: 0.9 });
    if (n > 3) play('die', { vol: 0.6, delay: 0.18 });
  },
  clack() {
    play('clack', { vol: 0.7 });
  },
  select() {
    play('select', { vol: 0.8 });
  },
  ui() {
    play('ui', { vol: 0.5 });
  },
  card() {
    play('card', { vol: 0.8 });
  },
  page() {
    play('page', { vol: 0.7 });
  },
  hit(kind: 'axe' | 'arrow' | 'bolt' = 'axe') {
    if (kind === 'axe') {
      play('chop', { vol: 0.9 });
      play('punch', { vol: 0.55 });
    } else if (kind === 'arrow') play('thud', { vol: 0.9, rate: 1.2 });
    else play('punch', { vol: 0.7, rate: 1.3 });
  },
  gem() {
    play('glass', { vol: 0.45 });
  },
  heal() {
    shimmer();
  },
  block(kind: 'axe' | 'arrow' = 'axe') {
    if (kind === 'axe') play('clang', { vol: 0.75 });
    else play('ting', { vol: 0.8 });
  },
  arrow() {
    play('draw', { vol: 0.35, rate: 1.6 });
  },
  coin() {
    play('token', { vol: 0.7 });
  },
  steal() {
    play('steal', { vol: 0.85 });
  },
  power() {
    play('bell', { vol: 0.5 });
    shimmer(0.05);
  },
  fail() {
    play('fail', { vol: 0.6 });
    tone(196, 0.45, 'triangle', 0.05, 0.05, -80);
  },
  horn() {
    horn(110, 1.5);
    horn(110 * 1.5, 1.1, 0.25, 0.05);
  },
  coinFlick() {
    play('ting', { vol: 0.6, rate: 1.4 });
  },
  coinLand() {
    play('coinland', { vol: 0.8 });
  },
  shake() {
    play('shake', { vol: 0.6 });
  },
  /**
   * Victory sting: a rising horn call (fifth then octave) crowned with bells. Fades out battle
   * sounds still ringing first and has priority voices, so it's never clipped by the voice cap.
   */
  win() {
    sting(() => {
      horn(147, 0.7, 0, 0.09);
      horn(220, 0.7, 0.32, 0.08);
      horn(294, 1.4, 0.64, 0.1);
      play('bell', { vol: 0.55, delay: 0.66 });
      play('bell', { vol: 0.4, delay: 0.9, rate: 1.26 });
      shimmer(0.7);
    });
  },
  /** Defeat sting: a low falling horn over a heavy thud (same priority rules as win). */
  lose() {
    sting(() => {
      play('thud', { vol: 0.8, rate: 0.7 });
      horn(98, 0.9, 0.05, 0.09);
      horn(82.4, 1.8, 0.75, 0.09);
      tone(73.4, 1.6, 'triangle', 0.05, 0.8, -12);
    });
  },
  /** Soft, quiet chime when it becomes this player's turn. Also plays in a hidden tab. */
  turn() {
    // quiet, but still audible through a phone speaker
    urgently(() => {
      tone(880, 0.35, 'sine', 0.05);
      tone(1318.5, 0.5, 'sine', 0.04, 0.08);
    });
  },
  /** Online: the opponent joined (or came back). Also plays in a hidden tab. */
  join() {
    urgently(() => {
      tone(659, 0.3, 'sine', 0.035);
      tone(988, 0.45, 'sine', 0.03, 0.1);
    });
  },
  /** Online: the opponent left or the connection dropped. Also plays in a hidden tab. */
  leave() {
    urgently(() => {
      tone(523, 0.3, 'triangle', 0.04);
      tone(392, 0.5, 'triangle', 0.035, 0.14);
    });
  },
  /** Online quick reaction: a soft, quick two-note pop. */
  emote() {
    tone(784, 0.16, 'sine', 0.03);
    tone(1175, 0.22, 'sine', 0.022, 0.07);
  },
  /** Toast / notification: a soft, short, quiet bell (about a third of a normal effect). */
  toast() {
    chime(() => {
      play('bell', { vol: 0.3, rate: 1.5 });
      tone(1568, 0.35, 'sine', 0.018, 0.02);
    });
  },
  /** Cosmetic unlock / reward: a brighter bell with a quick rising sparkle. */
  reward() {
    chime(() => {
      play('bell', { vol: 0.4, rate: 1.26 });
      [1047, 1319, 1568, 2093].forEach((f, k) => tone(f, 0.45, 'sine', 0.028, 0.04 + k * 0.07));
    });
  },
};

/** Lowers the music (and silences the hearth) while a battle plays out; `false` brings it back. */
export function duckMusic(on: boolean) {
  if (ducked === on) return;
  ducked = on;
  applyGains();
  if (ctx && fireGain) fireGain.gain.setTargetAtTime(on ? 0 : FIRE_LEVEL, ctx.currentTime, on ? 0.2 : 0.8);
}

// ---------- music ----------

let deck: HTMLAudioElement[] = [];
let deckGain: GainNode[] = [];
let current = -1;
let trackIdx = Math.floor(Math.random() * TRACKS.length);
let fireSrc: AudioBufferSourceNode | null = null;
let fireBuf: AudioBuffer | null = null;
let fireGain: GainNode | null = null;
let playing = false;
let fadeTimer: ReturnType<typeof setTimeout> | undefined;

const FADE = 2.5;
const FIRE_LEVEL = 0.35;

function ensureDeck() {
  if (deck.length) return;
  const c = ac();
  for (let i = 0; i < 2; i++) {
    const a = new Audio();
    a.preload = 'auto';
    a.crossOrigin = 'anonymous';
    const src = c.createMediaElementSource(a);
    const g = c.createGain();
    g.gain.value = 0;
    src.connect(g).connect(musicBus);
    // a track that can't load (missing file, decode error) is not retried on every gesture
    a.addEventListener('error', () => {
      broken[i] = true;
      // the playing one: move on to the next track (a few times at most, so a dead server can't loop)
      if (i === current && playing && skips < TRACKS.length) {
        skips++;
        nextTrack();
      }
    });
    a.addEventListener('playing', () => {
      if (i === current) skips = 0;
    });
    a.addEventListener('timeupdate', () => {
      // start the next track a little before this one ends
      if (i === current && a.duration && a.duration - a.currentTime < FADE + 0.2) nextTrack();
    });
    deck.push(a);
    deckGain.push(g);
  }
}

/**
 * iOS only lets a media element start playing from a user gesture. The next track is started
 * later from 'timeupdate', so both deck elements get a muted play/pause during the unlock gesture.
 */
let deckPrimed = false;
// per element: primed once a play() really succeeded (a refused one is retried on the next gesture)
const primed = [false, false];
const priming = [false, false];
/** Per element: its source failed for a reason a gesture can't fix (error/404): not retried until it gets a new one. */
const broken = [false, false];
/** Tracks skipped in a row because they failed to load. */
let skips = 0;
/** play() was refused for some reason other than the missing gesture (NotAllowedError) or a pause (AbortError). */
const hopeless = (e: unknown) => {
  const n = (e as { name?: string } | null)?.name;
  return n !== 'NotAllowedError' && n !== 'AbortError';
};
/** Whether the unlock gestures have anything left to do: the context runs and the music (if on) really plays. */
function settled() {
  if (!ctx || ctx.state !== 'running') return false;
  if (!settings.music) return true;
  if (!playing || current < 0) return false;
  const a = deck[current];
  return primed.every((p, i) => p || broken[i]) && !!a && (broken[current] || (!a.paused && a.currentTime > 0));
}
function primeDeck() {
  // no track is downloaded until music is actually on
  if (deckPrimed || !settings.music) return;
  ensureDeck();
  deck.forEach((a, k) => {
    if (primed[k] || priming[k] || broken[k]) return;
    // already playing for real (time moved on): it obviously may play
    if (!a.paused && !a.muted && a.currentTime > 0) {
      primed[k] = true;
      deckPrimed = primed.every(Boolean);
      return;
    }
    if (!a.src) a.src = `${BASE}music/${TRACKS[(trackIdx + 1 + k) % TRACKS.length]}.mp3`;
    priming[k] = true;
    a.muted = true;
    a.play()
      .then(() => {
        primed[k] = true;
        deckPrimed = primed.every(Boolean);
        if (k !== current || !playing) a.pause();
      })
      .catch((e) => {
        if (hopeless(e)) broken[k] = true;
      })
      .finally(() => {
        priming[k] = false;
        a.muted = false;
      });
  });
}

/** From a gesture: the music should be playing but its element was refused earlier, so start it now. */
function retryMusic() {
  if (!playing || document.hidden || current < 0) return;
  const a = deck[current];
  if (a && a.src && a.paused && !a.ended && !broken[current]) {
    // the fade-in scheduled with the refused play() has long run out on the context clock:
    // start it again, so the track comes in softly instead of at full level
    const c = ac();
    const g = deckGain[current].gain;
    const t = c.currentTime;
    g.cancelScheduledValues(t);
    g.setValueAtTime(0.0001, t);
    g.linearRampToValueAtTime(1, t + FADE);
    const k = current;
    void a.play().catch((e) => {
      if (hopeless(e)) broken[k] = true;
    });
  }
}

function nextTrack() {
  if (!playing) return;
  const c = ac();
  const prev = current;
  current = current === 0 ? 1 : 0;
  trackIdx = (trackIdx + 1) % TRACKS.length;
  const a = deck[current];
  a.src = `${BASE}music/${TRACKS[trackIdx]}.mp3`;
  // a new source: whatever failed with the old one may work now
  broken[current] = false;
  a.currentTime = 0;
  const k = current;
  void a.play().catch((e) => {
    if (hopeless(e)) broken[k] = true;
  });
  const t = c.currentTime;
  deckGain[current].gain.cancelScheduledValues(t);
  deckGain[current].gain.setValueAtTime(0.0001, t);
  deckGain[current].gain.linearRampToValueAtTime(1, t + FADE);
  if (prev >= 0) {
    deckGain[prev].gain.cancelScheduledValues(t);
    deckGain[prev].gain.setValueAtTime(deckGain[prev].gain.value, t);
    deckGain[prev].gain.linearRampToValueAtTime(0, t + FADE);
    const old = deck[prev];
    clearTimeout(fadeTimer);
    fadeTimer = setTimeout(() => old.pause(), FADE * 1000 + 100);
  }
}

async function startFire() {
  const c = ac();
  if (fireSrc) return;
  if (!fireBuf) {
    try {
      const r = await fetch(`${BASE}music/fire.mp3`);
      fireBuf = await c.decodeAudioData(await r.arrayBuffer());
    } catch {
      return;
    }
  }
  if (!playing || fireSrc) return;
  const s = c.createBufferSource();
  s.buffer = fireBuf;
  s.loop = true;
  // skip the encoder padding at both ends so the loop has no gap
  s.loopStart = 0.06;
  s.loopEnd = fireBuf.duration - 0.06;
  const g = c.createGain();
  g.gain.value = ducked ? 0 : FIRE_LEVEL;
  s.connect(g).connect(musicBus);
  s.start(c.currentTime, 0.06);
  fireSrc = s;
  fireGain = g;
}

function startMusic() {
  if (!unlocked || playing || document.hidden) return;
  ac();
  ensureDeck();
  playing = true;
  void startFire();
  if (current >= 0 && deck[current].src && !deck[current].ended) {
    void deck[current].play().catch(() => undefined);
    const t = ac().currentTime;
    deckGain[current].gain.setTargetAtTime(1, t, 0.4);
  } else nextTrack();
}

function pauseMusic() {
  if (!playing) return;
  playing = false;
  deck.forEach((a) => a.pause());
  fireSrc?.stop();
  fireSrc = null;
  fireGain = null;
}

function stopMusic() {
  pauseMusic();
}
