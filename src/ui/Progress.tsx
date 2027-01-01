import { onCosmeticUnlock, type CosmeticKind } from './cosmetics';
import { onPackOpened } from './purchases';
import { useEffect, useId, useRef, useState } from 'react';
import { SAGA, resetCampaignProgress, sagaBeaten, sanitize } from '../engine/campaign';
import { POWERS } from '../engine/data';
import { ACHIEVEMENTS, loadUnlocked, onUnlock } from './achievements';
import { StarIcon } from './icons';
import { Modal } from './Modal';
import { ImportError, ProgressPayload, QR_MAX, applyProgress, collectKeys, importLink, packProgress, parseDay, qrData, unpackProgress } from './progressIO';
import { revalidateLooks } from './prefs';
import { sfx } from './sound';
import { appNavigate } from '../reload';
import { QrCode } from './Qr';
import { ShareSummaryButton } from './ShareCardButton';
import { GameRecord, Stats, favouriteRunes, loadStats, parseStats, resetStats, totalGames, totalLosses, totalWins } from './stats';
import '../progress.css';
import { Key, dateLocale } from '../i18n';
import { rich, t } from '../i18n/react';
import { powerName } from '../i18n/game';

const MODE_LABEL: Record<GameRecord['mode'], Key> = {
  hotseat: 'mode.hotseat',
  bot: 'mode.bot',
  campaign: 'mode.campaign',
  online: 'mode.online',
};
const LEVEL_LABEL = { easy: 'lvl.easy', normal: 'lvl.normal', hard: 'lvl.hard' } as const;
const RESULT_LABEL: Record<GameRecord['result'], Key> = {
  win: 'res.win',
  loss: 'res.loss',
  draw: 'res.draw',
  hotseat: 'mode.hotseat',
};

