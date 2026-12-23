import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Avatar } from '../../components/Avatar';
import { GameButton } from '../../components/GameButton';
import { InviteQrCode } from '../../components/InviteQrCode';
import { tapLight } from '../../haptics';
import { buildInviteUrl, sortPlayersByScore } from '../../online/onlineLogic';
import type { OnlineCategories } from '../../online/onlineTypes';
import { playTap } from '../../sound';
import type { OnlinePhaseProps } from './phaseProps';

async function copyTextToClipboard(text: string): Promise<boolean> {
  if (typeof navigator !== 'undefined' && navigator.clipboard?.writeText) {
    try {
      await navigator.clipboard.writeText(text);
      return true;
    } catch {
      /* fall through to legacy copy */
    }
  }

  if (typeof document === 'undefined' || !document.body) return false;
  const textarea = document.createElement('textarea');
  textarea.value = text;
  textarea.setAttribute('readonly', '');
  textarea.style.position = 'fixed';
  textarea.style.top = '0';
  textarea.style.left = '-9999px';
  textarea.style.opacity = '0';
  textarea.style.pointerEvents = 'none';
  document.body.appendChild(textarea);
  try {
    textarea.select();
    textarea.setSelectionRange(0, text.length);
    return document.execCommand('copy');
  } catch {
    return false;
  } finally {
    document.body.removeChild(textarea);
  }
}

interface OnlineLobbyProps extends OnlinePhaseProps {
  categories: OnlineCategories | null;
  onRetryCategories: () => void;
}

