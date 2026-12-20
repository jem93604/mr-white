import { useState, type FormEvent } from 'react';
import { mascotCaught } from '../../assets';
import { GameButton } from '../../components/GameButton';
import { tapLight } from '../../haptics';
import { playerName } from '../../online/onlineLogic';
import { playTap } from '../../sound';
import type { OnlinePhaseProps } from './phaseProps';

export function OnlineMrWhiteGuess({ view, pending, send }: OnlinePhaseProps) {
  const { you, players } = view;
  const [guess, setGuess] = useState('');
  const guesserId = view.guess?.guesserId ?? view.elimination?.playerId ?? null;
  const guesser = guesserId ? players.find((player) => player.id === guesserId) : undefined;
  const guesserName = playerName(players, guesserId);

  const submit = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = guess.trim();
    if (!trimmed || pending) return;
    send('guess', { guess: trimmed });
  };

  return (
    <div className="online-phase online-guess" data-testid="online-mrwhite-guess">
      <div className="online-banner online-banner--white online-banner--with-mascot">
        <img
          className="mascot-mood mascot-mood--caught online-banner__mascot"
          src={mascotCaught}
          alt="Mr. White sweating nervously after being caught"
          draggable={false}
        />
        <span className="online-banner__title">Mr. White was voted out!</span>
      </div>
      <h1 className="online-title">One secret guess</h1>

      {you.canGuess ? (
        <form className="online-panel" onSubmit={submit}>
          <p className="online-hint">One private typed guess: what is the Civilians&rsquo; word? Others won&rsquo;t see what you type.</p>
          <input
            className="text-input"
            type="text"
            value={guess}
            onChange={(event) => setGuess(event.target.value)}
            maxLength={40}
            autoComplete="off"
            autoCapitalize="none"
            autoCorrect="off"
            spellCheck={false}
            enterKeyHint="send"
            placeholder="Type the word"
            aria-label="Secret guess for the Civilians' word"
            data-testid="online-guess-input"
            disabled={pending}
          />
          <GameButton
            variant="white"
            size="lg"
            full
            type="submit"
            disabled={!guess.trim() || pending}
            data-testid="online-guess-btn"
          >
            {pending ? 'Sending…' : 'Submit guess'}
          </GameButton>
        </form>
      ) : (
        <div className="online-guess-wait">
          <p className="online-note" role="status">
            Waiting for {guesserName} to enter a secret guess…
            {guesser && !guesser.isConnected ? ' (Currently offline)' : ''}
          </p>
          {you.isHost && guesserId && guesserId !== you.playerId && (
            <GameButton
              variant="secondary"
              size="md"
              full
              disabled={pending}
              onClick={() => {
                playTap();
                void tapLight();
                send('kick', { targetId: guesserId });
              }}
              data-testid="online-skip-guess-btn"
            >
              Remove {guesserName} &amp; skip guess
            </GameButton>
          )}
        </div>
      )}
    </div>
  );
}
