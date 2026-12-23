import { useEffect, useState } from 'react';
import { App as CapApp } from '@capacitor/app';
import { Avatar } from '../../components/Avatar';
import { cardBack, civilianShush, mascotShush, undercoverShush } from '../../assets';
import { GameButton } from '../../components/GameButton';
import { MrWhiteHint } from '../../components/MrWhiteHint';
import { RoleIcon } from '../../components/RoleIcon';
import { tapLight } from '../../haptics';
import { roleLabel } from '../../online/onlineLogic';
import { playTap } from '../../sound';
import type { OnlinePhaseProps } from './phaseProps';

export function OnlineDealing({ view, pending, send }: OnlinePhaseProps) {
  const { you, players } = view;
  const [revealed, setRevealed] = useState(false);
  const [hintRevealed, setHintRevealed] = useState(false);

  // A new deal always starts face down with any hint concealed.
  useEffect(() => {
    setRevealed(false);
    setHintRevealed(false);
  }, [view.phase, view.roundNumber]);

  // Hiding the card also re-conceals any revealed Mr. White hint.
  useEffect(() => {
    if (!revealed) setHintRevealed(false);
  }, [revealed]);

  // Hide the card when the app is backgrounded or the tab is hidden, the
  // same privacy rule the offline pass screen follows.
  useEffect(() => {
    const hide = () => setRevealed(false);
    const onVisibility = () => {
      if (document.hidden) hide();
    };
    document.addEventListener('visibilitychange', onVisibility);

    let disposed = false;
    const handles: Array<{ remove: () => void | Promise<void> }> = [];
    void (async () => {
      try {
        const handle = await CapApp.addListener('appStateChange', (state) => {
          if (!state.isActive) hide();
        });
        if (disposed) void handle.remove();
        else handles.push(handle);
      } catch {
        /* not available in this environment */
      }
    })();

    return () => {
      disposed = true;
      document.removeEventListener('visibilitychange', onVisibility);
      for (const handle of handles) void handle.remove();
    };
  }, []);

  const role = you.role;
  const seenCount = players.filter((player) => player.hasSeenCard).length;
  const canMarkSeen = Boolean(you.canMarkCardSeen && revealed && !pending);

  return (
    <div className="online-phase online-dealing" data-testid="online-dealing">
      <div>
        <h1 className="online-title">Your card</h1>
        <p className="online-hint">Keep it to yourself. Everyone reveals on their own phone.</p>
      </div>

      <div className="online-card-stage">
        <div
          className={`online-card ${revealed ? 'is-revealed' : ''}`}
          data-testid="online-card"
          data-role={role ?? ''}
          data-revealed={String(revealed)}
        >
          {revealed && role ? (
            <>
              <span className="card-kicker card-kicker--ink">Your secret word</span>
              <span className="online-card__role">
                <RoleIcon role={role} />
                {roleLabel(role)}
              </span>
              {role === 'mrwhite' ? (
                <>
                  <span className="shush-pill" aria-hidden="true">Shhh…</span>
                  <img
                    className="online-card__mascot mascot-mood mascot-mood--shush"
                    src={mascotShush}
                    alt=""
                    draggable={false}
                  />
                  <span className="online-card__word online-card__word--white" data-testid="online-card-word">
                    No word — you are Mr. White
                  </span>
                </>
              ) : role === 'undercover' ? (
                <>
                  <img
                    className="online-card__mascot mascot-mood mascot-mood--shush"
                    src={undercoverShush}
                    alt=""
                    draggable={false}
                  />
                  <span className="online-card__word" data-testid="online-card-word">
                    {you.word ?? '—'}
                  </span>
                </>
              ) : (
                <>
                  <img
                    className="online-card__mascot mascot-mood mascot-mood--shush"
                    src={civilianShush}
                    alt=""
                    draggable={false}
                  />
                  <span className="online-card__word" data-testid="online-card-word">
                    {you.word ?? '—'}
                  </span>
                </>
              )}
              {role !== 'mrwhite' && <span className="card-category">{view.settings.category}</span>}
            </>
          ) : (
            <button
              type="button"
              className="online-card__tap"
              data-testid="online-reveal-card-btn"
              onClick={() => setRevealed(true)}
              aria-label="Tap to reveal your card"
            >
              <img src={cardBack} alt="" draggable={false} />
              <span className="online-card__label">Tap to reveal your card</span>
            </button>
          )}
        </div>

        {revealed && role === 'mrwhite' && you.hint && (
          <MrWhiteHint
            hint={you.hint}
            category={you.hintCategory}
            revealed={hintRevealed}
            onToggle={() => setHintRevealed((open) => !open)}
            testIdPrefix="online-mrwhite-hint"
          />
        )}

        {revealed && (
          <GameButton
            variant="secondary"
            size="sm"
            onClick={() => setRevealed(false)}
            data-testid="online-hide-card-btn"
          >
            Hide card
          </GameButton>
        )}
      </div>

      <div className="online-progress" data-testid="online-seen-progress">
        {seenCount} of {players.length} players have seen their card
      </div>

      {you.isHost && (
        <section className="online-panel online-progress-panel">
          <div className="section-head">
            <h2 className="section-title">Players</h2>
            <span className="section-hint">Host controls</span>
          </div>
          <ul className="online-roster">
            {players.map((player, index) => {
              const isYou = player.id === you.playerId;
              return (
                <li
                  key={player.id}
                  className={`online-player ${isYou ? 'is-you' : ''}`}
                  data-player-id={player.id}
                  data-connected={String(player.isConnected)}
                >
                  <Avatar name={player.name} rosterIndex={index} size="xs" />
                  <span className="online-player__name">{player.name}</span>
                  <span className="online-player__status">
                    {player.hasSeenCard ? 'Seen' : 'Waiting'}
                  </span>
                  <span
                    className={`online-player__conn ${player.isConnected ? 'is-on' : ''}`}
                    title={player.isConnected ? 'Connected' : 'Disconnected'}
                  >
                    <span className="online-dot" aria-hidden="true" />
                    {player.isConnected ? 'On' : 'Off'}
                  </span>
                  {!player.isHost && !isYou && (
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
      )}

      <div className="online-cta">
        {you.hasSeenCard ? (
          <p className="online-hint online-hint--center">Card seen — waiting for others…</p>
        ) : (
          <>
            {!revealed && <p className="online-hint online-hint--center">Reveal your card first.</p>}
            <GameButton
              variant="primary"
              size="lg"
              full
              disabled={!canMarkSeen}
              onClick={() => send('card-seen')}
              data-testid="online-card-seen-btn"
            >
              {pending ? 'Saving…' : "I've seen my card"}
            </GameButton>
          </>
        )}
      </div>
    </div>
  );
}
