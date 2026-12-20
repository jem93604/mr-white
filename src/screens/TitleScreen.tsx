import { logo, mascot } from '../assets';
import { GameButton } from '../components/GameButton';

interface TitleScreenProps {
  onPlay: () => void;
  onOnline: () => void;
  onScores: () => void;
  onHistory: () => void;
  onAdmin?: () => void;
  hasOnlineSession?: boolean;
  bannerText?: string;
  bannerEmoji?: string;
}

export function TitleScreen({
  onPlay,
  onOnline,
  onScores,
  onHistory,
  onAdmin,
  hasOnlineSession = false,
  bannerText,
  bannerEmoji,
}: TitleScreenProps) {
  return (
    <div className="screen title-screen">
      {onAdmin && (
        <button
          type="button"
          className="title-screen__admin-btn"
          onClick={onAdmin}
          aria-label="Open admin backoffice"
          data-testid="title-admin-btn"
        >
          Backoffice
        </button>
      )}
      <header className="title-screen__hero">
        {bannerText && (
          <div className="title-screen__festival-banner" role="status">
            {bannerEmoji && <span aria-hidden="true">{bannerEmoji}</span>}
            <span>{bannerText}</span>
          </div>
        )}
        <img className="title-screen__logo" src={logo} alt="Mr. White" draggable={false} />
        <p className="title-screen__tagline">Who is the impostor?</p>
      </header>

      <div className="title-screen__mascot-wrap" aria-hidden="true">
        <span className="title-screen__badge title-screen__badge--mint" />
        <span className="title-screen__badge title-screen__badge--coral" />
        <img className="title-screen__mascot" src={mascot} alt="" draggable={false} />
      </div>

      <div className="title-screen__actions">
        <GameButton variant="primary" size="lg" full onClick={onPlay} className="btn--play">
          Play
        </GameButton>
        <GameButton
          variant="secondary"
          size="lg"
          full
          onClick={onOnline}
          data-testid="title-online-btn"
        >
          {hasOnlineSession ? 'Resume online' : 'Play online'}
        </GameButton>
        <div className="title-screen__minor">
          <GameButton variant="secondary" size="md" full onClick={onScores}>
            Scores
          </GameButton>
          <GameButton variant="secondary" size="md" full onClick={onHistory}>
            History
          </GameButton>
        </div>
        <p className="title-screen__footnote">3–12 spies · one phone · zero clues wasted</p>
      </div>
    </div>
  );
}
