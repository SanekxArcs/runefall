import { useBack } from './back';
import { useEffect, useRef, useState } from 'react';
import { CODE_LEN, normalizeCode } from '../net/net';
import { Icon } from './icons';
import { t } from '../i18n';

/**
 * A link as a QR code, drawn as inline SVG. `ecl` is the error correction level: 'M' by default,
 * 'L' packs a long link (the progress transfer) into a smaller, easier to scan code.
 */
export function QrCode({ text, ecl = 'M' }: { text: string; ecl?: 'L' | 'M' }) {
  const [svg, setSvg] = useState('');
  useEffect(() => {
    let alive = true;
    void import('qrcode').then((q) =>
      q.toString(text, { type: 'svg', margin: 1, errorCorrectionLevel: ecl, color: { dark: '#1a0f07', light: '#f3e6c8' } }).then((s) => alive && setSvg(s)),
    );
    return () => {
      alive = false;
    };
  }, [text, ecl]);
  return <div className="qr" role="img" aria-label={t('qr.aria')} dangerouslySetInnerHTML={{ __html: svg }} />;
}

/** Pulls a room code out of whatever a QR code holds: a join link or the bare code. */
export function codeFromScan(raw: string): string | null {
  try {
    const u = new URL(raw);
    const j = u.searchParams.get('join');
    if (j) return normalizeCode(j).slice(0, CODE_LEN);
  } catch {
    /* not a link */
  }
  // a bare code: rooms use digit codes only
  const c = raw.replace(/\s/g, '');
  return c.length === CODE_LEN && /^\d+$/.test(c) ? c : null;
}

interface Detector {
  detect(src: CanvasImageSource): Promise<{ rawValue: string }[]>;
}

/** Full-screen camera view that reads a QR code and returns the room code. */
export function Scanner({ onCode, onClose }: { onCode: (code: string) => void; onClose: () => void }) {
  useBack(onClose);
  const video = useRef<HTMLVideoElement>(null);
  const [error, setError] = useState('');
  useEffect(() => {
    let stream: MediaStream | null = null;
    let raf = 0;
    let stopped = false;
    const canvas = document.createElement('canvas');
    const ctx = canvas.getContext('2d', { willReadFrequently: true })!;
    const start = async () => {
      if (!navigator.mediaDevices?.getUserMedia) {
        setError(t('qr.noCamApi'));
        return;
      }
      try {
        stream = await navigator.mediaDevices.getUserMedia({ video: { facingMode: 'environment' }, audio: false });
      } catch {
        setError(t('qr.noCam'));
        return;
      }
      if (stopped) return stream.getTracks().forEach((t) => t.stop());
      const v = video.current!;
      v.srcObject = stream;
      await v.play().catch(() => undefined);
      // the built-in detector is fast where it exists (Chrome on Android); jsQR covers the rest (Safari)
      const Native = (window as unknown as { BarcodeDetector?: new (o: { formats: string[] }) => Detector }).BarcodeDetector;
      const native = Native ? new Native({ formats: ['qr_code'] }) : null;
      const jsQR = native ? null : (await import('jsqr')).default;
      let busy = false;
      const tick = async () => {
        if (stopped) return;
        raf = requestAnimationFrame(tick);
        if (busy || v.readyState < 2) return;
        busy = true;
        try {
          let text: string | null = null;
          if (native) text = (await native.detect(v))[0]?.rawValue ?? null;
          else if (jsQR) {
            const w = 480;
            const h = Math.round((v.videoHeight / v.videoWidth) * w) || 360;
            canvas.width = w;
            canvas.height = h;
            ctx.drawImage(v, 0, 0, w, h);
            text = jsQR(ctx.getImageData(0, 0, w, h).data, w, h, { inversionAttempts: 'dontInvert' })?.data ?? null;
          }
          // closed while the detector was still looking at the last frame
          if (stopped) return;
          const code = text ? codeFromScan(text) : null;
          if (code) {
            stopped = true;
            navigator.vibrate?.(40);
            onCode(code);
          }
        } catch {
          /* try the next frame */
        }
        busy = false;
      };
      raf = requestAnimationFrame(tick);
    };
    void start();
    return () => {
      stopped = true;
      cancelAnimationFrame(raf);
      stream?.getTracks().forEach((t) => t.stop());
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, []);
  return (
    <div className="scanner" onClick={onClose}>
      <div className="scanner-box" onClick={(e) => e.stopPropagation()}>
        <div className="scanner-view">
          <video ref={video} playsInline muted />
          <div className="scanner-frame" />
        </div>
        <p className="muted">{error || t('qr.aim')}</p>
        <button className="btn" onClick={onClose}>
          <Icon name="exit" className="btn-ico" /> {t('common.close')}
        </button>
      </div>
    </div>
  );
}
