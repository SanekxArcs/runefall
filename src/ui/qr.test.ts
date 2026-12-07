import jsQR from 'jsqr';
import QRCode from 'qrcode';
import { describe, expect, it } from 'vitest';
import { codeFromScan } from './Qr';

/** Renders a QR matrix to RGBA pixels, as a camera frame would look after drawImage. */
function render(text: string, scale = 6) {
  const qr = QRCode.create(text, { errorCorrectionLevel: 'M' });
  const n = qr.modules.size;
  const quiet = 4;
  const size = (n + quiet * 2) * scale;
  const data = new Uint8ClampedArray(size * size * 4).fill(255);
  for (let y = 0; y < n; y++)
    for (let x = 0; x < n; x++) {
      if (!qr.modules.get(y, x)) continue;
      for (let dy = 0; dy < scale; dy++)
        for (let dx = 0; dx < scale; dx++) {
          const i = (((y + quiet) * scale + dy) * size + (x + quiet) * scale + dx) * 4;
          data[i] = data[i + 1] = data[i + 2] = 0;
        }
    }
  return { data, size };
}

describe('QR join', () => {
  it('reads the room code from a scanned join link', () => {
    const { data, size } = render('https://runefall-two.vercel.app/?join=04797');
    const text = jsQR(data, size, size)?.data ?? '';
    expect(codeFromScan(text)).toBe('04797');
  });
  it('accepts a bare code and rejects junk', () => {
    expect(codeFromScan(' 12 345 ')).toBe('12345');
    expect(codeFromScan('https://example.com/')).toBeNull();
    expect(codeFromScan('hello')).toBeNull();
  });
});
