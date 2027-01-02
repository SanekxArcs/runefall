// Share cards: a 1080x1350 PNG drawn on a canvas in the game's dark wood and gold look.
// One for a finished duel, one for the overall progress summary.

import { POWERS, PowerId } from '../engine/data';
import { t } from '../i18n';
import { powerName } from '../i18n/game';

export const CARD_W = 1080;
export const CARD_H = 1350;

const GOLD = '#e0ac3e';
const GOLD_LIGHT = '#f6d98c';
const GOLD_DEEP = '#8d6416';
const PARCH = '#f3e6c8';
const PARCH_DIM = '#c9b48c';
const WIN = '#9fd27a';
const LOSS = '#e2735f';

const SERIF = '"Cormorant SC", "Cinzel", Georgia, serif';
const TITLE = '"Cinzel", "Cormorant SC", Georgia, serif';
const SANS = '"Montserrat Variable", system-ui, sans-serif';
// runic block: none of the web fonts have it, so name the system fonts that do
const RUNIC = '"Segoe UI Historic", "Noto Sans Runic", "Noto Sans Symbols", serif';

export interface SideInfo {
  name: string;
  hp: number;
  powers: PowerId[];
}

export interface ResultCardInfo {
  /** Big headline: victory, defeat, draw or '<name> wins', already translated. */
  title: string;
  tone: 'win' | 'loss' | 'draw';
  /** The card's owner first. */
  sides: [SideInfo, SideInfo];
  rounds: number;
  /** Optional extra line: Saga foe, trophy, trial streak... */
  note?: string;
}

export interface SummaryCardInfo {
  wins: number;
  games: number;
  bestStreak: number;
  sagaBeaten: number;
  sagaTotal: number;
  trialBest: number;
  achievements: number;
  achievementsTotal: number;
  /** Favourite rune ids, best first. */
  runes: PowerId[];
}

/** Host shown at the bottom of each card. */
export const siteLabel = () => (typeof location !== 'undefined' ? location.host + location.pathname.replace(/\/$/, '') : 'runefall');

async function fontsReady() {
  if (typeof document === 'undefined' || !document.fonts) return;
  try {
    // fonts the page has not used yet would not be loaded: ask for them explicitly
    await Promise.race([
      Promise.all([
        document.fonts.load(`700 80px "Cormorant SC"`),
        document.fonts.load(`900 60px "Cinzel"`),
        document.fonts.load(`600 30px "Montserrat Variable"`),
        document.fonts.load(`800 30px "Montserrat Variable"`),
      ]).then(() => document.fonts.ready),
      new Promise((r) => setTimeout(r, 2500)),
    ]);
  } catch {
    /* draw with fallbacks */
  }
}

function canvas() {
  const c = document.createElement('canvas');
  c.width = CARD_W;
  c.height = CARD_H;
  const g = c.getContext('2d');
  if (!g) throw new Error('no 2d canvas');
  return { c, g };
}

function background(g: CanvasRenderingContext2D) {
  const bg = g.createRadialGradient(CARD_W / 2, CARD_H * 0.32, 80, CARD_W / 2, CARD_H * 0.45, CARD_H * 0.85);
  bg.addColorStop(0, '#3b2512');
  bg.addColorStop(0.55, '#1f140b');
  bg.addColorStop(1, '#0d0906');
  g.fillStyle = bg;
  g.fillRect(0, 0, CARD_W, CARD_H);
  // faint wood grain
  g.save();
  g.globalAlpha = 0.05;
  g.strokeStyle = '#d8a860';
  g.lineWidth = 2;
  for (let y = 30; y < CARD_H; y += 26) {
    g.beginPath();
    g.moveTo(0, y);
    for (let x = 0; x <= CARD_W; x += 60) g.lineTo(x, y + Math.sin(x / 140 + y / 70) * 5);
    g.stroke();
  }
  g.restore();
  // double gold frame with notched corners
  const frame = (inset: number, width: number, color: string) => {
    const n = 26;
    const a = inset;
    const b = CARD_W - inset;
    const t = inset;
    const d = CARD_H - inset;
    g.beginPath();
    g.moveTo(a + n, t);
    g.lineTo(b - n, t);
    g.lineTo(b, t + n);
    g.lineTo(b, d - n);
    g.lineTo(b - n, d);
    g.lineTo(a + n, d);
    g.lineTo(a, d - n);
    g.lineTo(a, t + n);
    g.closePath();
    g.strokeStyle = color;
    g.lineWidth = width;
    g.stroke();
  };
  frame(36, 4, GOLD);
  frame(52, 1.5, GOLD_DEEP);
  // corner diamonds
  for (const [x, y] of [
    [36, 36],
    [CARD_W - 36, 36],
    [36, CARD_H - 36],
    [CARD_W - 36, CARD_H - 36],
  ]) {
    g.save();
    g.translate(x, y);
    g.rotate(Math.PI / 4);
    g.fillStyle = GOLD;
    g.fillRect(-9, -9, 18, 18);
    g.fillStyle = '#1f140b';
    g.fillRect(-4, -4, 8, 8);
    g.restore();
  }
}

