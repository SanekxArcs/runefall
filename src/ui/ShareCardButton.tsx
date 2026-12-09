import { useEffect, useRef, useState } from 'react';
import { SAGA, loadProgress, sagaBeaten } from '../engine/campaign';
import type { GameState, Seat } from '../engine/engine';
import { ACHIEVEMENTS, loadUnlocked } from './achievements';
import { ResultCardInfo, SummaryCardInfo, renderResultCard, renderSummaryCard, shareImage } from './shareCard';
import { favouriteRunes, loadStats, totalGames, totalWins } from './stats';
import { t } from '../i18n';

/**
 * "Share" button for a share card. The picture is drawn as soon as the button mounts, so a
 * tap can call navigator.share right away: Safari drops the share sheet if the tap's gesture has
 * expired while we were still drawing.
 */
function ShareCardButton({ render, filename, text, className = 'btn' }: { render: () => Promise<Blob>; filename: string; text: string; className?: string }) {
  const blob = useRef<Promise<Blob> | null>(null);
  const [status, setStatus] = useState('');
  const [busy, setBusy] = useState(false);
  const renderRef = useRef(render);
  renderRef.current = render;
  useEffect(() => {
    const t = setTimeout(() => {
      blob.current = renderRef.current();
      blob.current.catch(() => undefined);
    }, 300);
    return () => clearTimeout(t);
  }, []);
  return (
    <>
      <button
        className={className}
        disabled={busy}
        onClick={async () => {
          setBusy(true);
          setStatus('');
          try {
            blob.current ??= renderRef.current();
            const r = await shareImage(await blob.current, filename, text);
            if (r === 'downloaded') setStatus(t('share.saved'));
          } catch {
            blob.current = null;
            setStatus(t('share.fail'));
          }
          setBusy(false);
        }}
      >
        {t('share.button')}
      </button>
      {status && (
        <span className="share-status" role="status">
          {status}
        </span>
      )}
    </>
  );
}

export function resultCardInfo(state: GameState, bottom: Seat, local: boolean, note?: string): ResultCardInfo {
  const w = state.winner;
  const me = state.players[bottom];
  const them = state.players[(1 - bottom) as Seat];
  const title =
    w === 'draw'
      ? t('share.draw')
      : local
        ? t('share.winsName', { name: state.players[w as Seat].name })
        : w === bottom
          ? t('share.win')
          : t('share.loss');
  return {
    title,
    tone: w === 'draw' ? 'draw' : w === bottom ? 'win' : 'loss',
    sides: [
      { name: me.name, hp: me.hp, powers: me.powers },
      { name: them.name, hp: them.hp, powers: them.powers },
    ],
    rounds: state.round,
    note,
  };
}

/** Share card of a finished duel (for GameOver). `note`: Saga foe, trophy or trial streak. */
export function ShareResultButton({ state, bottom, local, note }: { state: GameState; bottom: Seat; local: boolean; note?: string }) {
  const info = resultCardInfo(state, bottom, local, note);
  const text =
    info.tone === 'draw' ? t('share.textDraw') : t(local ? 'share.textLocal' : 'share.textMine', { title: info.title });
  return <ShareCardButton render={() => renderResultCard(info)} filename="runefall-duel.png" text={text} className="btn ghost" />;
}

export function summaryCardInfo(): SummaryCardInfo {
  const s = loadStats();
  const p = loadProgress();
  const unlocked = loadUnlocked();
  return {
    wins: totalWins(s),
    games: totalGames(s),
    bestStreak: s.bestStreak,
    sagaBeaten: sagaBeaten(p),
    sagaTotal: SAGA.length,
    trialBest: p.bestStreak,
    achievements: ACHIEVEMENTS.filter((a) => unlocked[a.id]).length,
    achievementsTotal: ACHIEVEMENTS.length,
    runes: favouriteRunes(s).map((r) => r.id),
  };
}

/** Share card with the overall progress (for the Progress screen). */
export function ShareSummaryButton() {
  return <ShareCardButton render={() => renderSummaryCard(summaryCardInfo())} filename="runefall-progress.png" text={t('share.summaryText')} className="btn small" />;
}
