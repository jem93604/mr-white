import type { CSSProperties } from 'react';
import { Avatar } from '../components/Avatar';
import { Confetti } from '../components/Confetti';
import { GameButton, type ButtonVariant } from '../components/GameButton';
import { RoleIcon } from '../components/RoleIcon';
import type { Deal } from '../logic/deal';
import { playerName } from '../logic/players';
import { awardSummary, OUTCOMES, pointsForRole, ROLE_LABELS, SCORING } from '../logic/scoring';
import type { Outcome, Player } from '../logic/types';

interface ResultScreenProps {
  deal: Deal;
  roster: Player[];
  /** Selected (or saved) outcome, or null while the group hasn't decided. */
  outcome: Outcome | null;
  /** Bumped on every selection so the confetti replays. */
  outcomeNonce: number;
  saved: boolean;
  saveFailed: boolean;
  onChooseOutcome: (outcome: Outcome) => void;
  onClearOutcome: () => void;
  onConfirm: () => void;
  onDiscard: () => void;
  onPlayAgain: () => void;
  onBackToLobby: () => void;
  onBack: () => void;
}

const OUTCOME_VARIANT: Record<Outcome, ButtonVariant> = {
  civilians: 'mint',
  undercover: 'coral',
  mrwhite: 'white',
};

const WIN_BANNER: Record<Outcome, string> = {
  civilians: 'Civilians win!',
  undercover: 'Undercover win!',
  mrwhite: 'Mr. White wins!',
};

export function ResultScreen({
  deal,
  roster,
  outcome,
  outcomeNonce,
  saved,
  saveFailed,
  onChooseOutcome,
  onClearOutcome,
  onConfirm,
  onDiscard,
  onPlayAgain,
  onBackToLobby,
  onBack,
}: ResultScreenProps) {
  const cards = deal.playerIds.map((playerId, index) => {
    const role = deal.roles.find((r) => r.playerId === playerId)?.role ?? 'civilian';
    const rosterIdx = Math.max(0, roster.findIndex((p) => p.id === playerId));
    const name = playerName(roster, playerId);
    const points = outcome ? pointsForRole(role, outcome) : null;
    return { playerId, role, rosterIdx, name, points, index };
  });

  const summary = outcome
    ? awardSummary(
        cards.map((c) => ({ playerId: c.playerId, role: c.role, points: c.points ?? 0 })),
        outcome,
      )
    : null;

  return (
    <div className="screen result-screen">
      <header className="topbar">
        <button type="button" className="back-chip" onClick={onBack} aria-label="Back">
          <span aria-hidden="true">‹</span>
        </button>
        <div className="topbar__titles">
          <span className="kicker">Cards up</span>
          <h1 className="topbar__title">The roles are out!</h1>
        </div>
      </header>

      <div className="word-pair">
        <div className="word-tile word-tile--civ">
          <span className="word-tile__label">Civilians&rsquo; word</span>
          <span className="word-tile__word">{deal.civilianWord}</span>
        </div>
        <div className="word-tile word-tile--uc">
          <span className="word-tile__label">Undercover&rsquo;s word</span>
          <span className="word-tile__word">{deal.undercoverWord}</span>
        </div>
      </div>

      <ul className="role-grid" aria-label="Player roles">
        {cards.map((card) => {
          const isWinner = card.points !== null && card.points > 0;
          const isLoser = card.points !== null && card.points === 0;
          return (
            <li
              key={card.playerId}
              className={`role-card role-card--${card.role} ${isWinner ? 'is-winner' : ''} ${isLoser ? 'is-loser' : ''}`}
              style={{ '--i': card.index } as CSSProperties}
            >
              <Avatar name={card.name} rosterIndex={card.rosterIdx} size="xs" />
              <span className="role-card__name">{card.name}</span>
              {card.points !== null && (
                <span className={`role-card__points ${isWinner ? 'is-win' : ''}`}>{isWinner ? `+${card.points}` : '0'}</span>
              )}
              <span className="role-card__role">
                <RoleIcon role={card.role} />
                {ROLE_LABELS[card.role]}
              </span>
            </li>
          );
        })}
      </ul>

      {saved && outcome && summary ? (
        <section className="saved-panel" aria-live="polite">
          <span className="saved-panel__burst" aria-hidden="true">
            Round saved!
          </span>
          <p className="saved-panel__summary">
            {WIN_BANNER[outcome]} {summary.winners} {summary.winners === 1 ? 'player' : 'players'} scored{' '}
            {summary.total} {summary.total === 1 ? 'point' : 'points'}.
          </p>
          {saveFailed && (
            <p className="form-notice" role="status">
              This device would not save the round. It is only kept for this session.
            </p>
          )}
          <GameButton variant="primary" size="lg" full onClick={onPlayAgain}>
            Play again
          </GameButton>
          <GameButton variant="secondary" size="md" full onClick={onBackToLobby}>
            Back to lobby
          </GameButton>
        </section>
      ) : (
        <section className="outcome-section" aria-label="Record the outcome">
          {outcome && summary ? (
            <>
              <div className={`winner-banner winner-banner--${outcome}`} role="status">
                <span className="winner-banner__title">{WIN_BANNER[outcome]}</span>
                <span className="winner-banner__sub">
                  {summary.winners} {summary.winners === 1 ? 'player' : 'players'} × {summary.pointsEach} pts ={' '}
                  <strong>{summary.total} pts</strong>
                </span>
              </div>
              <GameButton variant="primary" size="lg" full onClick={onConfirm}>
                Save round
              </GameButton>
              <div className="outcome-secondary">
                <GameButton variant="secondary" size="md" full onClick={onClearOutcome}>
                  Change winner
                </GameButton>
              </div>
            </>
          ) : (
            <>
              <h2 className="outcome-title">Who won?</h2>
              <p className="outcome-sub">Pick a side, check the points, then save.</p>
              <div className="outcome-buttons">
                {OUTCOMES.map((o) => (
                  <GameButton
                    key={o}
                    variant={OUTCOME_VARIANT[o]}
                    size="lg"
                    full
                    className="outcome-btn"
                    onClick={() => onChooseOutcome(o)}
                  >
                    <span className="outcome-btn__label">{SCORING[o].label}</span>
                    <span className="outcome-btn__pts">+{SCORING[o].points} pts each</span>
                  </GameButton>
                ))}
              </div>
            </>
          )}
          <GameButton variant="ghost" size="sm" full onClick={onDiscard}>
            Discard round
          </GameButton>
        </section>
      )}

      {outcome && !saved && <Confetti key={`${outcome}-${outcomeNonce}`} seed={outcomeNonce * 13 + outcome.length} />}
    </div>
  );
}
