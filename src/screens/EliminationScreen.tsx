import { useState, type FormEvent } from 'react';
import { civilianCaught, mascotCaught, undercoverCaught } from '../assets';
import { Avatar } from '../components/Avatar';
import { GameButton } from '../components/GameButton';
import { RoleIcon } from '../components/RoleIcon';
import { ROLE_LABELS } from '../logic/scoring';
import type { Player, Role } from '../logic/types';

interface EliminationScreenProps {
  player: Player;
  rosterIndex: number;
  role: Role;
  /** Players still in the game after this elimination. */
  remaining: number;
  /** True after Mr. White submitted an incorrect secret guess for this reveal. */
  guessMissed: boolean;
  onContinue: () => void;
  /** Checks Mr. White's secret guess; returns true if correct. */
  onSubmitGuess: (guess: string) => boolean;
  onBack: () => void;
}

const ROLE_LINE: Record<Role, string> = {
  civilian: 'They were on the Civilians’ side.',
  undercover: 'They were Undercover — a similar word, a different team.',
  mrwhite: 'They had no word at all.',
};

export function EliminationScreen({
  player,
  rosterIndex,
  role,
  remaining,
  guessMissed,
  onContinue,
  onSubmitGuess,
  onBack,
}: EliminationScreenProps) {
  const isMrWhite = role === 'mrwhite';
  const [typingGuess, setTypingGuess] = useState(false);
  const [guess, setGuess] = useState('');

  const submitGuess = (event: FormEvent) => {
    event.preventDefault();
    const trimmed = guess.trim();
    if (!trimmed) return;
    setGuess('');
    setTypingGuess(false);
    onSubmitGuess(trimmed);
  };

  return (
    <div className="screen elimination-screen">
      <header className="topbar">
        {!guessMissed && (
          <button type="button" className="back-chip" onClick={onBack} aria-label="Back to the vote">
            <span aria-hidden="true">‹</span>
          </button>
        )}
        <div className="topbar__titles">
          <span className="kicker">Vote result</span>
          <h1 className="topbar__title">Card revealed</h1>
        </div>
      </header>

      <div className={`elim-card elim-card--${role}`}>
        {role === 'undercover' ? (
          <img
            className="mascot-mood mascot-mood--caught elim-card__mascot"
            src={undercoverCaught}
            alt="Undercover spy looking shocked after being caught"
            draggable={false}
          />
        ) : role === 'civilian' ? (
          <img
            className="mascot-mood mascot-mood--caught elim-card__mascot"
            src={civilianCaught}
            alt="Innocent civilian looking shocked after being voted out"
            draggable={false}
          />
        ) : null}
        <Avatar name={player.name} rosterIndex={rosterIndex} size="xl" />
        <span className="elim-card__name">{player.name}</span>
        <span className="elim-card__role">
          <RoleIcon role={role} />
          {ROLE_LABELS[role]}
        </span>
        <span className="elim-card__line">{ROLE_LINE[role]}</span>
      </div>

      <p className="elim-remaining">
        {remaining} {remaining === 1 ? 'player' : 'players'} still in the game
      </p>

      <div className="elim-actions">
        {isMrWhite ? (
          guessMissed ? (
            <>
              <div className="guess-panel guess-panel--with-mascot">
                <img
                  className="mascot-mood mascot-mood--caught guess-panel__mascot"
                  src={mascotCaught}
                  alt="Mr. White sweating nervously after guessing wrong"
                  draggable={false}
                />
                <div className="guess-panel__copy">
                  <span className="rule-card__tag">Not quite</span>
                  <p className="guess-panel__title">Wrong guess</p>
                  <p className="guess-panel__body">The guess was kept secret. Pass the phone back.</p>
                </div>
              </div>
              <GameButton variant="primary" size="lg" full onClick={onContinue}>
                Continue
              </GameButton>
            </>
          ) : typingGuess ? (
            <form className="guess-panel guess-form" onSubmit={submitGuess}>
              <span className="rule-card__tag">Secret guess</span>
              <p className="guess-panel__title">What&rsquo;s the Civilians&rsquo; word?</p>
              <p className="guess-panel__body">Keep the screen hidden. Others won&rsquo;t see what you type.</p>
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
                autoFocus
                placeholder="Type your guess"
                aria-label="Secret guess for the Civilians' word"
              />
              <GameButton variant="white" size="lg" full type="submit" disabled={!guess.trim()}>
                Submit guess
              </GameButton>
            </form>
          ) : (
            <>
              <div className="guess-panel guess-panel--with-mascot">
                <img
                  className="mascot-mood mascot-mood--caught guess-panel__mascot"
                  src={mascotCaught}
                  alt="Mr. White sweating nervously after being caught"
                  draggable={false}
                />
                <div className="guess-panel__copy">
                  <span className="rule-card__tag">Secret guess</span>
                  <p className="guess-panel__title">Pass the phone to {player.name}</p>
                  <p className="guess-panel__body">They get one private typed guess at the Civilians&rsquo; word.</p>
                </div>
              </div>
              <GameButton variant="white" size="lg" full onClick={() => setTypingGuess(true)}>
                Enter secret guess
              </GameButton>
            </>
          )
        ) : (
          <GameButton variant="primary" size="lg" full onClick={onContinue}>
            Continue
          </GameButton>
        )}
      </div>
    </div>
  );
}
