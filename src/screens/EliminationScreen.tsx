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
  onContinue: () => void;
  onGuessCorrect: () => void;
  onGuessWrong: () => void;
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
  onContinue,
  onGuessCorrect,
  onGuessWrong,
  onBack,
}: EliminationScreenProps) {
  const isMrWhite = role === 'mrwhite';

  return (
    <div className="screen elimination-screen">
      <header className="topbar">
        <button type="button" className="back-chip" onClick={onBack} aria-label="Back to the vote">
          <span aria-hidden="true">‹</span>
        </button>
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
          <>
            <div className="guess-panel guess-panel--with-mascot">
              <img
                className="mascot-mood mascot-mood--caught guess-panel__mascot"
                src={mascotCaught}
                alt="Mr. White sweating nervously after being caught"
                draggable={false}
              />
              <div className="guess-panel__copy">
                <span className="rule-card__tag">One last guess</span>
                <p className="guess-panel__title">Mr. White says the Civilians&rsquo; word out loud.</p>
                <p className="guess-panel__body">Did they get it right?</p>
              </div>
            </div>
            <GameButton variant="white" size="lg" full onClick={onGuessCorrect}>
              Correct guess — Mr. White wins
            </GameButton>
            <GameButton variant="secondary" size="lg" full onClick={onGuessWrong}>
              Wrong guess — keep playing
            </GameButton>
          </>
        ) : (
          <GameButton variant="primary" size="lg" full onClick={onContinue}>
            Continue
          </GameButton>
        )}
      </div>
    </div>
  );
}
