import { useEffect, useId, useRef, useState, useSyncExternalStore } from 'react';
import '../shop.css';
import { t } from '../i18n/react';
import { ACCOUNTS } from '../sync/run';
import { readMeta } from '../sync/sync';
import { COSMETICS, isUnlocked } from './cosmetics';
import { Modal } from './Modal';
import { copyText } from './Progress';
import {
  type Outcome,
  PACKS,
  type PackId,
  SINGLE_PACKS,
  allWorthIt,
  announcePack,
  arrivedCode,
  closeArrival,
  extractPurchaseCode,
  forgetCode,
  isStored,
  loadPurchases,
  onArrival,
  onPurchases,
  onSale,
  openedBy,
  packUrl,
  packsOnSale,
  redeem,
} from './purchases';
import { isGift } from './gifts';
import { sfx } from './sound';

// The paid packs in the menus: a calm offer under a look picker, the owner's codes with "Restore
// purchase", and the window that greets a buyer who comes back from the payment page.

const PACK_NAME = { dice: 'shop.dice', tables: 'shop.tables', bowls: 'shop.bowls', coins: 'shop.coins', gems: 'shop.gems', stones: 'shop.stones', all: 'shop.all', support: 'shop.support' } as const;
const PACK_NOTE = { dice: 'shop.note', tables: 'shop.note', bowls: 'shop.note', coins: 'shop.note', gems: 'shop.note', stones: 'shop.note', all: 'shop.noteAll', support: 'shop.noteSupport' } as const;

/** Re-renders when a purchase changes; the value is good as a memo key. */
export const usePurchases = () => useSyncExternalStore(onPurchases, () => JSON.stringify(loadPurchases()));

const outcomeText = (r: Outcome, code: string) =>
  r.status === 'paid' ? t(isGift(code) ? 'shop.s.gift' : 'shop.s.paid', { name: r.packs.map((p) => t(PACK_NAME[p])).join(', ') }) : t(`shop.s.${r.status}`);
/** Asking again may help. */
const canRetry = (r: Outcome) => r.status === 'pending' || r.status === 'error' || r.status === 'offline';

/**
 * One pack with its price; nothing while the payment site does not sell it, or once it has nothing
 * left to open. The pack with every earnable look is offered only while it is the better deal (see
 * allWorthIt), and an owner of a smaller pack is told that it is in there too. The first press tells
 * what the buyer has to know, the link to the payment page comes after that.
 */
export function PackOffer({ pack }: { pack: PackId }) {
  usePurchases();
  const [asked, setAsked] = useState(false);
  const { owned } = loadPurchases();
  const closed = (p: PackId) => COSMETICS.some((c) => c.pack === p && !isUnlocked(c.id));
  if (!onSale(pack)) return null;
  if (pack === 'all' ? !allWorthIt(SINGLE_PACKS.filter(closed)) : !closed(pack)) return null;
  const note = pack === 'all' && SINGLE_PACKS.some((p) => owned[p]) ? 'shop.noteAllOwner' : PACK_NOTE[pack];
  const { price } = PACKS[pack];
  const name = t(PACK_NAME[pack]);
  return (
    <div className={pack === 'support' ? 'pack-offer support' : 'pack-offer'}>
      {pack === 'support' && <img src="/support-set.webp" width={880} height={440} alt={t('shop.supportAlt')} loading="lazy" />}
      <p>
        <b>{name}</b>
        <span className="muted small">{t(note)}</span>
      </p>
      {!asked && (
        <button className="btn small" aria-label={t('shop.buyLabel', { name, price })} onClick={() => setAsked(true)}>
          {t('shop.buy', { price })}
        </button>
      )}
      {asked && <BeforeBuying pack={pack} onCancel={() => setAsked(false)} />}
    </div>
  );
}

function BeforeBuying({ pack, onCancel }: { pack: PackId; onCancel: () => void }) {
  const signedIn = ACCOUNTS && !!readMeta()?.on;
  const title = signedIn ? 'shop.accTitle' : 'shop.askTitle';
  const box = useRef<HTMLDivElement>(null);
  // the button just pressed is gone: keep the focus here, so the notice is read out
  useEffect(() => box.current?.focus(), []);
  return (
    <div className="pack-ask" ref={box} tabIndex={-1} role="group" aria-label={t(title)}>
      <b>{t(title)}</b>
      <span>{t(signedIn ? 'shop.accText' : ACCOUNTS ? 'shop.signInText' : 'shop.askText')}</span>
      <div className="shop-btns">
        <a className="btn small primary" href={packUrl(pack)} target="_blank" rel="noopener noreferrer">
          {t('shop.pay', { price: PACKS[pack].price })}
        </a>
        <button className="btn small ghost" onClick={onCancel}>
          {t('shop.cancel')}
        </button>
      </div>
    </div>
  );
}

/** A purchase code to look at and copy. */
function CodeField({ code, label }: { code: string; label: string }) {
  const id = useId();
  const field = useRef<HTMLInputElement>(null);
  const [note, setNote] = useState('');
  return (
    <div className="code-field">
      <label htmlFor={id}>{label}</label>
      <div className="code-row">
        <input id={id} ref={field} className="code-text" readOnly value={code} onFocus={(e) => e.currentTarget.select()} />
        <button className="btn small ghost" onClick={async () => setNote((await copyText(code, field.current)) ? t('shop.copied') : t('shop.copyManual'))}>
          {t('shop.copy')}
        </button>
      </div>
      <p className="muted small" role="status">
        {note}
      </p>
    </div>
  );
}

