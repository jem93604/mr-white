import { useMemo, useState } from 'react';
import { mascot } from '../assets';
import { Avatar } from '../components/Avatar';
import { GameButton } from '../components/GameButton';
import { RoleIcon } from '../components/RoleIcon';
import { formatRoundDate } from '../logic/format';
import { roundsNewestFirst } from '../logic/leaderboard';
import { playerName } from '../logic/players';
import { awardSummary, ROLE_LABELS, SCORING } from '../logic/scoring';
import type { Player, Round } from '../logic/types';

interface HistoryScreenProps {
  rounds: Round[];
  roster: Player[];
  /** Deletes the most recent round (the caller verifies it is the latest). */
  onDeleteLatest: (roundId: string) => Promise<void> | void;
  onBack: () => void;
}

export function HistoryScreen({ rounds, roster, onDeleteLatest, onBack }: HistoryScreenProps) {
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  const sorted = useMemo(() => roundsNewestFirst(rounds), [rounds]);
  const latestId = sorted[0]?.id ?? null;

  const toggle = (roundId: string) => {
    setExpandedId((current) => (current === roundId ? null : roundId));
    setConfirmId(null);
  };

  const handleDelete = async (roundId: string) => {
    if (busy) return;
    setBusy(true);
    try {
      await onDeleteLatest(roundId);
    } finally {
      setBusy(false);
      setConfirmId(null);
      setExpandedId(null);
    }
  };

  return (
    <div className="screen history-screen">
      <header className="topbar">
        <button type="button" className="back-chip" onClick={onBack} aria-label="Back to title">
          <span aria-hidden="true">‹</span>
        </button>
        <div className="topbar__titles">
          <span className="kicker">Case files</span>
          <h1 className="topbar__title">Round history</h1>
        </div>
      </header>

      {sorted.length === 0 ? (
        <section className="empty-panel" aria-label="No rounds yet">
          <img className="empty-panel__mascot" src={mascot} alt="Mr. White holding a question mark" />
          <div className="empty-panel__text">
            <h2 className="empty-panel__title">No rounds yet!</h2>
            <p className="empty-panel__body">Play a round and pick a winner. Every case lands here with words, roles and points.</p>
          </div>
        </section>
      ) : (
        <>
          <p className="history-note">Tap a card for the full breakdown. Only the latest round can be deleted.</p>
          <ol className="history-list">
            {sorted.map((round) => {
              const expanded = expandedId === round.id;
              const isLatest = round.id === latestId;
              const summary = awardSummary(round.entries, round.outcome);
              const scoring = SCORING[round.outcome];
              return (
                <li key={round.id} className={`history-card ${expanded ? 'is-open' : ''}`}>
                  <button
                    type="button"
                    className="history-card__main"
                    onClick={() => toggle(round.id)}
                    aria-expanded={expanded}
                  >
                    <span className="history-card__top">
                      <span className="history-card__date">{formatRoundDate(round.timestamp)}</span>
                      <span className={`badge badge--${round.outcome}`}>{scoring.label}</span>
                    </span>
                    <span className="history-card__words">
                      <span className="pair-word pair-word--civ">{round.civilianWord}</span>
                      <span className="pair-vs">vs</span>
                      <span className="pair-word pair-word--uc">{round.undercoverWord}</span>
                    </span>
                    <span className="history-card__summary">
                      <span>
                        {summary.total} pts to {summary.winners} {summary.winners === 1 ? 'player' : 'players'}
                      </span>
                      <span className="history-card__toggle">
                        {expanded ? 'Hide' : 'Details'} <span aria-hidden="true">{expanded ? '▴' : '▾'}</span>
                      </span>
                    </span>
                  </button>

                  {expanded && (
                    <div className="history-card__details">
                      <ul className="history-entries">
                        {round.entries.map((entry) => {
                          const idx = roster.findIndex((p) => p.id === entry.playerId);
                          const name = playerName(roster, entry.playerId);
                          return (
                            <li key={entry.playerId} className="history-entry">
                              <Avatar name={name} rosterIndex={Math.max(0, idx)} size="xs" />
                              <span className="history-entry__name">{name}</span>
                              <span className={`history-entry__role history-entry__role--${entry.role}`}>
                                <RoleIcon role={entry.role} />
                                {ROLE_LABELS[entry.role]}
                              </span>
                              <span className={`history-entry__points ${entry.points > 0 ? 'is-win' : ''}`}>
                                {entry.points > 0 ? `+${entry.points}` : '0'}
                              </span>
                            </li>
                          );
                        })}
                      </ul>

                      {isLatest &&
                        (confirmId === round.id ? (
                          <div className="danger-panel danger-panel--inline" role="alertdialog" aria-label="Confirm delete round">
                            <p className="danger-panel__title">Delete the latest round?</p>
                            <p className="danger-panel__text">Scores are recalculated for everyone. This can&rsquo;t be undone.</p>
                            <div className="danger-panel__actions">
                              <GameButton variant="secondary" size="md" full onClick={() => setConfirmId(null)}>
                                Cancel
                              </GameButton>
                              <GameButton variant="coral" size="md" full inactive={busy} onClick={() => void handleDelete(round.id)}>
                                Yes, delete
                              </GameButton>
                            </div>
                          </div>
                        ) : (
                          <GameButton variant="coral" size="sm" full onClick={() => setConfirmId(round.id)}>
                            Delete latest round
                          </GameButton>
                        ))}
                    </div>
                  )}
                </li>
              );
            })}
          </ol>
        </>
      )}
    </div>
  );
}