function goldText(g: CanvasRenderingContext2D, text: string, x: number, y: number, size: number) {
  const gr = g.createLinearGradient(0, y - size, 0, y + size * 0.2);
  gr.addColorStop(0, GOLD_LIGHT);
  gr.addColorStop(0.6, GOLD);
  gr.addColorStop(1, '#a8701c');
  g.fillStyle = gr;
  g.fillText(text, x, y);
}

/** Sets the font, shrinking it until `text` fits in `max` px. Returns the size used. */
function fit(g: CanvasRenderingContext2D, text: string, max: number, size: number, font: (s: number) => string, min = 18) {
  let s = size;
  g.font = font(s);
  while (s > min && g.measureText(text).width > max) {
    s -= 2;
    g.font = font(s);
  }
  return s;
}

function header(g: CanvasRenderingContext2D) {
  g.textAlign = 'center';
  g.textBaseline = 'alphabetic';
  g.font = `900 46px ${TITLE}`;
  g.fillStyle = GOLD;
  if ('letterSpacing' in g) (g as unknown as { letterSpacing: string }).letterSpacing = '10px';
  g.fillText('RUNEFALL', CARD_W / 2 + 5, 132);
  if ('letterSpacing' in g) (g as unknown as { letterSpacing: string }).letterSpacing = '0px';
  divider(g, 162);
}

function divider(g: CanvasRenderingContext2D, y: number, half = 300) {
  const cx = CARD_W / 2;
  const gr = g.createLinearGradient(cx - half, 0, cx + half, 0);
  gr.addColorStop(0, '#e0ac3e00');
  gr.addColorStop(0.5, GOLD);
  gr.addColorStop(1, '#e0ac3e00');
  g.fillStyle = gr;
  g.fillRect(cx - half, y - 1, half * 2, 2);
  g.save();
  g.translate(cx, y);
  g.rotate(Math.PI / 4);
  g.fillStyle = GOLD;
  g.fillRect(-6, -6, 12, 12);
  g.restore();
}

function footer(g: CanvasRenderingContext2D) {
  divider(g, CARD_H - 150, 240);
  g.textAlign = 'center';
  g.font = `600 30px ${SANS}`;
  g.fillStyle = PARCH_DIM;
  g.fillText(siteLabel(), CARD_W / 2, CARD_H - 92);
}

/** A rune tile: dark square with a gold border and the glyph, name under it. */
function runeTile(g: CanvasRenderingContext2D, id: PowerId, cx: number, y: number, size = 104, labelMax = size + 44) {
  const p = POWERS[id];
  const x = cx - size / 2;
  g.save();
  g.fillStyle = '#2a1c10';
  g.strokeStyle = GOLD_DEEP;
  g.lineWidth = 4;
  roundRect(g, x, y, size, size, 14);
  g.fill();
  g.stroke();
  g.strokeStyle = '#e0ac3e55';
  g.lineWidth = 1.5;
  roundRect(g, x + 7, y + 7, size - 14, size - 14, 9);
  g.stroke();
  g.fillStyle = GOLD;
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = `${Math.round(size * 0.56)}px ${RUNIC}`;
  g.fillText(p?.rune ?? '?', cx, y + size / 2 + 3);
  g.textBaseline = 'alphabetic';
  const label = p ? powerName(id) : id;
  fit(g, label, labelMax, 22, (s) => `600 ${s}px ${SANS}`, 14);
  g.fillStyle = PARCH_DIM;
  g.fillText(label, cx, y + size + 34);
  g.restore();
}

