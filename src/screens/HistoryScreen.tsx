import { useCallback, useEffect, useMemo, useState } from 'react';
import { mascot } from '../assets';
import { Avatar } from '../components/Avatar';
import { GameButton } from '../components/GameButton';
import { RoleIcon } from '../components/RoleIcon';
import { formatRoundDate } from '../logic/format';
import { roundsNewestFirst } from '../logic/leaderboard';
import { playerName } from '../logic/players';
import { awardSummary, ROLE_LABELS, SCORING } from '../logic/scoring';
import type { Player, Round } from '../logic/types';
import { fetchOnlineMatches } from '../online/cloudApi';
import type { OnlineMatchHistoryItem } from '../online/cloudTypes';

interface HistoryScreenProps {
  rounds: Round[];
  roster: Player[];
  /** Deletes the most recent round (the caller verifies it is the latest). */
  onDeleteLatest: (roundId: string) => Promise<void> | void;
  onBack: () => void;
}

type HistoryTab = 'local' | 'online';

export function HistoryScreen({ rounds, roster, onDeleteLatest, onBack }: HistoryScreenProps) {
  const [tab, setTab] = useState<HistoryTab>('local');
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [confirmId, setConfirmId] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [onlineMatches, setOnlineMatches] = useState<OnlineMatchHistoryItem[]>([]);
  const [onlineEnabled, setOnlineEnabled] = useState<boolean | null>(null);
  const [onlineLoading, setOnlineLoading] = useState(false);
  const [onlineError, setOnlineError] = useState<string | null>(null);

  const loadOnline = useCallback(async () => {
    setOnlineLoading(true);
    setOnlineError(null);
    try {
      const response = await fetchOnlineMatches(30);
      setOnlineEnabled(response.enabled);
      setOnlineMatches(response.matches);
    } catch (error) {
      setOnlineError(error instanceof Error ? error.message : 'Could not load online matches.');
    } finally {
      setOnlineLoading(false);
    }
  }, []);

  useEffect(() => {
    if (tab === 'online') {
      void loadOnline();
    }
  }, [tab, loadOnline]);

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

      <div className="segmented" role="group" aria-label="History source">
        <button
          type="button"
          className={`segmented__btn ${tab === 'local' ? 'is-active' : ''}`}
          aria-pressed={tab === 'local'}
          onClick={() => {
            setTab('local');
            setExpandedId(null);
          }}
        >
          Local
        </button>
        <button
          type="button"
          className={`segmented__btn ${tab === 'online' ? 'is-active' : ''}`}
          aria-pressed={tab === 'online'}
          onClick={() => {
            setTab('online');
            setExpandedId(null);
          }}
          data-testid="history-online-tab"
        >
          Online
        </button>
      </div>

      {tab === 'online' ? (
        onlineLoading ? (
          <p className="filter-note" role="status">
            Loading online match history…
          </p>
        ) : onlineError ? (
          <section className="empty-panel" aria-label="Could not load online matches">
            <img className="empty-panel__mascot" src={mascot} alt="Mr. White in a white suit with a question mark" />
            <div className="empty-panel__text">
              <h2 className="empty-panel__title">Could not load matches</h2>
              <p className="empty-panel__body">{onlineError}</p>
              <GameButton variant="secondary" size="sm" onClick={() => void loadOnline()}>
                Retry
              </GameButton>
            </div>
          </section>
        ) : onlineMatches.length === 0 ? (
          <section className="empty-panel" aria-label="No online matches yet">
            <img className="empty-panel__mascot" src={mascot} alt="Mr. White in a white suit with a question mark" />
            <div className="empty-panel__text">
              <h2 className="empty-panel__title">
                {onlineEnabled === false ? 'Cloud not configured' : 'No online matches yet!'}
              </h2>
              <p className="empty-panel__body">
                {onlineEnabled === false
                  ? 'Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY on the server to record online games.'
                  : 'Finish an online room game and it appears here with words, roles and points.'}
              </p>
            </div>
          </section>
        ) : (
          <>
            <p className="history-note">Recent completed online games across all rooms.</p>
            <ol className="history-list">
              {onlineMatches.map((match) => {
                const expanded = expandedId === match.id;
                const scoring = SCORING[match.outcome];
                const totalPts = match.entries.reduce((sum, entry) => sum + entry.points, 0);
                const winnerCount = match.entries.filter((entry) => entry.won).length;
                return (
                  <li key={match.id} className={`history-card ${expanded ? 'is-open' : ''}`}>
                    <button
                      type="button"
                      className="history-card__main"
                      onClick={() => toggle(match.id)}
                      aria-expanded={expanded}
                    >
                      <span className="history-card__top">
                        <span className="history-card__date">
                          {formatRoundDate(match.playedAt)} · {match.roomCode}
                        </span>
                        <span className={`badge badge--${match.outcome}`}>{scoring.label}</span>
                      </span>
                      <span className="history-card__words">
                        <span className="pair-word pair-word--civ">{match.civilianWord}</span>
                        <span className="pair-vs">vs</span>
                        <span className="pair-word pair-word--uc">{match.undercoverWord}</span>
                      </span>
                      <span className="history-card__summary">
                        <span>
                          {totalPts} pts to {winnerCount} {winnerCount === 1 ? 'player' : 'players'}
                        </span>
                        <span className="history-card__toggle">
                          {expanded ? 'Hide' : 'Details'} <span aria-hidden="true">{expanded ? '▴' : '▾'}</span>
                        </span>
                      </span>
                    </button>

                    {expanded && (
                      <div className="history-card__details">
                        <ul className="history-entries">
                          {match.entries.map((entry, idx) => (
                            <li key={`${match.id}-${entry.playerName}-${idx}`} className="history-entry">
                              <Avatar name={entry.playerName} rosterIndex={idx} size="xs" />
                              <span className="history-entry__name">{entry.playerName}</span>
                              <span className={`history-entry__role history-entry__role--${entry.role}`}>
                                <RoleIcon role={entry.role} />
                                {ROLE_LABELS[entry.role]}
                              </span>
                              <span className={`history-entry__points ${entry.points > 0 ? 'is-win' : ''}`}>
                                {entry.points > 0 ? `+${entry.points}` : '0'}
                              </span>
                            </li>
                          ))}
                        </ul>
                      </div>
                    )}
                  </li>
                );
              })}
            </ol>
          </>
        )
      ) : sorted.length === 0 ? (
        <section className="empty-panel" aria-label="No rounds yet">
          <img className="empty-panel__mascot" src={mascot} alt="Mr. White in a white suit with a question mark" />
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
