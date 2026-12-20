import type { CSSProperties } from 'react';
import { civilianWin, mascotWin, undercoverWin } from '../assets';
import { Avatar } from '../components/Avatar';
import { Confetti } from '../components/Confetti';
import { GameButton } from '../components/GameButton';
import { RoleIcon } from '../components/RoleIcon';
import type { Deal } from '../logic/deal';
import { playerName } from '../logic/players';
import { awardSummary, ROLE_LABELS } from '../logic/scoring';
import type { Player } from '../logic/types';
import { winEntries, type WinState, type WinReason } from '../logic/voting';

interface ResultScreenProps {
  deal: Deal;
  roster: Player[];
  win: WinState;
  saved: boolean;
  saveFailed: boolean;
  onConfirm: () => void;
  onDiscard: () => void;
  onPlayAgain: () => void;
  onBackToLobby: () => void;
  onBack: () => void;
}

const WIN_BANNER: Record<WinState['outcome'], string> = {
  civilians: 'Civilians win!',
  undercover: 'Undercover win!',
  mrwhite: 'Mr. White wins!',
};

const WIN_REASON: Record<WinReason, string> = {
  'specials-eliminated': 'Every impostor was voted out.',
  parity: 'The impostors reached parity with the Civilians.',
  'mrwhite-guess': 'Mr. White guessed the Civilians’ word.',
};

export function ResultScreen({
  deal,
  roster,
  win,
  saved,
  saveFailed,
  onConfirm,
  onDiscard,
  onPlayAgain,
  onBackToLobby,
  onBack,
}: ResultScreenProps) {
  const entries = winEntries(deal, win);
  const summary = awardSummary(entries, win.outcome);

  const cards = entries.map((entry, index) => {
    const rosterIdx = Math.max(0, roster.findIndex((p) => p.id === entry.playerId));
    return {
      playerId: entry.playerId,
      role: entry.role,
      rosterIdx,
      name: playerName(roster, entry.playerId),
      points: entry.points,
      index,
    };
  });

  const scoringLine =
    summary.pointsEach > 0
      ? `${summary.winners} ${summary.winners === 1 ? 'player' : 'players'} × ${summary.pointsEach} pts = ${summary.total} pts`
      : `${summary.winners} ${summary.winners === 1 ? 'player' : 'players'} scored ${summary.total} pts`;

  const mrWhiteWon = win.outcome === 'mrwhite';
  const undercoverWon = win.outcome === 'undercover';
  const resultMascot = mrWhiteWon ? mascotWin : undercoverWon ? undercoverWin : civilianWin;
  const resultMascotAlt = mrWhiteWon
    ? 'Mr. White gloating arrogantly with a crown'
    : undercoverWon
      ? 'Undercover spy tipping their hat after winning'
      : 'Civilian cheering happily with a magnifying glass after winning';
  const resultMoodClass = 'mascot-mood--win';

  return (
    <div className="screen result-screen">
      <header className="topbar">
        <button type="button" className="back-chip" onClick={onBack} aria-label="Back">
          <span aria-hidden="true">‹</span>
        </button>
        <div className="topbar__titles">
          <span className="kicker">Case closed</span>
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
          const isWinner = card.points > 0;
          return (
            <li
              key={card.playerId}
              className={`role-card role-card--${card.role} ${isWinner ? 'is-winner' : ''} ${!isWinner ? 'is-loser' : ''}`}
              style={{ '--i': card.index } as CSSProperties}
            >
              <Avatar name={card.name} rosterIndex={card.rosterIdx} size="xs" />
              <span className="role-card__name">{card.name}</span>
              <span className={`role-card__points ${isWinner ? 'is-win' : ''}`}>{isWinner ? `+${card.points}` : '0'}</span>
              <span className="role-card__role">
                <RoleIcon role={card.role} />
                {ROLE_LABELS[card.role]}
              </span>
            </li>
          );
        })}
      </ul>

      {saved ? (
        <section className="saved-panel" aria-live="polite">
          <div className="saved-panel__head">
            <img
              className={`mascot-mood ${resultMoodClass} saved-panel__mascot`}
              src={resultMascot}
              alt={resultMascotAlt}
              draggable={false}
            />
            <span className="saved-panel__burst" aria-hidden="true">
              Round saved!
            </span>
          </div>
          <p className="saved-panel__summary">
            {WIN_BANNER[win.outcome]} {scoringLine}. {WIN_REASON[win.reason]}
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
          <div className={`winner-banner winner-banner--${win.outcome} winner-banner--with-mascot`} role="status">
            <img
              className={`mascot-mood ${resultMoodClass} winner-banner__mascot`}
              src={resultMascot}
              alt={resultMascotAlt}
              draggable={false}
            />
            <div className="winner-banner__copy">
              <span className="winner-banner__title">{WIN_BANNER[win.outcome]}</span>
              <span className="winner-banner__sub">
                {scoringLine} · {WIN_REASON[win.reason]}
              </span>
            </div>
          </div>
          <GameButton variant="primary" size="lg" full onClick={onConfirm}>
            Save round
          </GameButton>
          <GameButton variant="ghost" size="sm" full onClick={onDiscard}>
            Discard round
          </GameButton>
        </section>
      )}

      {!saved && <Confetti key={`${win.outcome}-${win.reason}`} seed={summary.total + win.outcome.length} />}
    </div>
  );
}
