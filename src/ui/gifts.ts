// Gift codes: they open packs without a payment, for the author and for people the author gives them
// to. Checked on the device, with no request. The repository keeps only hashes, never a code; make
// new ones with scripts/gift-codes.mjs. A code works for anyone who has it, any number of times:
// removing its line stops new uses, those who used it keep their looks.
import type { PackId } from './purchases';

/** What the first letter of a code opens. */
const OPENS: Record<string, PackId[]> = { t: ['tables'], c: ['dice'], b: ['bowls'], a: ['all'], s: ['support'], x: ['all', 'support'] };

const GIFTS: Record<string, string> = {
  'x-ad-001': '4e17c926a939bd83479753b835114ff1',
  'x-ad-002': 'c590f48b589468219e9da8c95930b819',
  'a-ad-001': 'd209d666a32a69ae43bbf1b42a055ade',
  'a-ad-002': 'aa93676557fad48063ffa2048555cc55',
  't-ad-001': '5e90ff501cb1ce2ec05c6618cac6e132',
  't-ad-002': '7150426a6f23401f75fd95cf281c1b8a',
  'c-ad-001': '53613a6b3e52ee1bd30df5343e1e7e4c',
  'c-ad-002': '08c7f2950f8b3283810b2f9dbc171ed8',
  'b-ad-001': 'a15dc50a4f08c2d534dd7e01e2b79979',
  'b-ad-002': 'fa1ad0a5e840501f31092ceef1dcfdfc',
  's-ad-001': '3c81453f7acfb634f2514483188d8015',
  's-ad-002': 'be2b6aaf1fb3b1686deadda0b1fcc83f',
};

const GIFT = /^[a-z]-ad-\d{3}-[a-z0-9]{6}$/;
export const isGift = (code: string) => GIFT.test(code);

/** Slow on purpose, so a code cannot be found from its hash in a hurry. */
async function giftHash(code: string) {
  const key = await crypto.subtle.importKey('raw', new TextEncoder().encode(code), 'PBKDF2', false, ['deriveBits']);
  const bits = await crypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode('runefall-gift'), iterations: 200_000 }, key, 128);
  return Array.from(new Uint8Array(bits), (b) => b.toString(16).padStart(2, '0')).join('');
}

/** The packs a gift code opens; null when there is no such code. */
export async function giftPacks(code: string, gifts = GIFTS): Promise<PackId[] | null> {
  const hash = gifts[code.slice(0, 8)];
  return hash && (await giftHash(code)) === hash ? OPENS[code[0]] : null;
}