const NotStored = () => (isStored() ? null : <p className="shop-bad">{t('shop.notStored')}</p>);

/** Settings: codes of owned packs, codes still waiting for an answer, and "Restore purchase". */
export function PurchaseBox() {
  usePurchases();
  const { owned, waiting } = loadPurchases();
  const packs = (Object.keys(PACKS) as PackId[]).filter((p) => owned[p]);
  const id = useId();
  const [open, setOpen] = useState(false);
  const [input, setInput] = useState('');
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<Outcome | null>(null);
  const [asked, setAsked] = useState('');
  const check = async (code: string) => {
    setAsked(extractPurchaseCode(code));
    setBusy(true);
    setResult(null);
    const r = await redeem(code);
    setBusy(false);
    setResult(r);
    if (r.status === 'paid') {
      sfx.reward();
      setInput('');
    }
  };
  const all = !!owned.all && !!owned.support;
  if (!packsOnSale() && !packs.length && !waiting.length) return null;
  return (
    <section className="shop-box">
      <h4>{t('shop.title')}</h4>
      {packs.map((p) => (
        <CodeField key={p} code={owned[p]!} label={t('shop.yourCode', { name: t(PACK_NAME[p]) })} />
      ))}
      {waiting.map((c) => (
        <div className="code-wait" key={c}>
          <CodeField code={c} label={t('shop.waiting')} />
          <div className="shop-btns">
            <button className="btn small" disabled={busy} onClick={() => void check(c)}>
              {t('shop.retry')}
            </button>
            <button
              className="btn small ghost"
              disabled={busy}
              aria-label={t('shop.forgetLabel', { code: `…${c.slice(-6)}` })}
              onClick={() => {
                forgetCode(c);
                setResult(null);
              }}
            >
              {t('shop.forget')}
            </button>
          </div>
        </div>
      ))}
      {!all && (
        <button className="btn small ghost" aria-expanded={open} aria-controls={`${id}-form`} onClick={() => setOpen(!open)}>
          {t('shop.restore')}
        </button>
      )}
      {!all && open && (
        <form
          id={`${id}-form`}
          onSubmit={(e) => {
            e.preventDefault();
            void check(input);
          }}
        >
          <p className="muted small">{t('shop.restoreNote')}</p>
          <label htmlFor={`${id}-in`}>{t('shop.codeLabel')}</label>
          <div className="code-row">
            <input
              id={`${id}-in`}
              className="code-text"
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="cs_live_…"
              spellCheck={false}
              autoCapitalize="off"
              autoCorrect="off"
              autoComplete="off"
              aria-invalid={result?.status === 'wrong' || result?.status === 'other'}
              aria-describedby={`${id}-msg`}
            />
            <button className="btn small primary" type="submit" disabled={busy || !input.trim()}>
              {t('shop.check')}
            </button>
          </div>
        </form>
      )}
      <p id={`${id}-msg`} className={`shop-msg ${result && result.status !== 'paid' ? 'shop-bad' : ''}`} role="status">
        {busy ? t('shop.checking') : result ? outcomeText(result, asked) : ''}
      </p>
      <NotStored />
    </section>
  );
}

/** Greets a buyer back from the payment page (`#unlock=CODE`); shows nothing otherwise. */
export function PurchaseReturn({ onLooks }: { onLooks: () => void }) {
  const code = useSyncExternalStore(onArrival, arrivedCode);
  return code === null ? null : <ReturnWindow key={code} code={code} onLooks={onLooks} />;
}

function ReturnWindow({ code, onLooks }: { code: string; onLooks: () => void }) {
  const titleId = useId();
  const [result, setResult] = useState<Outcome | null>(null);
  const alive = useRef(true);
  const check = async () => {
    setResult(null);
    const r = await redeem(code);
    if (!alive.current) {
      // closed before the answer came: a small notice tells instead
      if (r.status === 'paid') r.packs.forEach(announcePack);
      return;
    }
    setResult(r);
    if (r.status === 'paid') sfx.reward();
  };
  useEffect(() => {
    alive.current = true;
    void check();
    const again = () => void check();
    window.addEventListener('online', again);
    // another tab may get the answer first
    const off = onPurchases(() => {
      const opened = openedBy(code);
      if (opened) setResult(opened);
    });
    return () => {
      alive.current = false;
      window.removeEventListener('online', again);
      off();
    };
  }, []);
  const paid = result?.status === 'paid';
  return (
    <Modal onClose={closeArrival} labelledBy={titleId} cardClassName="modal-card shop-return">
      <button className="close" onClick={closeArrival} aria-label={t('common.close')}>
        ×
      </button>
      <h2 id={titleId}>{paid ? t(isGift(code) ? 'shop.giftOpen' : 'shop.confirmed') : t('shop.title')}</h2>
      <p className={result && !paid ? 'shop-bad' : undefined} role="status">
        {result ? outcomeText(result, code) : t('shop.checking')}
      </p>
      {result && (
        <>
          <CodeField code={code} label={t('shop.codeLabel')} />
          {paid && <p className="muted small">{t('shop.keepCode')}</p>}
          <NotStored />
        </>
      )}
      <div className="shop-btns">
        {paid && (
          <button
            className="btn primary"
            onClick={() => {
              closeArrival();
              onLooks();
            }}
          >
            {t('shop.toLooks')}
          </button>
        )}
        {result && canRetry(result) && (
          <button className="btn primary" onClick={() => void check()}>
            {t('shop.retry')}
          </button>
        )}
        <button className="btn ghost" onClick={closeArrival}>
          {t('common.close')}
        </button>
      </div>
    </Modal>
  );
}
