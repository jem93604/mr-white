import { useEffect, useState } from 'react';
import { App as CapApp } from '@capacitor/app';
import { cardBack } from '../../assets';
import { GameButton } from '../../components/GameButton';
import { RoleIcon } from '../../components/RoleIcon';
import { roleLabel } from '../../online/onlineLogic';
import type { OnlinePhaseProps } from './phaseProps';

export function OnlineDealing({ view, pending, send }: OnlinePhaseProps) {
  const { you, players } = view;
  const [revealed, setRevealed] = useState(false);

  // A new deal always starts face down.
  useEffect(() => {
    setRevealed(false);
  }, [view.phase, view.roundNumber]);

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
                <span className="online-card__word online-card__word--white" data-testid="online-card-word">
                  No word — you are Mr. White
                </span>
              ) : (
                <span className="online-card__word" data-testid="online-card-word">
                  {you.word ?? '—'}
                </span>
              )}
              <span className="card-category">{view.settings.category}</span>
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