function roundRect(g: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, r: number) {
  g.beginPath();
  g.moveTo(x + r, y);
  g.arcTo(x + w, y, x + w, y + h, r);
  g.arcTo(x + w, y + h, x, y + h, r);
  g.arcTo(x, y + h, x, y, r);
  g.arcTo(x, y, x + w, y, r);
  g.closePath();
}

function heart(g: CanvasRenderingContext2D, cx: number, cy: number, s: number, color: string) {
  g.save();
  g.translate(cx, cy);
  g.scale(s / 32, s / 32);
  g.beginPath();
  g.moveTo(0, 12);
  g.bezierCurveTo(-26, -4, -14, -22, 0, -10);
  g.bezierCurveTo(14, -22, 26, -4, 0, 12);
  g.closePath();
  g.fillStyle = color;
  g.fill();
  g.restore();
}

const toBlob = (c: HTMLCanvasElement) =>
  new Promise<Blob>((res, rej) => c.toBlob((b) => (b ? res(b) : rej(new Error('toBlob failed'))), 'image/png'));

export async function renderResultCard(info: ResultCardInfo): Promise<Blob> {
  await fontsReady();
  const { c, g } = canvas();
  background(g);
  header(g);
  const cx = CARD_W / 2;

  // big rune medallion
  const my = 300;
  g.save();
  g.beginPath();
  g.arc(cx, my, 86, 0, Math.PI * 2);
  const md = g.createRadialGradient(cx - 20, my - 26, 10, cx, my, 90);
  md.addColorStop(0, '#4a3019');
  md.addColorStop(1, '#1a0f07');
  g.fillStyle = md;
  g.shadowColor = '#f0a83c88';
  g.shadowBlur = 40;
  g.fill();
  g.shadowBlur = 0;
  g.lineWidth = 5;
  g.strokeStyle = GOLD;
  g.stroke();
  g.textAlign = 'center';
  g.textBaseline = 'middle';
  g.font = `110px ${RUNIC}`;
  goldText(g, info.tone === 'draw' ? 'ᛞ' : 'ᛏ', cx, my + 6, 60);
  g.restore();

  // headline
  g.textAlign = 'center';
  g.textBaseline = 'alphabetic';
  const ts = fit(g, info.title, CARD_W - 200, 118, (s) => `700 ${s}px ${SERIF}`, 50);
  g.save();
  g.shadowColor = '#000c';
  g.shadowBlur = 18;
  goldText(g, info.title, cx, 400 + ts * 0.85, ts);
  g.restore();
  let y = 400 + ts * 0.85 + 62;
  if (info.note) {
    fit(g, info.note, CARD_W - 220, 36, (s) => `600 ${s}px ${SANS}`, 20);
    g.fillStyle = PARCH;
    g.fillText(info.note, cx, y);
  }
  y += 50;
  g.font = `600 30px ${SANS}`;
  g.fillStyle = PARCH_DIM;
  g.fillText(t('share.rounds', { n: info.rounds }), cx, y);

  // the two sides
  const top = y + 90;
  const colX = [CARD_W * 0.27, CARD_W * 0.73];
  // vs mark between them
  g.font = `700 40px ${SERIF}`;
  g.fillStyle = GOLD_DEEP;
  g.fillText(t('common.vs'), cx, top + 124);
  info.sides.forEach((s, i) => {
    const x = colX[i];
    const loser = (info.tone === 'win' && i === 1) || (info.tone === 'loss' && i === 0);
    fit(g, s.name, 400, 50, (z) => `700 ${z}px ${SERIF}`, 26);
    g.fillStyle = PARCH;
    g.fillText(s.name, x, top + 40);
    // health
    g.font = `800 64px ${SANS}`;
    const hp = String(Math.max(0, s.hp));
    const w = g.measureText(hp).width;
    heart(g, x - w / 2 - 30, top + 110, 46, loser ? '#7a3a2e' : LOSS);
    g.fillStyle = loser ? '#8a7a62' : info.tone === 'draw' ? PARCH : WIN;
    g.fillText(hp, x + 14, top + 132);
    // runes: three in a row under each name
    const powers = s.powers.slice(0, 3);
    const step = 146;
    powers.forEach((id, k) => runeTile(g, id, x + (k - (powers.length - 1) / 2) * step, top + 200, 116, step - 10));
    if (!powers.length) {
      g.font = `500 24px ${SANS}`;
      g.fillStyle = PARCH_DIM;
      g.fillText(t('share.noRunes'), x, top + 250);
    }
  });
  footer(g);
  return toBlob(c);
}

