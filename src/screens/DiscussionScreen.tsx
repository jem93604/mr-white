import { Avatar } from '../components/Avatar';
import { GameButton } from '../components/GameButton';
import { burstStar } from '../assets';
import type { Player } from '../logic/types';

interface DiscussionScreenProps {
  /** 1-based discussion round. */
  roundNumber: number;
  /** Players still in the game. */
  remaining: number;
  starter: Player;
  starterIndex: number;
  onStartVoting: () => void;
  onBack: () => void;
}

export function DiscussionScreen({
  roundNumber,
  remaining,
  starter,
  starterIndex,
  onStartVoting,
  onBack,
}: DiscussionScreenProps) {
  return (
    <div className="screen discussion-screen">
      <header className="topbar">
        <button type="button" className="back-chip" onClick={onBack} aria-label="Back">
          <span aria-hidden="true">‹</span>
        </button>
        <div className="topbar__titles">
          <span className="kicker">Discussion · Round {roundNumber}</span>
          <h1 className="topbar__title">Who is the impostor?</h1>
        </div>
      </header>

      <div className="discussion-hero">
        <img className="discussion-hero__star discussion-hero__star--left" src={burstStar} alt="" aria-hidden="true" />
        <img className="discussion-hero__star discussion-hero__star--right" src={burstStar} alt="" aria-hidden="true" />
        <p className="discussion-hero__lead">
          {remaining} {remaining === 1 ? 'player' : 'players'} left. Give your clues — don&rsquo;t say your word.
        </p>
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
          <li>Sniff out the fake — then vote someone out.</li>
        </ul>
      </div>

      <div className="discussion-cta">
        <GameButton variant="primary" size="lg" full onClick={onStartVoting}>
          Start voting
        </GameButton>
      </div>
    </div>
  );
}
