import { useEffect, useRef, useState } from 'react';
import { burstStar, cardBack, mascotShush } from '../assets';
import { Avatar } from '../components/Avatar';
import { GameButton } from '../components/GameButton';
import { MrWhiteHint } from '../components/MrWhiteHint';
import { flipImpact } from '../haptics';
import type { Player, Role } from '../logic/types';

interface PassScreenProps {
  player: Player;
  rosterIndex: number;
  /** 1-based position in the passing order. */
  step: number;
  total: number;
  role: Role;
  /** The player's word, or null for Mr. White. Only rendered after the flip. */
  word: string | null;
  category: string;
  /** Optional vague clue passed exclusively to Mr. White when hints are enabled. */
  hint?: string | null;
  revealed: boolean;
  onReveal: () => void;
  onNext: () => void;
  onBack: () => void;
}

export function PassScreen({
  player,
  rosterIndex,
  step,
  total,
  role,
  word,
  category,
  hint = null,
  revealed,
  onReveal,
  onNext,
  onBack,
}: PassScreenProps) {
  const [hiding, setHiding] = useState(false);
  const [hintRevealed, setHintRevealed] = useState(false);
  const timer = useRef<number | undefined>(undefined);

  useEffect(() => () => window.clearTimeout(timer.current), []);

  // If the parent hides the card (back button, app backgrounded), stop any
  // in-progress "hide and pass" and re-conceal any Mr. White hint.
  useEffect(() => {
    if (!revealed) {
      setHiding(false);
      setHintRevealed(false);
    }
  }, [revealed]);

  const flip = () => {
    if (revealed || hiding) return;
    void flipImpact();
    onReveal();
  };

  const hideAndPass = () => {
    if (hiding) return;
    setHintRevealed(false);
    setHiding(true);
    // Wait for the flip-back (CSS ~380ms; instant when reduced motion is on).
    timer.current = window.setTimeout(() => onNext(), 430);
  };

  const isMrWhite = role === 'mrwhite';
  const isLongWord = !isMrWhite && (word ?? '').length > 10;

  return (
    <div className="screen pass-screen">
      <header className="topbar">
        <button type="button" className="back-chip" onClick={onBack} aria-label="Back">
          <span aria-hidden="true">‹</span>
        </button>
        <div className="topbar__titles">
          <span className="kicker">Top secret</span>
          <h1 className="topbar__title">
            Player {step} of {total}
          </h1>
        </div>
      </header>

      <ol className="pass-dots" aria-hidden="true">
        {Array.from({ length: total }, (_, i) => (
          <li
            key={i}
            className={`pass-dots__dot ${i + 1 < step ? 'is-done' : ''} ${i + 1 === step ? 'is-current' : ''}`}
          />
        ))}
      </ol>

      <div className="pass-who">
        <Avatar name={player.name} rosterIndex={rosterIndex} size="lg" />
        <h2 className="pass-who__title">
          Pass the phone to <span className="pass-who__name">{player.name}</span>
        </h2>
      </div>

      <div className="pass-card-stage">
        <button
          type="button"
          className={`flip-card ${revealed ? 'is-revealed' : ''} ${hiding ? 'is-hiding' : ''}`}
          onClick={flip}
          aria-label={revealed ? 'Your card is showing. Use the button below to hide it.' : 'Tap the card to see your word'}
          tabIndex={revealed ? -1 : 0}
        >
          <span className="flip-card__inner">
            <span className="flip-card__face flip-card__back">
              <img src={cardBack} alt="" draggable={false} />
              <span className="flip-card__back-label">Tap to reveal</span>
            </span>
            {revealed && (
              <span className={`flip-card__face flip-card__front ${isMrWhite ? 'flip-card__front--white' : ''}`}>
                {isMrWhite ? (
                  <>
                    <span className="shush-pill" aria-hidden="true">Shhh…</span>
                    <img className="flip-card__mascot mascot-mood mascot-mood--shush" src={mascotShush} alt="" draggable={false} />
                    <span className="card-kicker card-kicker--ink">No word for you</span>
                    <span className="card-mrwhite">You are Mr. White.</span>
                    <span className="card-mrwhite-sub">You have no word.</span>
                  </>
                ) : (
                  <>
                    <span className="card-kicker card-kicker--ink">Your secret word</span>
                    <span className="card-category">{category}</span>
                    <span className={`card-word ${isLongWord ? 'card-word--long' : ''}`}>{word}</span>
                    <span className="card-stars" aria-hidden="true">
                      <img src={burstStar} alt="" draggable={false} />
                      <img src={burstStar} alt="" draggable={false} />
                      <img src={burstStar} alt="" draggable={false} />
                    </span>
                  </>
                )}
              </span>
            )}
          </span>
        </button>
      </div>

      <div className="pass-actions">
        {revealed ? (
          <>
            {isMrWhite && hint && !hiding && (
              <MrWhiteHint
                hint={hint}
                category={category}
                revealed={hintRevealed}
                onToggle={() => setHintRevealed((open) => !open)}
                testIdPrefix="pass-mrwhite-hint"
              />
            )}
            <p className="pass-hint">Keep a straight face. Hide it before you pass.</p>
            <GameButton variant="primary" size="lg" full inactive={hiding} onClick={hideAndPass} className="btn--pass">
              Hide and pass on
            </GameButton>
          </>
        ) : (
          <p className="pass-hint pass-hint--tap">Tap the card to see your word</p>
        )}
      </div>
    </div>
  );
}
