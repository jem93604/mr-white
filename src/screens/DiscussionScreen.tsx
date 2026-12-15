import { useState } from 'react';
import { Avatar } from '../components/Avatar';
import { GameButton } from '../components/GameButton';
import { burstStar } from '../assets';
import type { Player } from '../logic/types';

interface DiscussionScreenProps {
  starter: Player;
  starterIndex: number;
  onReveal: () => void;
  onBack: () => void;
}

export function DiscussionScreen({ starter, starterIndex, onReveal, onBack }: DiscussionScreenProps) {
  // First tap arms the button, second tap confirms. No browser confirm() dialogs.
  const [armed, setArmed] = useState(false);

  const handleReveal = () => {
    if (!armed) {
      setArmed(true);
      return;
    }
    onReveal();
  };

  return (
    <div className="screen discussion-screen">
      <header className="topbar">
        <button type="button" className="back-chip" onClick={onBack} aria-label="Back">
          <span aria-hidden="true">‹</span>
        </button>
        <div className="topbar__titles">
          <span className="kicker">Discussion time</span>
          <h1 className="topbar__title">Who is the impostor?</h1>
        </div>
      </header>

      <div className="discussion-hero">
        <img className="discussion-hero__star discussion-hero__star--left" src={burstStar} alt="" aria-hidden="true" />
        <img className="discussion-hero__star discussion-hero__star--right" src={burstStar} alt="" aria-hidden="true" />
        <p className="discussion-hero__lead">Everyone knows their role. Start talking!</p>
        <div className="starter-card">
          <Avatar name={starter.name} rosterIndex={starterIndex} size="xl" />
          <p className="starter-card__title">
            <span className="starter-card__name">{starter.name}</span> gives the first clue
          </p>
        </div>
      </div>

      <div className="rule-card">
        <span className="rule-card__tag">House rules</span>
        <ul className="rule-list">
          <li>One clue each, going around the circle.</li>
          <li>Never say your word out loud.</li>
          <li>Sniff out the fake — then vote!</li>
        </ul>
      </div>

      <div className="discussion-cta">
        {armed && (
          <p className="form-notice form-notice--soft" role="status">
            Tap again to show every card and end the round.
          </p>
        )}
        <GameButton variant={armed ? 'coral' : 'primary'} size="lg" full onClick={handleReveal}>
          {armed ? 'Tap again to confirm' : 'Reveal roles'}
        </GameButton>
      </div>
    </div>
  );
}
