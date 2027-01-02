import { useId, useState } from 'react';
import '../about.css';
import { getLang } from '../i18n';
import { t } from '../i18n/react';
import { BUILD, checkBuild, reinstall } from '../update';
import { Modal } from './Modal';
import { tipUrl } from './purchases';
import { sfx } from './sound';

const LINKS = {
  github: 'https://github.com/SanekxArcs',
  site: 'https://o-d.dev/',
  telegram: 'https://t.me/Sanekx_Arcs',
};

const Out = ({ href, className = 'btn ghost', children }: { href: string; className?: string; children: string }) => (
  <a className={className} href={href} target="_blank" rel="noopener noreferrer">
    {children}
  </a>
);

/** The terms of use and the privacy page, in the language of the game. */
export const LegalLinks = () => (
  <>
    <a href={`/terms.html#${getLang()}`} target="_blank" rel="noopener">
      {t('legal.terms')}
    </a>
    {' · '}
    <a href={`/privacy.html#${getLang()}`} target="_blank" rel="noopener">
      {t('acc.privacy')}
    </a>
  </>
);

/** Version of the game and a way to fetch a fresh one: an installed app has no reload button. */
export function UpdateBox({ inGame }: { inGame: boolean }) {
  const [state, setState] = useState<'idle' | 'busy' | 'latest' | 'offline'>('idle');
  const run = async () => {
    sfx.ui();
    setState('busy');
    const r = await checkBuild();
    if (r === 'offline') return setState('offline');
    // a second press on the newest build reloads the files anyway
    if (r === 'latest' && state !== 'latest') return setState('latest');
    await reinstall();
  };
  return (
    <div className="update-box">
      <p className="muted small">{t('about.version', { v: BUILD.version, date: BUILD.date, c: BUILD.commit })}</p>
      <button className="btn ghost" onClick={() => void run()} disabled={inGame || state === 'busy'}>
        {t(state === 'busy' ? 'update.busy' : state === 'latest' ? 'update.again' : 'update.check')}
      </button>
      <p className="muted small" role="status">
        {inGame ? t('update.inGame') : state === 'latest' ? t('update.latest') : state === 'offline' ? t('update.offline') : t('update.note')}
      </p>
    </div>
  );
}

export function About({ onClose, inGame }: { onClose: () => void; inGame: boolean }) {
  const titleId = useId();
  const [copied, setCopied] = useState(false);
  const url = `${location.origin}/`;
  const copy = () =>
    void navigator.clipboard?.writeText(url).then(
      () => {
        setCopied(true);
        setTimeout(() => setCopied(false), 1800);
      },
      () => undefined,
    );
  return (
    <Modal onClose={onClose} labelledBy={titleId} cardClassName="modal-card settings about">
      <button className="close" onClick={onClose} aria-label={t('common.close')}>
        ×
      </button>
      <h2 id={titleId}>{t('about.title')}</h2>
      <p>{t('about.game')}</p>

      <section>
        <h4>{t('about.author')}</h4>
        <p>{t('about.me')}</p>
        <div className="about-links">
          <Out href={LINKS.github}>GitHub</Out>
          <Out href={LINKS.site}>{t('about.site')}</Out>
          <Out href={LINKS.telegram}>Telegram</Out>
        </div>
      </section>

      <section>
        <h4>{t('about.tipTitle')}</h4>
        <p>{t('about.tipText')}</p>
        <div className="about-links">
          <Out href={tipUrl()} className="btn primary">
            {t('about.tip')}
          </Out>
        </div>
      </section>

      <section>
        <h4>{t('about.share')}</h4>
        <p>{t('about.shareText')}</p>
        <div className="about-links">
          {'share' in navigator && (
            <button className="btn ghost" onClick={() => void navigator.share({ title: 'Runefall', text: t('lobby.shareText'), url }).catch(() => undefined)}>
              {t('about.send')}
            </button>
          )}
          <button className="btn ghost" onClick={copy}>
            {copied ? t('lobby.copied') : t('lobby.copy')}
          </button>
        </div>
      </section>

      <section>
        <h4>{t('about.updates')}</h4>
        <UpdateBox inGame={inGame} />
      </section>

      <p className="legal-links">
        <LegalLinks />
      </p>
    </Modal>
  );
}