export function OnlineLobby({
  view,
  pending,
  send,
  categories,
  onRetryCategories,
}: OnlineLobbyProps) {
  const { you, players, settings } = view;

  // Local strings so the host can clear a field without fighting the input.
  const [playerCount, setPlayerCount] = useState(String(settings.playerCount));
  const [undercoverCount, setUndercoverCount] = useState(String(settings.undercoverCount));
  const [mrWhiteCount, setMrWhiteCount] = useState(String(settings.mrWhiteCount));
  const [category, setCategory] = useState(settings.category);
  const [mrWhiteHints, setMrWhiteHints] = useState(Boolean(settings.mrWhiteHints));
  const [copyState, setCopyState] = useState<'idle' | 'copied' | 'fallback'>('idle');
  const lastSettingsRef = useRef(settings);
  const copyTimerRef = useRef<number | null>(null);

  useEffect(() => {
    return () => {
      if (copyTimerRef.current !== null) window.clearTimeout(copyTimerRef.current);
    };
  }, []);

  const inviteUrl =
    typeof window !== 'undefined'
      ? buildInviteUrl(window.location.origin, window.location.pathname, view.roomCode)
      : `?room=${encodeURIComponent(view.roomCode.trim().toUpperCase())}`;

  const copyInviteLink = async () => {
    playTap();
    void tapLight();
    if (copyTimerRef.current !== null) {
      window.clearTimeout(copyTimerRef.current);
      copyTimerRef.current = null;
    }
    const ok = await copyTextToClipboard(inviteUrl);
    if (ok) {
      setCopyState('copied');
      copyTimerRef.current = window.setTimeout(() => {
        setCopyState('idle');
        copyTimerRef.current = null;
      }, 2200);
    } else {
      setCopyState('fallback');
    }
  };

  // Reset a field only when that server value actually changed. Unrelated
  // pushes (a player joining, someone reconnecting) leave the draft alone.
  useEffect(() => {
    const previous = lastSettingsRef.current;
    if (previous.playerCount !== settings.playerCount) setPlayerCount(String(settings.playerCount));
    if (previous.undercoverCount !== settings.undercoverCount) {
      setUndercoverCount(String(settings.undercoverCount));
    }
    if (previous.mrWhiteCount !== settings.mrWhiteCount) setMrWhiteCount(String(settings.mrWhiteCount));
    if (previous.category !== settings.category) setCategory(settings.category);
    if (Boolean(previous.mrWhiteHints) !== Boolean(settings.mrWhiteHints)) {
      setMrWhiteHints(Boolean(settings.mrWhiteHints));
    }
    lastSettingsRef.current = settings;
  }, [settings]);

  const categoryOptions = categories
    ? [categories.allCategory, ...categories.categories]
    : [];
  const options = categoryOptions.includes(category)
    ? categoryOptions
    : [category, ...categoryOptions];

  const saveSettings = (event?: FormEvent) => {
    event?.preventDefault();
    send('settings', {
      settings: {
        playerCount: Number(playerCount),
        undercoverCount: Number(undercoverCount),
        mrWhiteCount: Number(mrWhiteCount),
        category,
        mrWhiteHints,
      },
    });
  };

  const gamesPlayed = view.gamesPlayed ?? 0;
  const rankedPlayers = gamesPlayed > 0 ? sortPlayersByScore(players) : [];
  const topScore = rankedPlayers.length > 0 ? (rankedPlayers[0].score ?? 0) : 0;

  return (
    <div className="online-phase online-lobby" data-testid="online-lobby">
      <div>
        <h1 className="online-title">Lobby</h1>
        <div className="online-lobby__invite">
          <InviteQrCode url={inviteUrl} size={208} />
          <div className="online-lobby__share">
            <p className="online-hint online-hint--center">
              Share this code: <strong className="online-hint__code">{view.roomCode}</strong>
            </p>
            <button
              type="button"
              className={`online-small-btn online-copy-btn ${copyState === 'copied' ? 'is-copied' : ''}`}
              onClick={() => void copyInviteLink()}
              aria-live="polite"
              data-testid="online-copy-invite-btn"
            >
              {copyState === 'copied' ? 'Link copied!' : 'Copy invite link'}
            </button>
          </div>
        </div>
        {copyState === 'fallback' && (
          <div className="online-invite-fallback" data-testid="online-invite-fallback">
            <label className="online-invite-fallback__label" htmlFor="online-invite-url">
              Couldn&apos;t copy automatically — copy this link:
            </label>
            <input
              id="online-invite-url"
              className="text-input online-invite-fallback__input"
              type="text"
              readOnly
              value={inviteUrl}
              onFocus={(event) => event.currentTarget.select()}
              data-testid="online-invite-fallback-input"
            />
          </div>
        )}
      </div>

      <section className="online-panel">
        <div className="section-head">
          <h2 className="section-title">Players</h2>
          <span className="section-hint" data-testid="online-lobby-count">
            {players.length} / {settings.playerCount} players
          </span>
        </div>
        <ul className="online-roster" data-testid="online-roster">
          {players.map((player, index) => {
            const isYou = player.id === you.playerId;
            return (
              <li
                key={player.id}
                className={`online-player ${isYou ? 'is-you' : ''}`}
                data-testid="online-player-row"
                data-player-id={player.id}
                data-connected={String(player.isConnected)}
              >
                <Avatar name={player.name} rosterIndex={index} size="sm" />
                <span className="online-player__name">{player.name}</span>
                {player.isHost && <span className="online-badge online-badge--host">HOST</span>}
                {isYou && <span className="online-badge">You</span>}
                <span
                  className={`online-player__conn ${player.isConnected ? 'is-on' : ''}`}
                  title={player.isConnected ? 'Connected' : 'Disconnected'}
                >
                  <span className="online-dot" aria-hidden="true" />
                  {player.isConnected ? 'On' : 'Off'}
                </span>
                {you.isHost && !player.isHost && !isYou && (
                  <button
                    type="button"
                    className="online-small-btn online-small-btn--danger online-kick-btn"
                    disabled={pending}
                    onClick={() => {
                      playTap();
                      void tapLight();
                      send('kick', { targetId: player.id });
                    }}
                    aria-label={`Kick ${player.name}`}
                    data-testid="online-kick-btn"
                    data-player-id={player.id}
                  >
                    Kick
                  </button>
                )}
              </li>
            );
          })}
        </ul>
      </section>

      {gamesPlayed > 0 && (
        <section className="online-panel online-scoreboard" data-testid="online-scoreboard">
          <div className="section-head">
            <h2 className="section-title">Scoreboard</h2>
            <span className="section-hint">Games played: {gamesPlayed}</span>
          </div>
          <ol className="online-scoreboard__list">
            {rankedPlayers.map((player) => {
              const score = player.score ?? 0;
              const rank = 1 + rankedPlayers.findIndex((candidate) => (candidate.score ?? 0) === score);
              const isLeader = topScore > 0 && score === topScore;
              const isYou = player.id === you.playerId;
              return (
                <li
                  key={player.id}
                  className={`online-scoreboard__row ${isLeader ? 'is-leader' : ''} ${isYou ? 'is-you' : ''}`}
                  data-player-id={player.id}
                >
                  <span className="online-scoreboard__rank" aria-label={`Rank ${rank}`}>
                    #{rank}
                  </span>
                  <Avatar name={player.name} rosterIndex={players.indexOf(player)} size="xs" />
                  <span className="online-scoreboard__name">
                    {player.name}
                    {isYou && <span className="online-badge">You</span>}
                  </span>
                  <span className="online-scoreboard__score">
                    {score} {score === 1 ? 'pt' : 'pts'}
                  </span>
                </li>
              );
            })}
          </ol>
        </section>
      )}

      {you.canEditSettings && (
        <form className="online-panel" onSubmit={saveSettings}>
          <div className="section-head">
            <h2 className="section-title">Room settings</h2>
            <span className="section-hint">Host only</span>
          </div>

          <div className="online-settings">
            <label className="online-setting" htmlFor="online-player-count">
              <span>Players</span>
              <input
                id="online-player-count"
                className="text-input"
                type="number"
                inputMode="numeric"
                min={3}
                max={12}
                value={playerCount}
                onChange={(event) => setPlayerCount(event.target.value)}
                data-testid="online-settings-player-count"
                disabled={pending}
              />
            </label>
            <label className="online-setting" htmlFor="online-undercover-count">
              <span>Undercover</span>
              <input
                id="online-undercover-count"
                className="text-input"
                type="number"
                inputMode="numeric"
                min={0}
                max={3}
                value={undercoverCount}
                onChange={(event) => setUndercoverCount(event.target.value)}
                data-testid="online-settings-undercover"
                disabled={pending}
              />
            </label>
            <label className="online-setting" htmlFor="online-mrwhite-count">
              <span>Mr. White</span>
              <input
                id="online-mrwhite-count"
                className="text-input"
                type="number"
                inputMode="numeric"
                min={0}
                max={2}
                value={mrWhiteCount}
                onChange={(event) => setMrWhiteCount(event.target.value)}
                data-testid="online-settings-mrwhite"
                disabled={pending}
              />
            </label>
          </div>

          <label className="online-setting" htmlFor="online-category">
            <span>Category</span>
            <select
              id="online-category"
              className="text-input online-select"
              value={category}
              onChange={(event) => setCategory(event.target.value)}
              data-testid="online-settings-category"
              disabled={pending || categories === null}
            >
              {options.map((option) => (
                <option key={option} value={option}>
                  {option}
                </option>
              ))}
            </select>
          </label>
          {categories === null && (
            <button
              type="button"
              className="online-small-btn"
              onClick={onRetryCategories}
              data-testid="online-retry-categories-btn"
            >
              Retry categories
            </button>
          )}

          <div className="online-hint-toggle">
            <div className="online-hint-toggle__info">
              <span className="online-hint-toggle__label" id="online-mrwhite-hints-label">
                Mr. White hints
              </span>
              <span className="online-hint-toggle__helper">
                Private tap-to-reveal category &amp; clue for Mr. White only
              </span>
            </div>
            <button
              type="button"
              role="switch"
              aria-checked={mrWhiteHints}
              aria-labelledby="online-mrwhite-hints-label"
              className={`toggle-pill ${mrWhiteHints ? 'is-on' : ''}`}
              disabled={pending}
              onClick={() => setMrWhiteHints((on) => !on)}
              data-testid="online-settings-mrwhite-hints"
            >
              <span className="toggle-pill__thumb" aria-hidden="true" />
              <span className="toggle-pill__label">{mrWhiteHints ? 'On' : 'Off'}</span>
            </button>
          </div>

          <GameButton
            variant="secondary"
            size="md"
            full
            type="submit"
            disabled={pending}
            data-testid="online-save-settings-btn"
          >
            Save settings
          </GameButton>
        </form>
      )}

      <div className="online-cta">
        {you.isHost ? (
          <>
            {!you.canStart && (
              <p className="form-notice form-notice--soft" role="status">
                Waiting for players: {players.length} / {settings.playerCount}
              </p>
            )}
            <GameButton
              variant="primary"
              size="lg"
              full
              disabled={!you.canStart || pending}
              onClick={() => send('start')}
              data-testid="online-start-btn"
            >
              {pending ? 'Starting…' : 'Start game'}
            </GameButton>
          </>
        ) : (
          <>
            {settings.mrWhiteHints && (
              <p className="online-note online-note--center" data-testid="online-hints-enabled-note">
                Mr. White hints are ON for this room (private to Mr. White).
              </p>
            )}
            <p className="online-hint online-hint--center">Waiting for the host to start…</p>
          </>
        )}
      </div>
    </div>
  );
}