export async function renderSummaryCard(info: SummaryCardInfo): Promise<Blob> {
  await fontsReady();
  const { c, g } = canvas();
  background(g);
  header(g);
  const cx = CARD_W / 2;
  g.textAlign = 'center';
  g.textBaseline = 'alphabetic';
  g.save();
  g.shadowColor = '#000c';
  g.shadowBlur = 18;
  g.font = `700 96px ${SERIF}`;
  goldText(g, t('share.myPath'), cx, 290, 96);
  g.restore();
  g.font = `600 30px ${SANS}`;
  g.fillStyle = PARCH_DIM;
  g.fillText(t('share.games', { n: info.games }), cx, 350);

  const tiles: [string, string][] = [
    [String(info.wins), t('share.wins')],
    [String(info.bestStreak), t('share.best')],
    [`${info.sagaBeaten}/${info.sagaTotal}`, t('share.saga')],
    [`${info.achievements}/${info.achievementsTotal}`, t('share.ach')],
  ];
  const tw = 400;
  const th = 200;
  const gap = 34;
  tiles.forEach(([v, k], i) => {
    const x = cx - tw - gap / 2 + (i % 2) * (tw + gap);
    const y = 400 + Math.floor(i / 2) * (th + gap);
    g.save();
    g.fillStyle = '#2a1c10cc';
    g.strokeStyle = GOLD_DEEP;
    g.lineWidth = 3;
    roundRect(g, x, y, tw, th, 18);
    g.fill();
    g.stroke();
    g.restore();
    g.textAlign = 'center';
    g.font = `800 92px ${SANS}`;
    goldText(g, v, x + tw / 2, y + 118, 92);
    g.font = `600 30px ${SANS}`;
    g.fillStyle = PARCH_DIM;
    g.fillText(k, x + tw / 2, y + 168);
  });
  let y = 400 + 2 * (th + gap) + 40;
  if (info.trialBest > 0) {
    g.font = `600 32px ${SANS}`;
    g.fillStyle = PARCH;
    g.fillText(t('share.trialBest', { n: info.trialBest }), cx, y);
    y += 30;
  }
  if (info.runes.length) {
    g.font = `700 40px ${SERIF}`;
    g.fillStyle = GOLD;
    g.fillText(t('share.fav'), cx, y + 50);
    const r = info.runes.slice(0, 3);
    r.forEach((id, k) => runeTile(g, id, cx + (k - (r.length - 1) / 2) * 180, y + 76, 104, 170));
  }
  footer(g);
  return toBlob(c);
}

/** Shares the image as a file where the browser can, else downloads it. Returns what happened. */
export async function shareImage(blob: Blob, filename: string, text: string): Promise<'shared' | 'downloaded' | 'cancelled'> {
  const file = typeof File === 'function' ? new File([blob], filename, { type: 'image/png' }) : null;
  const nav = navigator as Navigator & { canShare?: (d: ShareData) => boolean };
  if (file && nav.share && nav.canShare?.({ files: [file] })) {
    try {
      await nav.share({ files: [file], title: 'Runefall', text });
      return 'shared';
    } catch (e) {
      if ((e as DOMException)?.name === 'AbortError') return 'cancelled';
      // e.g. NotAllowedError when the click gesture expired while drawing: fall back to download
    }
  }
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  setTimeout(() => URL.revokeObjectURL(url), 10_000);
  return 'downloaded';
}
