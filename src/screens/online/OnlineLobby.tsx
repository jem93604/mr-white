import { useEffect, useRef, useState, type FormEvent } from 'react';
import { Avatar } from '../../components/Avatar';
import { GameButton } from '../../components/GameButton';
import type { OnlineCategories } from '../../online/onlineTypes';
import type { OnlinePhaseProps } from './phaseProps';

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
  const lastSettingsRef = useRef(settings);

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
      },
    });
  };

  return (
    <div className="online-phase online-lobby" data-testid="online-lobby">
      <div>
        <h1 className="online-title">Lobby</h1>
        <p className="online-hint">
          Share this code: <strong className="online-hint__code">{view.roomCode}</strong>
        </p>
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
              </li>
            );
          })}
        </ul>
      </section>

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
          <p className="online-hint online-hint--center">Waiting for the host to start…</p>
        )}
      </div>
    </div>
  );
}
