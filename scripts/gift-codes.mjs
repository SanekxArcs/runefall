// Makes gift codes: node scripts/gift-codes.mjs <letter> <first number> [how many]
// Letters: t tables, c cubes, b bowls, a everything that can be earned, s supporter set, x all of it.
// Prints the code (keep it out of the repository) and the line to add to GIFTS in src/ui/gifts.ts.
import { randomInt, webcrypto } from 'node:crypto';

const [letter = '', first = '1', count = '1'] = process.argv.slice(2);
if (!/^[tcbasx]$/.test(letter)) {
  console.error('usage: node scripts/gift-codes.mjs <t|c|b|a|s|x> <first number> [how many]');
  process.exit(1);
}
// no look-alikes: 0/o, 1/i/l
const ABC = 'abcdefghjkmnpqrstuvwxyz23456789';
for (let k = 0; k < Number(count); k++) {
  const tail = Array.from({ length: 6 }, () => ABC[randomInt(ABC.length)]).join('');
  const code = `${letter}-ad-${String(Number(first) + k).padStart(3, '0')}-${tail}`;
  // the same as giftHash() in src/ui/gifts.ts
  const key = await webcrypto.subtle.importKey('raw', new TextEncoder().encode(code), 'PBKDF2', false, ['deriveBits']);
  const bits = await webcrypto.subtle.deriveBits({ name: 'PBKDF2', hash: 'SHA-256', salt: new TextEncoder().encode('runefall-gift'), iterations: 200_000 }, key, 128);
  console.log(`${code}\t  '${code.slice(0, 8)}': '${Buffer.from(bits).toString('hex')}',`);
}
