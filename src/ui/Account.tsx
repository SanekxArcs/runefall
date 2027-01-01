import { type FormEvent, useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import { Key, dateLocale } from '../i18n';
import { rich, t } from '../i18n/react';
import { appReload } from '../reload';
import { clearSaves, readMeta } from '../sync/sync';
import { type LoginError, type Who, askCode, deleteAccount, enter, getSyncState, isOthers, onSyncState, sendCode, signOut, syncNow } from '../sync/run';
import { Modal } from './Modal';
import { sfx } from './sound';

const ERROR: Record<LoginError, Key> = {
  email: 'acc.e.email',
  code: 'acc.e.code',
  wait: 'acc.e.wait',
  mail: 'acc.e.mail',
  offline: 'acc.e.offline',
  server: 'acc.e.server',
};

type Step = { at: 'email' } | { at: 'code' } | { at: 'whose'; who: Who } | { at: 'in' };

/** Sign-in with a code from an e-mail, typed right here: a link would open outside an installed app. */
export function Account({ onClose }: { onClose: () => void }) {
  const titleId = useId();
  const sync = useSyncExternalStore(onSyncState, getSyncState);
  const [step, setStep] = useState<Step>(() => (readMeta()?.on ? { at: 'in' } : { at: 'email' }));
  const [email, setEmail] = useState(() => readMeta()?.email ?? '');
  const [code, setCode] = useState('');
  const [error, setError] = useState<LoginError | null>(null);
  const [busy, setBusy] = useState(false);
  const [note, setNote] = useState<Key | null>(null);
  const [asking, setAsking] = useState(false);
  /** Progress from elsewhere was written here: what is on the screen behind is out of date. */
  const fresh = useRef(false);
  const field = useRef<HTMLInputElement>(null);
  useEffect(() => field.current?.focus(), [step.at]);
  // the session ended on the server: back to the first step
  useEffect(() => {
    if (sync === 'signedOut') {
      setStep({ at: 'email' });
      setNote('acc.signedOut');
    }
  }, [sync]);

  const close = () => {
    onClose();
    if (fresh.current) appReload();
  };
  const run = async (f: () => Promise<void>) => {
    if (busy) return;
    setBusy(true);
    setError(null);
    setNote(null);
    try {
      await f();
    } finally {
      setBusy(false);
    }
  };
  const mail = () =>
    run(async () => {
      const e = await askCode(email);
      if (e) return setError(e);
      setCode('');
      setStep({ at: 'code' });
    });
  const goIn = async (who: Who) => {
    setStep({ at: 'in' });
    if (await enter(who)) fresh.current = true;
    if (getSyncState() === 'idle') sfx.reward();
  };
  const verify = () =>
    run(async () => {
      const r = await sendCode(email, code);
      if (typeof r === 'string') return setError(r);
      if (isOthers(r)) return setStep({ at: 'whose', who: r });
      await goIn(r);
    });
  const submit = (f: () => Promise<void>) => (e: FormEvent) => {
    e.preventDefault();
    void f();
  };
  const meta = readMeta();
  const problem = error && (
    <p className="shop-msg shop-bad" role="alert">
      {t(ERROR[error])}
    </p>
  );

  return (
    <Modal onClose={close} labelledBy={titleId} cardClassName="modal-card settings account">
      <button className="close" onClick={close} aria-label={t('common.close')}>
        ×
      </button>
      <h2 id={titleId}>{t('acc.title')}</h2>

      {note && <p role="status">{t(note)}</p>}

      {step.at === 'email' && (
        <section className="shop-box">
          <p>{t('acc.why')}</p>
          <form onSubmit={submit(mail)} noValidate>
            <label htmlFor={`${titleId}-mail`}>{t('acc.email')}</label>
            <input
              id={`${titleId}-mail`}
              ref={field}
              className="code-text"
              type="email"
              inputMode="email"
              autoComplete="email"
              value={email}
              onChange={(e) => setEmail(e.target.value)}
              aria-invalid={error === 'email'}
            />
            {problem}
            <button className="btn primary" type="submit" disabled={busy || !email.trim()}>
              {t(busy ? 'acc.sending' : 'acc.send')}
            </button>
          </form>
          <p className="muted small">
            {t('acc.privacyNote')}{' '}
            <a href="/privacy.html" target="_blank" rel="noopener">
              {t('acc.privacy')}
            </a>
          </p>
        </section>
      )}

      {step.at === 'code' && (
        <section className="shop-box">
          <p>{rich('acc.sent', { email: email.trim() })}</p>
          <form onSubmit={submit(verify)}>
            <label htmlFor={`${titleId}-code`}>{t('acc.code')}</label>
            <input
              id={`${titleId}-code`}
              ref={field}
              className="code-text acc-code"
              inputMode="numeric"
              autoComplete="one-time-code"
              maxLength={9}
              value={code}
              onChange={(e) => setCode(e.target.value)}
              aria-invalid={error === 'code'}
            />
            {problem}
            <button className="btn primary" type="submit" disabled={busy || code.replace(/\D/g, '').length !== 6}>
              {t(busy ? 'acc.checking' : 'acc.enter')}
            </button>
          </form>
          <p className="muted small">{t('acc.spam')}</p>
          <div className="shop-btns">
            <button className="btn small ghost" disabled={busy} onClick={() => void mail()}>
              {t('acc.again')}
            </button>
            <button
              className="btn small ghost"
              disabled={busy}
              onClick={() => {
                setError(null);
                setStep({ at: 'email' });
              }}
            >
              {t('acc.otherMail')}
            </button>
          </div>
        </section>
      )}

      {step.at === 'whose' && (
        <section className="shop-box">
          <p>{t('acc.whose')}</p>
          <div className="shop-btns">
            <button
              className="btn primary"
              disabled={busy}
              onClick={() =>
                void run(async () => {
                  clearSaves();
                  fresh.current = true;
                  await goIn(step.who);
                })
              }
            >
              {t('acc.onlyAccount')}
            </button>
            <button className="btn ghost" disabled={busy} onClick={() => void run(() => goIn(step.who))}>
              {t('acc.addMine')}
            </button>
          </div>
          <p className="muted small">{t('acc.whoseNote')}</p>
        </section>
      )}

      {step.at === 'in' && meta && (
        <section className="shop-box">
          <p>{rich('acc.in', { email: meta.email })}</p>
          <p className={sync === 'offline' || sync === 'server' ? 'shop-msg shop-bad' : 'shop-msg'} role="status">
            {sync === 'busy'
              ? t('acc.syncing')
              : sync === 'offline' || sync === 'server'
                ? t(`acc.s.${sync}`)
                : meta.at
                  ? t('acc.synced', { when: new Date(meta.at).toLocaleString(dateLocale(), { day: 'numeric', month: 'long', hour: '2-digit', minute: '2-digit' }) })
                  : ''}
          </p>
          {asking ? (
            <div role="group" aria-label={t('acc.delete')}>
              <p>{t('acc.deleteQ')}</p>
              <div className="shop-btns">
                <button
                  className="btn small ghost leave"
                  disabled={busy}
                  onClick={() =>
                    void run(async () => {
                      setAsking(false);
                      if (!(await deleteAccount())) return setError('server');
                      setEmail('');
                      setStep({ at: 'email' });
                      setNote('acc.deleted');
                    })
                  }
                >
                  {t('acc.deleteYes')}
                </button>
                <button className="btn small" onClick={() => setAsking(false)}>
                  {t('common.cancel')}
                </button>
              </div>
            </div>
          ) : (
            <div className="shop-btns">
              <button
                className="btn small"
                disabled={busy || sync === 'busy'}
                onClick={() =>
                  void run(async () => {
                    if (await syncNow()) fresh.current = true;
                  })
                }
              >
                {t('acc.now')}
              </button>
              <button
                className="btn small ghost"
                disabled={busy || sync === 'busy'}
                onClick={() =>
                  void run(async () => {
                    if (!(await signOut())) return setError('server');
                    setStep({ at: 'email' });
                    setNote('acc.out');
                  })
                }
              >
                {t('acc.signOut')}
              </button>
              <button className="btn small ghost" disabled={busy || sync === 'busy'} onClick={() => setAsking(true)}>
                {t('acc.delete')}
              </button>
            </div>
          )}
          {problem}
        </section>
      )}
    </Modal>
  );
}
