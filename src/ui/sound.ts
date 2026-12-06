// Small procedural sound kit (no audio files needed).
let ctx: AudioContext | null = null;
let muted = false;
try {
  muted = localStorage.getItem('runefall-muted') === '1';
} catch {
  /* ignore */
}

function ac() {
  if (!ctx) ctx = new AudioContext();
  if (ctx.state === 'suspended') void ctx.resume();
  return ctx;
}

export const isMuted = () => muted;
export function setMuted(m: boolean) {
  muted = m;
  try {
    localStorage.setItem('runefall-muted', m ? '1' : '0');
  } catch {
    /* ignore */
  }
}

function noise(dur: number, freq: number, q: number, gain: number, delay = 0) {
  const c = ac();
  const len = Math.floor(c.sampleRate * dur);
  const buf = c.createBuffer(1, len, c.sampleRate);
  const data = buf.getChannelData(0);
  for (let i = 0; i < len; i++) data[i] = (Math.random() * 2 - 1) * Math.pow(1 - i / len, 3);
  const src = c.createBufferSource();
  src.buffer = buf;
  const bp = c.createBiquadFilter();
  bp.type = 'bandpass';
  bp.frequency.value = freq;
  bp.Q.value = q;
  const g = c.createGain();
  g.gain.value = gain;
  src.connect(bp).connect(g).connect(c.destination);
  src.start(c.currentTime + delay);
}

function tone(freq: number, dur: number, type: OscillatorType, gain: number, delay = 0, slide = 0) {
  const c = ac();
  const o = c.createOscillator();
  o.type = type;
  const t = c.currentTime + delay;
  o.frequency.setValueAtTime(freq, t);
  if (slide) o.frequency.exponentialRampToValueAtTime(Math.max(30, freq + slide), t + dur);
  const g = c.createGain();
  g.gain.setValueAtTime(0.0001, t);
  g.gain.exponentialRampToValueAtTime(gain, t + 0.01);
  g.gain.exponentialRampToValueAtTime(0.0001, t + dur);
  o.connect(g).connect(c.destination);
  o.start(t);
  o.stop(t + dur + 0.05);
}

export const sfx = {
  roll(n = 6) {
    if (muted) return;
    for (let i = 0; i < n * 2; i++) noise(0.05, 1800 + Math.random() * 1600, 3, 0.5, i * 0.045 + Math.random() * 0.03);
  },
  clack() {
    if (muted) return;
    noise(0.06, 2500, 4, 0.6);
  },
  select() {
    if (muted) return;
    noise(0.04, 3200, 6, 0.35);
    tone(660, 0.08, 'triangle', 0.05);
  },
  hit() {
    if (muted) return;
    noise(0.25, 300, 1, 1.4);
    tone(110, 0.25, 'sine', 0.35, 0, -60);
  },
  block() {
    if (muted) return;
    noise(0.12, 4000, 8, 0.7);
    tone(1400, 0.2, 'triangle', 0.06);
  },
  coin() {
    if (muted) return;
    tone(1568, 0.15, 'triangle', 0.08);
    tone(2093, 0.25, 'triangle', 0.06, 0.07);
  },
  steal() {
    if (muted) return;
    tone(900, 0.12, 'triangle', 0.07, 0, -300);
    tone(700, 0.15, 'triangle', 0.06, 0.08, -300);
  },
  power() {
    if (muted) return;
    tone(196, 0.9, 'sawtooth', 0.05, 0, 100);
    tone(294, 0.9, 'sine', 0.08, 0.05);
    noise(0.6, 600, 0.7, 0.4);
  },
  fail() {
    if (muted) return;
    tone(220, 0.4, 'square', 0.04, 0, -120);
  },
  horn() {
    if (muted) return;
    tone(147, 1.4, 'sawtooth', 0.05, 0, 0);
    tone(220, 1.4, 'sawtooth', 0.035, 0.15, 0);
  },
};
