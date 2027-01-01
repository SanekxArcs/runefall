import { useEffect, useState } from 'react';
import { t } from '../i18n/react';
import { getShowBattery, onGfx, onShowBattery } from './prefs';

// The charge next to the settings button: an installed game covers the whole screen, the phone's own
// battery sign with it. Only Chromium browsers tell the charge (not Safari, so no iPhone, and not Firefox).

interface BatteryManager extends EventTarget {
  level: number;
  charging: boolean;
}
const ask = () => (navigator as { getBattery?: () => Promise<BatteryManager> }).getBattery?.();
export const canReadBattery = () => typeof navigator !== 'undefined' && 'getBattery' in navigator;

export function Battery() {
  const [show, setShow] = useState(getShowBattery);
  const [now, setNow] = useState<{ level: number; charging: boolean } | null>(null);
  useEffect(() => {
    const read = () => setShow(getShowBattery());
    const off = [onShowBattery(read), onGfx(read)];
    return () => off.forEach((f) => f());
  }, []);
  useEffect(() => {
    if (!show) return;
    let b: BatteryManager | undefined;
    let gone = false;
    const read = () => b && setNow({ level: b.level, charging: b.charging });
    ask()?.then(
      (x) => {
        if (gone) return;
        b = x;
        read();
        b.addEventListener('levelchange', read);
        b.addEventListener('chargingchange', read);
      },
      () => undefined, // not allowed here: nothing to show
    );
    return () => {
      gone = true;
      b?.removeEventListener('levelchange', read);
      b?.removeEventListener('chargingchange', read);
    };
  }, [show]);
  if (!show || !now) return null;
  const pct = Math.round(now.level * 100);
  const label = t(now.charging ? 'battery.charging' : 'battery.level', { n: pct });
  return (
    <span className={`battery ${now.charging ? 'charging' : pct <= 20 ? 'weak' : ''}`} role="img" aria-label={label} title={label}>
      <svg viewBox="0 0 26 14" aria-hidden>
        <rect x="1" y="1" width="21" height="12" rx="3" fill="none" stroke="currentColor" strokeWidth="1.6" />
        <rect x="23.4" y="4.5" width="2" height="5" rx="1" fill="currentColor" />
        <rect className="battery-fill" x="3.2" y="3.2" width={Math.max(1, 16.6 * now.level)} height="7.6" rx="1.4" />
        {now.charging && <path d="M12.8 2.4 8.4 7.6h2.8l-1 4 4.6-5.4h-2.9z" fill="#fff6df" stroke="#1a0f07" strokeWidth=".7" />}
      </svg>
      {pct}%
    </span>
  );
}
