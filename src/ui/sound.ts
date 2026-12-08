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
const DEFAULTS: SoundSettings = { sfx: true, music: true, sfxVol: 0.8, musicVol: 0.45 };

function loadSettings(): SoundSettings {
  try {
    const raw = localStorage.getItem(KEY);
    if (raw) return { ...DEFAULTS, ...JSON.parse(raw) };
    // older versions only stored a mute flag
    if (localStorage.getItem('runefall-muted') === '1') return { ...DEFAULTS, sfx: false, music: false };
  } catch {
    /* storage blocked */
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
    return raw ? (JSON.parse(raw) as Premute) : null;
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
  settings = { ...settings, ...patch };
  try {
    localStorage.setItem(KEY, JSON.stringify(settings));
  } catch {
    /* ignore */
  }
  applyGains();
  if (settings.music) startMusic();
  else stopMusic();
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
    // a gentle limiter on the master so stacked hits and music don't clip
    const master = ctx.createDynamicsCompressor();
    master.threshold.value = -10;
    master.knee.value = 6;
    master.ratio.value = 12;
    master.attack.value = 0.003;
    master.release.value = 0.25;
    sfxBus.connect(master);
    musicBus.connect(master);
    master.connect(ctx.destination);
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
function load(name: string) {
  if (buffers.has(name) || loading.has(name)) return loading.get(name);
  const p = fetch(`${BASE}sfx/${name}.mp3`)
    .then((r) => r.arrayBuffer())
    .then((a) => ac().decodeAudioData(a))
    .then((b) => void buffers.set(name, b))
    .catch(() => undefined);
  loading.set(name, p);
  return p;
}
function preloadAll() {
  for (const names of Object.values(FILES)) names.forEach(load);
}

// Browsers only allow sound after a user gesture: unlock, preload and start music on the first one.
let unlocked = false;
function unlock() {
  if (unlocked) {
    resume();
    return;
  }
  unlocked = true;
  // iOS: play through the silent switch like a game, not like a ringtone
  try {
    const nav = navigator as Navigator & { audioSession?: { type: string } };
    if ('audioSession' in navigator && nav.audioSession) nav.audioSession.type = 'playback';
  } catch {
    /* not supported */
  }
  ac();
  preloadAll();
  primeDeck();
  if (settings.music) startMusic();
}
if (typeof window !== 'undefined') {
  for (const ev of ['pointerdown', 'keydown', 'touchend'] as const) window.addEventListener(ev, unlock, { once: false, passive: true });
  document.addEventListener('visibilitychange', () => {
    if (document.hidden) pauseMusic();
    else {
      resume();
      if (settings.music && unlocked) startMusic();
    }
  });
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
  if (!settings.sfx || !unlocked) return;
  const names = FILES[group];
  // never the same variant twice in a row
  let i = Math.floor(Math.random() * names.length);
  if (names.length > 1 && i === lastPick.get(group)) i = (i + 1) % names.length;
  lastPick.set(group, i);
  const buf = buffers.get(names[i]);
  if (buf) return start(group, buf, o);
  // not decoded yet (usually the very first sound): play it if it arrives almost at once
  const asked = performance.now();
  void load(names[i])?.then(() => {
    const late = (performance.now() - asked) / 1000;
    const b = buffers.get(names[i]);
    if (b && late <= 0.15 && settings.sfx) start(group, b, { ...o, delay: Math.max(0, (o.delay ?? 0) - late) });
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
  src.playbackRate.value = (o.rate ?? 1) * (1 - spread / 2 + Math.random() * spread);
  const g = c.createGain();
  g.gain.value = (o.vol ?? 1) * VOICE_LEVELS[near] * (single ? 0.85 + Math.random() * 0.15 : 1);
  src.connect(g).connect(sfxBus);
  src.start(at);
}

function tone(freq: number, dur: number, type: OscillatorType, gain: number, delay = 0, slide = 0) {
  if (!settings.sfx || !unlocked) return;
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
}

/** A war horn: two detuned saws through a soft low-pass, with a slow swell and a little vibrato. */
function horn(base: number, dur: number, delay = 0, level = 0.11) {
  if (!settings.sfx || !unlocked) return;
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
  }
  vib.start(t);
  vib.stop(t + dur + 0.1);
  lp.connect(g).connect(sfxBus);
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
  /** Victory sting: a rising horn call (fifth then octave) crowned with bells. */
  win() {
    horn(147, 0.7, 0, 0.09);
    horn(220, 0.7, 0.32, 0.08);
    horn(294, 1.4, 0.64, 0.1);
    play('bell', { vol: 0.55, delay: 0.66 });
    play('bell', { vol: 0.4, delay: 0.9, rate: 1.26 });
    shimmer(0.7);
  },
  /** Defeat sting: a low falling horn over a heavy thud. */
  lose() {
    play('thud', { vol: 0.8, rate: 0.7 });
    horn(98, 0.9, 0.05, 0.09);
    horn(82.4, 1.8, 0.75, 0.09);
    tone(73.4, 1.6, 'triangle', 0.05, 0.8, -12);
  },
  /** Soft, quiet chime when it becomes this player's turn. */
  turn() {
    tone(880, 0.35, 'sine', 0.025);
    tone(1318.5, 0.5, 'sine', 0.02, 0.08);
  },
  /** Online: the opponent joined (or came back). */
  join() {
    tone(659, 0.3, 'sine', 0.035);
    tone(988, 0.45, 'sine', 0.03, 0.1);
  },
  /** Online: the opponent left or the connection dropped. */
  leave() {
    tone(523, 0.3, 'triangle', 0.04);
    tone(392, 0.5, 'triangle', 0.035, 0.14);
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
function primeDeck() {
  ensureDeck();
  deck.forEach((a, k) => {
    if (!a.src) a.src = `${BASE}music/${TRACKS[(trackIdx + 1 + k) % TRACKS.length]}.mp3`;
    a.muted = true;
    a.play()
      .then(() => {
        if (k !== current || !playing) a.pause();
      })
      .catch(() => undefined)
      .finally(() => {
        a.muted = false;
      });
  });
}

function nextTrack() {
  if (!playing) return;
  const c = ac();
  const prev = current;
  current = current === 0 ? 1 : 0;
  trackIdx = (trackIdx + 1) % TRACKS.length;
  const a = deck[current];
  a.src = `${BASE}music/${TRACKS[trackIdx]}.mp3`;
  a.currentTime = 0;
  void a.play().catch(() => undefined);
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
