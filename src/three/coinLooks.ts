import { drawn, radial } from './swatch';

// Toss coins as plain data (no three.js here, so menus can read it without loading the 3D code).
// The coin itself is built in ./coins. Every coin has a "bust" and a "cross" side: only the look differs.

export type CoinId = 'coin-silver' | 'coin-bronze' | 'coin-iron' | 'coin-raven' | 'coin-rune' | 'coin-wolf' | 'coin-bone' | 'coin-gold';

export interface CoinLook {
  /** CSS background of the preview in the settings: the head side. */
  swatch: string;
}

// ---------- silhouettes on a 512 x 512 grid, for the coins and for their previews ----------
export const RAVEN = 'M240 170C262 132 320 122 360 150C402 182 416 238 426 290C436 340 446 400 452 480L236 480L254 396L230 404L246 362L220 370L238 330L212 336L230 302L214 300L224 282C240 268 240 262 234 252C196 246 152 246 122 256C106 262 96 274 88 284C78 258 84 232 104 214C140 182 202 166 240 170Z';
export const RAVEN_JAW = 'M232 258C198 254 152 256 116 272C140 290 184 300 226 290Z';
export const WOLF =
  'M94 226C96 208 116 202 138 199C168 193 190 182 210 164C222 150 236 140 250 134L258 58C286 78 306 102 316 130L352 88C364 120 366 146 364 164C394 190 412 226 426 262L404 256L442 318L414 306L450 378L420 362L446 480L232 480L246 428L222 404L240 376C226 360 214 342 206 330C180 340 150 338 128 326C118 320 114 310 118 300C150 308 178 304 198 290C208 282 212 272 208 264C178 262 144 266 112 258C98 252 92 240 94 226Z';
export const BOAR =
  'M84 228C80 212 92 204 110 210C150 204 188 184 218 160C234 148 250 142 264 142L276 92C298 110 312 130 318 152C362 166 396 196 414 240C434 292 440 370 444 480L232 480C240 432 232 392 210 364C180 350 146 330 126 306C116 296 110 288 108 280C94 272 88 250 84 228Z';

/** A coin: its field, a ring of ornament and the head on it. */
const coin = (field: [number, string][], rim: string, dash: string, head: string, outline = "<circle cx='50' cy='50' r='49' fill='url(#f)'/>") =>
  drawn(`<defs>${radial('f', field)}<clipPath id='c'><circle cx='50' cy='50' r='40'/></clipPath></defs>${outline}<circle cx='50' cy='50' r='44' fill='none' stroke='${rim}' stroke-width='3.4' stroke-dasharray='${dash}'/><g clip-path='url(#c)'>${head}</g>`);
/** One of the silhouettes above, cut out with its eye. */
const beast = (d: string, color: string, eye: [number, number], dark: string) =>
  `<g transform='scale(.1953)'><path d='${d}' fill='${color}' stroke='${dark}' stroke-width='6'/><circle cx='${eye[0]}' cy='${eye[1]}' r='13' fill='${dark}'/></g>`;