const fmtDate = (iso: string) => {
  const d = parseDay(iso);
  return Number.isNaN(d.getTime()) ? '' : d.toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short', year: 'numeric' });
};
const fmtShort = (iso: string) => {
  const d = new Date(iso);
  return Number.isNaN(d.getTime())
    ? ''
    : d.toLocaleString(dateLocale(), { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
};

function Summary({ s }: { s: Stats }) {
  const w = totalWins(s);
  const l = totalLosses(s);
  const tiles: [string, string | number][] = [
    [t('pg.wins'), w],
    [t('pg.losses'), l],
    [t('pg.winRate'), w + l ? `${Math.round((w / (w + l)) * 100)}%` : '–'],
    [t('pg.streak'), s.streak],
    [t('pg.best'), s.bestStreak],
    [t('pg.total'), totalGames(s)],
    [t('pg.rounds'), s.rounds],
    [t('pg.hotseatGames'), s.hotseat.games],
  ];
  const rows: [string, { games: number; wins: number; losses: number }][] = [
    [t('pg.botLevel', { l: t('lvl.easy') }), s.bot.easy],
    [t('pg.botLevel', { l: t('lvl.normal') }), s.bot.normal],
    [t('pg.botLevel', { l: t('lvl.hard') }), s.bot.hard],
    [t('mode.campaign'), s.campaign],
    [t('mode.online'), s.online],
  ];
  const fav = favouriteRunes(s);
  return (
    <>
      <div className="pg-tiles">
        {tiles.map(([k, v]) => (
          <div className="pg-tile" key={k}>
            <b>{v}</b>
            <span>{k}</span>
          </div>
        ))}
      </div>
      <table className="pg-table">
        <thead>
          <tr>
            <th scope="col">{t('pg.mode')}</th>
            <th scope="col">{t('pg.games')}</th>
            <th scope="col">{t('pg.wonCol')}</th>
            <th scope="col">{t('pg.lostCol')}</th>
          </tr>
        </thead>
        <tbody>
          {rows.map(([k, m]) => (
            <tr key={k}>
              <th scope="row">{k}</th>
              <td>{m.games}</td>
              <td>{m.wins}</td>
              <td>{m.losses}</td>
            </tr>
          ))}
        </tbody>
      </table>
      <h3>{t('pg.favRunes')}</h3>
      {fav.length ? (
        <ul className="pg-runes">
          {fav.map((r) => (
            <li key={r.id}>
              <span className="pg-glyph" aria-hidden="true">
                {POWERS[r.id]?.rune ?? '?'}
              </span>
              <span>
                <b>{POWERS[r.id] ? powerName(r.id) : r.id}</b>
                <small>{t('pg.runeUse', { d: r.drafted, c: r.cast })}</small>
              </span>
            </li>
          ))}
        </ul>
      ) : (
        <p className="muted">{t('pg.noRunes')}</p>
      )}
      <h3>{t('pg.recent')}</h3>
      {s.recent.length ? (
        <ol className="pg-recent">
          {s.recent.map((g, i) => (
            <li key={i} className={`pg-${g.result}`}>
              <span className="pg-res">
                {g.result === 'hotseat' ? (g.winner ? t('pg.wonBy', { name: g.winner }) : t('mode.hotseat')) : RESULT_LABEL[g.result] ? t(RESULT_LABEL[g.result]) : g.result}
              </span>
              <span className="pg-meta">
                {MODE_LABEL[g.mode] ? t(MODE_LABEL[g.mode]) : g.mode}
                {g.level && LEVEL_LABEL[g.level] ? ` (${t(LEVEL_LABEL[g.level])})` : ''}
                {t('pg.meta', { o: g.opponent, r: g.rounds, a: g.hp?.[0] ?? 0, b: g.hp?.[1] ?? 0 })}
              </span>
              <time dateTime={g.date}>{fmtShort(g.date)}</time>
            </li>
          ))}
        </ol>
      ) : (
        <p className="muted">{t('pg.noRecent')}</p>
      )}
    </>
  );
}

export function Progress({ onClose }: { onClose: () => void }) {
  const titleId = useId();
  const [stats, setStats] = useState(loadStats);
  const [unlocked, setUnlocked] = useState(loadUnlocked);
  const [confirm, setConfirm] = useState<'stats' | 'saga' | null>(null);
  const [sagaReset, setSagaReset] = useState(false);
  /** Bumped on a reset so the pre-drawn share card is drawn again. */
  const [ver, setVer] = useState(0);
  useEffect(() => onUnlock(() => setUnlocked(loadUnlocked())), []);
  const got = ACHIEVEMENTS.filter((a) => unlocked[a.id]).length;
  return (
    <Modal onClose={onClose} labelledBy={titleId} cardClassName="modal-card progress">
      <button className="close" onClick={onClose} aria-label={t('common.close')}>
        ×
      </button>
      <h2 id={titleId}>{t('menu.progress')}</h2>
      <Summary s={stats} />
      <div className="share-btns pg-share">
        <ShareSummaryButton key={ver} />
      </div>
      <h3>
        {t('pg.ach')}{' '}
        <span className="pg-count">{t('pg.count', { a: got, b: ACHIEVEMENTS.length })}</span>
      </h3>
      <ul className="pg-ach">
        {ACHIEVEMENTS.map((a) => {
          const at = unlocked[a.id];
          return (
            <li key={a.id} className={at ? 'on' : 'off'}>
              <span className="pg-glyph" aria-hidden="true">
                {a.rune}
              </span>
              <span className="pg-ach-text">
                <b>{a.name}</b>
                <small>{a.text}</small>
                {at ? <small className="pg-date">{t('pg.earned', { date: fmtDate(at) })}</small> : <span className="sr-only">{t('pg.notEarned')}</span>}
              </span>
            </li>
          );
        })}
      </ul>
      <Transfer />
      <div className="pg-reset">
        {confirm === 'stats' ? (
          <>
            <p>{t('pg.resetStatsQ')}</p>
            <div className="share-btns">
              <button
                className="btn small ghost leave"
                onClick={() => {
                  resetStats();
                  setStats(loadStats());
                  revalidateLooks();
                  setConfirm(null);
                  setVer((v) => v + 1);
                }}
              >
                {t('pg.yesReset')}
              </button>
              <button className="btn small primary" autoFocus onClick={() => setConfirm(null)}>
                {t('common.cancel')}
              </button>
            </div>
          </>
        ) : confirm === 'saga' ? (
          <>
            <p>{t('pg.resetSagaQ')}</p>
            <div className="share-btns">
              <button
                className="btn small ghost leave"
                onClick={() => {
                  resetCampaignProgress();
                  revalidateLooks();
                  setConfirm(null);
                  setSagaReset(true);
                  setVer((v) => v + 1);
                }}
              >
                {t('pg.yesResetSaga')}
              </button>
              <button className="btn small primary" autoFocus onClick={() => setConfirm(null)}>
                {t('common.cancel')}
              </button>
            </div>
          </>
        ) : (
          <div className="share-btns">
            <button className="btn small ghost" onClick={() => setConfirm('stats')}>
              {t('pg.resetStats')}
            </button>
            <button className="btn small ghost" onClick={() => setConfirm('saga')}>
              {t('pg.resetSaga')}
            </button>
          </div>
        )}
        {sagaReset && !confirm && (
          <p className="pg-done" role="status">
            {t('pg.sagaWasReset')}
          </p>
        )}
      </div>
    </Modal>
  );
}

// ---------- moving progress between devices ----------

/** A few headline numbers of an import, so the player sees what they are about to load. */
function payloadSummary(p: ProgressPayload): string {
  const parts: string[] = [];
  const s = p.data['rf-stats'];
  if (s) parts.push(t('io.sumWins', { n: totalWins(parseStats(s)) }));
  try {
    const c = p.data['rf-campaign'];
    if (c) parts.push(t('io.sumSaga', { a: sagaBeaten(sanitize(JSON.parse(c))), b: SAGA.length }));
  } catch {
    /* unreadable campaign: it will be sanitized on load */
  }
  try {
    const a = p.data['rf-achievements'];
    if (a) parts.push(t('io.sumAch', { n: Object.keys(JSON.parse(a) as object).length }));
  } catch {
    /* ditto */
  }
  const d = new Date(p.at);
  const when = Number.isNaN(d.getTime())
    ? ''
    : t('io.saved', { date: d.toLocaleDateString(dateLocale(), { day: 'numeric', month: 'short', year: 'numeric' }) });
  return when + (parts.length ? parts.join(' · ') : t('io.settingsOnly'));
}

/**
 * Writes the import and restarts the app without the ?import= in the address. The restart is the
 * app's own: pagehide must not book a forfeit of a running game into the imported saves.
 */
function applyAndReload(p: ProgressPayload): boolean {
  if (!applyProgress(p)) return false;
  revalidateLooks();
  appNavigate(location.pathname);
  return true;
}

/** "Replace your progress?" step shared by the Progress screen and the import link. */
function ImportConfirm({ payload, onCancel }: { payload: ProgressPayload; onCancel: () => void }) {
  const [failed, setFailed] = useState(false);
  return (
    <div className="pg-io-confirm" role="alert">
      <p>{rich('io.replaceWarn')}</p>
      <p className="muted">{payloadSummary(payload)}</p>
      {failed && <p className="pg-io-error">{t('io.writeFail')}</p>}
      <div className="share-btns">
        <button className="btn small primary" onClick={() => setFailed(!applyAndReload(payload))}>
          {t('io.yesReplace')}
        </button>
        <button className="btn small ghost" autoFocus onClick={onCancel}>
          {t('common.cancel')}
        </button>
      </div>
    </div>
  );
}

export async function copyText(text: string, field: HTMLTextAreaElement | HTMLInputElement | null): Promise<boolean> {
  try {
    await navigator.clipboard.writeText(text);
    return true;
  } catch {
    if (!field) return false;
    field.focus();
    field.select();
    try {
      return document.execCommand('copy');
    } catch {
      return false;
    }
  }
}

function Transfer() {
  const [tab, setTab] = useState<'export' | 'import' | null>(null);
  const [code, setCode] = useState('');
  /** The trimmed code for the QR (see qrData). */
  const [qrCode, setQrCode] = useState('');
  const [copied, setCopied] = useState('');
  const [input, setInput] = useState('');
  const [error, setError] = useState('');
  const [payload, setPayload] = useState<ProgressPayload | null>(null);
  const field = useRef<HTMLTextAreaElement>(null);
  const inputId = useId();

  const openExport = async () => {
    setTab('export');
    setCopied('');
    const data = collectKeys();
    const [full, small] = await Promise.all([packProgress(data), packProgress(qrData(data))]);
    setCode(full);
    setQrCode(small);
  };
  const link = code ? importLink(code) : '';
  const qrLink = qrCode ? importLink(qrCode) : '';
  const canShare = typeof navigator !== 'undefined' && !!navigator.share;

  return (
    <section className="pg-io" aria-labelledby={`${inputId}-h`}>
      <h3 id={`${inputId}-h`}>{t('io.title')}</h3>
      <p className="muted">{t('io.intro')}</p>
      <div className="share-btns">
        <button className={`btn small ${tab === 'export' ? 'primary' : ''}`} aria-pressed={tab === 'export'} onClick={() => void openExport()}>
          {t('io.export')}
        </button>
        <button
          className={`btn small ${tab === 'import' ? 'primary' : ''}`}
          aria-pressed={tab === 'import'}
          onClick={() => {
            setTab('import');
            setError('');
            setPayload(null);
          }}
        >
          {t('io.import')}
        </button>
      </div>

      {tab === 'export' && (
        <div className="pg-io-panel">
          {!code ? (
            <p className="muted">{t('io.packing')}</p>
          ) : (
            <>
              <label className="pg-io-label" htmlFor={`${inputId}-out`}>
                {t('io.yourCode', { n: code.length })}
              </label>
              <textarea id={`${inputId}-out`} ref={field} className="pg-io-code" readOnly value={code} rows={4} onFocus={(e) => e.currentTarget.select()} />
              <div className="share-btns">
                <button
                  className="btn small"
                  onClick={async () => setCopied((await copyText(code, field.current)) ? t('io.copiedCode') : t('io.copyManual'))}
                >
                  {t('io.copy')}
                </button>
                {canShare && (
                  <button
                    className="btn small"
                    onClick={() => void navigator.share({ title: t('io.shareTitle'), text: t('io.shareText'), url: link }).catch(() => undefined)}
                  >
                    {t('io.sendLink')}
                  </button>
                )}
              </div>
              {copied && (
                <p className="pg-done" role="status">
                  {copied}
                </p>
              )}
              {qrLink.length <= QR_MAX ? (
                <div className="pg-io-qr">
                  <QrCode text={qrLink} ecl="L" />
                  <p className="muted">{t('io.qrHint')}</p>
                </div>
              ) : (
                <p className="muted">{t('io.tooLongQr')}</p>
              )}
            </>
          )}
        </div>
      )}

      {tab === 'import' && (
        <div className="pg-io-panel">
          {payload ? (
            <ImportConfirm payload={payload} onCancel={() => setPayload(null)} />
          ) : (
            <form
              onSubmit={async (e) => {
                e.preventDefault();
                setError('');
                try {
                  setPayload(await unpackProgress(input));
                } catch (err) {
                  setError(err instanceof ImportError ? err.message : t('io.err.corrupt'));
                }
              }}
            >
              <label className="pg-io-label" htmlFor={`${inputId}-in`}>
                {t('io.pasteLabel')}
              </label>
              <textarea
                id={`${inputId}-in`}
                className="pg-io-code"
                rows={4}
                value={input}
                spellCheck={false}
                autoCapitalize="off"
                autoCorrect="off"
                onChange={(e) => setInput(e.target.value)}
                aria-invalid={!!error}
                aria-describedby={error ? `${inputId}-err` : undefined}
              />
              {error && (
                <p id={`${inputId}-err`} className="pg-io-error" role="alert">
                  {error}
                </p>
              )}
              <div className="share-btns">
                <button className="btn small primary" type="submit" disabled={!input.trim()}>
                  {t('io.doImport')}
                </button>
              </div>
            </form>
          )}
        </div>
      )}
    </section>
  );
}

/**
 * Handles a `?import=<code>` link on startup: asks before replacing the progress. Render it once
 * anywhere in the app; it shows nothing unless the address has the parameter.
 */
export function ImportFromLink() {
  const titleId = useId();
  const [code] = useState(() => (typeof location === 'undefined' ? null : new URLSearchParams(location.search).get('import')));
  const [payload, setPayload] = useState<ProgressPayload | null>(null);
  const [error, setError] = useState('');
  const [open, setOpen] = useState(!!code);
  useEffect(() => {
    if (!code) return;
    let alive = true;
    unpackProgress(code).then(
      (p) => alive && setPayload(p),
      (e) => alive && setError(e instanceof ImportError ? e.message : t('io.err.corrupt')),
    );
    return () => {
      alive = false;
    };
  }, [code]);
  if (!open) return null;
  const close = () => {
    // drop the parameter so a reload does not ask again (keep any other ones, e.g. ?join=)
    const u = new URL(location.href);
    u.searchParams.delete('import');
    history.replaceState(history.state, '', u.pathname + u.search + u.hash);
    setOpen(false);
  };
  return (
    <Modal onClose={close} labelledBy={titleId} cardClassName="modal-card progress pg-io-modal">
      <button className="close" onClick={close} aria-label={t('common.close')}>
        ×
      </button>
      <h2 id={titleId}>{t('io.modalTitle')}</h2>
      {payload ? (
        <ImportConfirm payload={payload} onCancel={close} />
      ) : error ? (
        <>
          <p className="pg-io-error" role="alert">
            {t('io.linkFail', { err: error })}
          </p>
          <div className="share-btns">
            <button className="btn small" autoFocus onClick={close}>
              {t('common.close')}
            </button>
          </div>
        </>
      ) : (
        <p className="muted">{t('io.reading')}</p>
      )}
    </Modal>
  );
}

/** Small corner note for each newly unlocked achievement, one at a time. */
type Toast = { id: string; label: string; name: string };

const TOAST_LABEL: Record<CosmeticKind, Key> = { table: 'toast.table', dice: 'toast.dice', bowl: 'toast.bowl', coin: 'toast.coin', gem: 'toast.gem', stone: 'toast.stone' };

/** How long a notice stays up. */
const TOAST_MS = 3500;
/** A notice resumed after a hold stays at least this long, so it can still be read. */
const TOAST_MIN_MS = 1200;
/** After a round's playback ends the win/lose sting plays: notices wait this long so their chime isn't drowned. */
const STING_GAP_MS = 2000;

/**
 * Achievement and cosmetic unlock notices, one at a time, each with a soft chime. While `hold` is
 * set (a round is playing back) they wait, so a notice never gives away how the round ends, and
 * for a moment after it, while the win/lose sting plays. A notice cut off by a hold comes back
 * afterwards for the rest of its time, without a second chime.
 */
export function AchievementToasts({ hold = false }: { hold?: boolean }) {
  const [queue, setQueue] = useState<Toast[]>([]);
  useEffect(() => onUnlock((a) => setQueue((q) => [...q, { id: `a-${a.id}`, label: t('toast.ach'), name: a.name }])), []);
  useEffect(
    () =>
      onCosmeticUnlock((fresh) =>
        setQueue((q) => [
          ...q,
          // many at once (an update brought looks for old achievements): one notice, not a parade
          ...(fresh.length > 2
            ? [{ id: `c-${fresh[0].id}-${fresh.length}`, label: t('toast.looks'), name: t('toast.looksN', { n: fresh.length }) }]
            : fresh.map((c) => ({ id: `c-${c.id}`, label: t(TOAST_LABEL[c.kind]), name: c.name }))),
        ]),
      ),
    [],
  );
  useEffect(() => onPackOpened((pack) => setQueue((q) => [...q, { id: `c-pack-${pack}`, label: t('shop.confirmed'), name: t(`shop.${pack}`) }])), []);
  // a short pause right after a hold ends (the sting)
  const [gap, setGap] = useState(false);
  const wasHeld = useRef(hold);
  useEffect(() => {
    if (hold) {
      wasHeld.current = true;
      setGap(false);
      return;
    }
    if (!wasHeld.current) return;
    wasHeld.current = false;
    setGap(true);
    const tm = setTimeout(() => setGap(false), STING_GAP_MS);
    return () => clearTimeout(tm);
  }, [hold]);
  // the notice already shown (chimed) and how much of its time is left
  const shown = useRef<{ id: string; left: number } | null>(null);
  const cur = hold || gap ? undefined : queue[0];
  useEffect(() => {
    if (!cur) return;
    let left = TOAST_MS;
    if (shown.current?.id === cur.id) left = shown.current.left;
    else {
      shown.current = { id: cur.id, left };
      if (cur.id.startsWith('c-')) sfx.reward();
      else sfx.toast();
    }
    const from = performance.now();
    const tm = setTimeout(() => {
      shown.current = null;
      setQueue((q) => q.slice(1));
    }, left);
    return () => {
      clearTimeout(tm);
      // interrupted (a hold began): keep the rest of its time for later
      if (shown.current?.id === cur.id) shown.current.left = Math.max(TOAST_MIN_MS, left - (performance.now() - from));
    };
  }, [cur]);
  return (
    <div className="ach-toast-wrap" aria-live="polite" role="status">
      {cur && (
        <div className="ach-toast" key={cur.id}>
          <span className="ach-medal" aria-hidden="true">
            <StarIcon />
          </span>
          <span>
            <small>{cur.label}</small>
            <b>{cur.name}</b>
          </span>
        </div>
      )}
    </div>
  );
}

// ---------- "install the app" prompt ----------

interface InstallEvent extends Event {
  prompt(): Promise<void>;
  userChoice: Promise<{ outcome: 'accepted' | 'dismissed' }>;
}
let deferred: InstallEvent | null = null;
const installListeners = new Set<() => void>();
if (typeof window !== 'undefined') {
  // the browser may fire this before React mounts: catch it at module load
  window.addEventListener('beforeinstallprompt', (e) => {
    e.preventDefault();
    deferred = e as InstallEvent;
    installListeners.forEach((f) => f());
  });
  window.addEventListener('appinstalled', () => {
    deferred = null;
    installListeners.forEach((f) => f());
  });
}

/** "Install" button, shown only while the browser offers to install the app. */
export function InstallButton() {
  const [can, setCan] = useState(!!deferred);
  useEffect(() => {
    const f = () => setCan(!!deferred);
    installListeners.add(f);
    f();
    return () => {
      installListeners.delete(f);
    };
  }, []);
  if (!can) return null;
  return (
    <button
      className="btn ghost"
      onClick={() => {
        const e = deferred;
        if (!e) return;
        deferred = null;
        setCan(false);
        void e.prompt().catch(() => undefined);
      }}
    >
      {t('install.button')}
    </button>
  );
}