export const COIN_LOOKS: Record<CoinId, CoinLook> = {
  'coin-silver': {
    swatch: coin([[0, '#c8c6be'], [65, '#8f8d84'], [100, '#5e5c54']], '#dcdad2', '1.2 2.6', "<path d='M12 94C16 80 28 74 40 70L64 66C78 70 86 80 88 94Z' fill='#b4b6b6' stroke='#4a4840'/><path d='M62 42C68 48 64 58 72 70L62 72 56 50Z' fill='#9a9c9c' stroke='#4a4840'/><path d='M35 37 34 44 28 52 32 54 31 58 33 61 34 74 42 66 44 77 52 66 58 56 65 40Z' fill='#e8e8e2' stroke='#4a4840'/><path d='M33 59C38 58 42 61 44 65M37 64 38 70M45 66 46 72' stroke='#4a4840' stroke-width='1.6' fill='none'/><path d='M36 46H43' stroke='#33322e' stroke-width='2.6'/><path d='M52 39 66 42C66 50 62 56 58 59 54 54 53 46 52 39Z' fill='#c8caca' stroke='#4a4840'/><path d='M32 40C31 24 41 16 52 16S72 26 71 44C58 38 45 37 32 40Z' fill='#d4d6d6' stroke='#4a4840'/><path d='M50 16V38M33 36C46 33 59 34 71 40' stroke='#4a4840' stroke-width='1.6' fill='none'/><circle cx='52' cy='15' r='2.6' fill='#e8e8e2' stroke='#4a4840'/>"),
  },
  'coin-bronze': {
    swatch: coin([[0, '#6f9a72'], [55, '#4c7c5e'], [78, '#6a4a26'], [100, '#3a2812']], '#d79448', '5 3', "<path d='M40 38C24 42 17 32 22 20L27 16M60 38C76 42 83 32 78 20L73 16' fill='none' stroke='#e0a050' stroke-width='7' stroke-linecap='round'/><path d='M32 58C30 42 38 30 50 30S70 42 68 58C67 68 62 72 58 84L50 90 42 84C38 72 33 68 32 58Z' fill='#d79448' stroke='#3a2410'/><path d='M48 42H52L54 60 50 65 46 60Z' fill='#f6c680'/><circle cx='41' cy='51' r='4.4' fill='#2a1a0c'/><circle cx='59' cy='51' r='4.4' fill='#2a1a0c'/>"),
  },
  'coin-iron': {
    swatch: coin([[0, '#54565c'], [50, '#33343a'], [76, '#6e3a22'], [100, '#2a2022']], '#6a6c72', '0 9', beast(BOAR, '#bcc2c9', [232, 204], '#1a1a1e') + "<path d='M38 63C25 62 20 50 25 37C27 47 32 53 42 55Z' fill='#fff6dc' stroke='#1a1a1e' stroke-width='1.8' stroke-linejoin='round'/><path d='M62 30 68 20 70 33 79 26 79 40 89 37 86 50 95 52' fill='none' stroke='#1a1a1e' stroke-width='2.4' stroke-linejoin='round'/>", "<path d='M36 2 64 1 86 14 98 38 95 66 78 89 50 99 24 92 5 70 2 40 14 15Z' fill='url(#f)'/>"),
  },
  'coin-raven': { swatch: coin([[0, '#4a4572'], [60, '#26233f'], [100, '#100e1c']], '#a9a5d6', '4 3', beast(RAVEN_JAW, '#8f8cba', [0, 0], '#14121f') + beast(RAVEN, '#a9a8d0', [282, 202], '#14121f')) },
  'coin-rune': {
    swatch: coin([[0, '#b8402c'], [72, '#8c2416'], [80, '#a9a9a5'], [100, '#7c7c78']], '#b9b9b4', '400', "<path d='M49 60C48 40 42 27 30 28C20 29 19 44 29 44M51 60C52 40 58 27 70 28C80 29 81 44 71 44M49 64C38 60 30 68 18 57M51 64C62 60 70 68 82 57M42 72 58 82 50 88 42 82 58 72' fill='none' stroke='#d2d2cc' stroke-width='5' stroke-linecap='round'/><circle cx='37' cy='41' r='3' fill='#d2d2cc'/><circle cx='63' cy='41' r='3' fill='#d2d2cc'/>", "<path d='M34 2 62 1 85 13 98 36 97 62 84 86 60 98 32 96 10 80 1 52 9 22Z' fill='url(#f)'/>"),
  },
  'coin-wolf': { swatch: coin([[0, '#5c7094'], [60, '#34445f'], [100, '#1a2436']], '#dfe6f2', '7 2.2', beast(WOLF, '#dfe5ee', [232, 195], '#18202e')) },
  'coin-bone': {
    swatch: coin([[0, '#f8eed2'], [75, '#e2cd9c'], [100, '#a87c48']], '#3a2214', '1 3', "<g fill='none' stroke='#2c180e' stroke-width='4' stroke-linecap='round'><path d='M46 46C40 37 22 38 22 19M34 39 32 20M25 34 15 30M54 46C60 37 78 38 78 19M66 39 68 20M75 34 85 30'/></g><path d='M42 52 25 53 41 57ZM58 52 75 53 59 57Z' fill='#2c180e'/><path d='M50 44C60 44 60 54 58 62L55 78C54 85 46 85 45 78L42 62C40 54 40 44 50 44Z' fill='#2c180e'/><path d='M50 49 53 56 51.5 74H48.500L47 56Z' fill='#f2e4c0'/>"),
  },
  'coin-gold': {
    swatch: coin([[0, '#ffdc78'], [60, '#d2922a'], [100, '#7a4a0c']], '#fff0a8', '2.6 1.8', "<path d='M33 42V60C34 70 40 74 42 86L50 92 58 86C60 74 66 70 67 60V42Z' fill='#ffe08a' stroke='#7a4a0c'/><path d='M32 43 29 22 39 32 43 18 50 30 57 18 61 32 71 22 68 43C58 39 42 39 32 43Z' fill='#fff0a8' stroke='#7a4a0c'/><path d='M37 62C44 57 48 62 50 62S56 57 63 62M40 51H46M54 51H60' stroke='#7a4a0c' stroke-width='2.6' fill='none'/><g fill='#c8102a'><circle cx='50' cy='34' r='3'/><circle cx='40' cy='36' r='2.2'/><circle cx='60' cy='36' r='2.2'/></g>"),
  },
};
