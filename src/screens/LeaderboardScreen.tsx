import { useCallback, useEffect, useMemo, useState, type CSSProperties } from 'react';
import { mascot, podium as podiumArt } from '../assets';
import { Avatar } from '../components/Avatar';
import { GameButton } from '../components/GameButton';
import { RoleIcon } from '../components/RoleIcon';
import { buildLeaderboard, listFrom, podiumFrom, type LeaderboardRow } from '../logic/leaderboard';
import { plural } from '../logic/format';
import type { Player, Round } from '../logic/types';
import { fetchGlobalLeaderboard } from '../online/cloudApi';
import type { GlobalLeaderboardEntry } from '../online/cloudTypes';

interface LeaderboardScreenProps {
  roster: Player[];
  rounds: Round[];
  /** Rounds saved since the app was opened (ids). */
  sessionRoundIds: string[];
  onResetScores: () => Promise<void> | void;
  onBack: () => void;
}

type Filter = 'all' | 'session' | 'global';

function toGlobalRows(entries: GlobalLeaderboardEntry[]): LeaderboardRow[] {
  return entries.map((entry, index) => ({
    playerId: entry.playerKey,
    name: entry.displayName,
    rosterIndex: index,
    rank: entry.rank || index + 1,
    total: entry.totalPoints,
    wins: entry.wins,
    roundsPlayed: entry.roundsPlayed,
    winsByRole: {
      civilian: entry.civilianWins,
      undercover: entry.undercoverWins,
      mrwhite: entry.mrWhiteWins,
    },
  }));
}

/** CSS-only count-up: animates an @property integer from 0 to the target. */
function CountUp({ value }: { value: number }) {
  return (
    <span
      className="count-up"
      style={{ '--target': value } as CSSProperties}
      role="img"
      aria-label={`${plural(value, 'point')}`}
    />
  );
}

function PodiumPlace({ row, place }: { row: LeaderboardRow | null; place: 1 | 2 | 3 }) {
  return (
    <li className={`podium-place podium-place--${place} ${row ? '' : 'is-empty'}`}>
      <div className="podium-place__top">
        {row ? (
          <>
            <Avatar name={row.name} rosterIndex={row.rosterIndex} size={place === 1 ? 'lg' : 'md'} crowned={place === 1} />
            <span className="podium-place__name">{row.name}</span>
            <span className="podium-place__points">
              <CountUp value={row.total} />
              <span className="podium-place__pts-label">pts</span>
            </span>
          </>
        ) : (
          <>
            <span className="podium-place__ghost" aria-hidden="true">
              ?
            </span>
            <span className="podium-place__name podium-place__name--empty">Open spot</span>
          </>
        )}
      </div>
      <div className="podium-place__stand" aria-label={`Place ${place}`}>
        <span className="podium-place__rank" aria-hidden="true">
          {place}
        </span>
      </div>
    </li>
  );
}

export function LeaderboardScreen({ roster, rounds, sessionRoundIds, onResetScores, onBack }: LeaderboardScreenProps) {
  const [filter, setFilter] = useState<Filter>('all');
  const [resetStep, setResetStep] = useState<0 | 1>(0);
  const [globalEntries, setGlobalEntries] = useState<GlobalLeaderboardEntry[]>([]);
  const [globalEnabled, setGlobalEnabled] = useState<boolean | null>(null);
  const [globalLoading, setGlobalLoading] = useState(false);
  const [globalError, setGlobalError] = useState<string | null>(null);

  const loadGlobal = useCallback(async () => {
    setGlobalLoading(true);
    setGlobalError(null);
    try {
      const response = await fetchGlobalLeaderboard(50);
      setGlobalEnabled(response.enabled);
      setGlobalEntries(response.entries);
    } catch (error) {
      setGlobalError(error instanceof Error ? error.message : 'Could not load global leaderboard.');
    } finally {
      setGlobalLoading(false);
    }
  }, []);

  useEffect(() => {
    if (filter === 'global') {
      void loadGlobal();
    }
  }, [filter, loadGlobal]);

  const rows = useMemo(() => {
    if (filter === 'global') return toGlobalRows(globalEntries);
    const sessionSet = new Set(sessionRoundIds);
    const filtered = filter === 'all' ? rounds : rounds.filter((round) => sessionSet.has(round.id));
    return buildLeaderboard(roster, filtered);
  }, [roster, rounds, sessionRoundIds, filter, globalEntries]);

  const podium = podiumFrom(rows);
  const rest = listFrom(rows);
  const hasScores = Boolean(podium.first || podium.second || podium.third);
  const sessionCount = rounds.filter((round) => sessionRoundIds.includes(round.id)).length;

  const handleReset = async () => {
    await onResetScores();
    setResetStep(0);
    setFilter('all');
  };

  return (
    <div className="screen leaderboard-screen">
      <header className="topbar">
        <button type="button" className="back-chip" onClick={onBack} aria-label="Back to title">
          <span aria-hidden="true">‹</span>
        </button>
        <div className="topbar__titles">
          <span className="kicker">Hall of fame</span>
          <h1 className="topbar__title">Top scorers</h1>
        </div>
      </header>

      <div className="segmented" role="group" aria-label="Leaderboard filter">
        <button
          type="button"
          className={`segmented__btn ${filter === 'all' ? 'is-active' : ''}`}
          aria-pressed={filter === 'all'}
          onClick={() => setFilter('all')}
        >
          All time
        </button>
        <button
          type="button"
          className={`segmented__btn ${filter === 'session' ? 'is-active' : ''}`}
          aria-pressed={filter === 'session'}
          onClick={() => setFilter('session')}
        >
          This session
        </button>
        <button
          type="button"
          className={`segmented__btn ${filter === 'global' ? 'is-active' : ''}`}
          aria-pressed={filter === 'global'}
          onClick={() => setFilter('global')}
          data-testid="leaderboard-global-tab"
        >
          Global
        </button>
      </div>
      <p className="filter-note" role="status">
        {filter === 'global'
          ? globalLoading
            ? 'Loading online rankings…'
            : globalError
              ? globalError
              : globalEnabled === false
                ? 'Cloud leaderboard is not configured on this server yet'
                : `${plural(globalEntries.length, 'online player')} ranked`
          : filter === 'all'
            ? `${plural(rounds.length, 'round')} on record`
            : `${plural(sessionCount, 'round')} since you opened the app`}
      </p>

      {filter === 'global' && (
        <div className="leaderboard-refresh">
          <GameButton
            variant="secondary"
            size="sm"
            disabled={globalLoading}
            onClick={() => void loadGlobal()}
            data-testid="leaderboard-refresh-btn"
          >
            {globalLoading ? 'Refreshing…' : 'Refresh'}
          </GameButton>
        </div>
      )}

      {hasScores ? (
        <section className="podium-wrap" aria-label="Top three players">
          <ol className="podium" key={filter}>
            <PodiumPlace row={podium.second} place={2} />
            <PodiumPlace row={podium.first} place={1} />
            <PodiumPlace row={podium.third} place={3} />
          </ol>
        </section>
      ) : (
        <section className="empty-panel empty-panel--scores" aria-label="No scores yet">
          <img className="empty-panel__mascot" src={mascot} alt="Mr. White in a white suit with a question mark" />
          <div className="empty-panel__text">
            <h2 className="empty-panel__title">
              {filter === 'global'
                ? globalEnabled === false
                  ? 'Cloud not configured'
                  : globalError
                    ? 'Could not load rankings'
                    : 'No online scores yet!'
                : rounds.length === 0
                  ? 'No scores yet!'
                  : 'Nothing this session yet!'}
            </h2>
            <p className="empty-panel__body">
              {filter === 'global'
                ? globalEnabled === false
                  ? 'Set SUPABASE_URL and SUPABASE_SERVICE_ROLE_KEY on the server to enable global rankings.'
                  : globalError
                    ? 'Check your connection and tap Refresh to try again.'
                    : 'Finish an online room game to claim the top spot on the global podium.'
                : rounds.length === 0
                  ? 'Deal a round, crown a winner, and the podium fills up.'
                  : 'Play a round to start a fresh scoreboard. All-time scores are still waiting.'}
            </p>
          </div>
          <img className="empty-panel__art" src={podiumArt} alt="" aria-hidden="true" />
        </section>
      )}

      {rest.length > 0 && (
        <section className="rank-section" aria-labelledby="rank-list-title">
          <div className="section-head">
            <h2 id="rank-list-title" className="section-title">
              {hasScores ? 'The chase pack' : 'All players'}
            </h2>
          </div>
          <ol className="rank-list">
            {rest.map((row) => (
              <li key={row.playerId} className="rank-row">
                <span className={`rank-row__rank ${row.total > 0 && row.rank <= 3 ? 'is-podium' : ''}`}>{row.rank}</span>
                <Avatar name={row.name} rosterIndex={row.rosterIndex} size="sm" />
                <div className="rank-row__info">
                  <span className="rank-row__name">{row.name}</span>
                  <span className="rank-row__meta">
                    {plural(row.roundsPlayed, 'round')} · {plural(row.wins, 'win')}
                  </span>
                </div>
                <div className="rank-row__total">
                  <span className="rank-row__points">{row.total}</span>
                  <span className="rank-row__pts-label">pts</span>
                </div>
                <span className="rank-row__roles" aria-label="Wins by role">
                  <span className="wins-chip wins-chip--civ" title="Wins as Civilian">
                    <RoleIcon role="civilian" />
                    <span>Civilian {row.winsByRole.civilian}</span>
                  </span>
                  <span className="wins-chip wins-chip--uc" title="Wins as Undercover">
                    <RoleIcon role="undercover" />
                    <span>Undercover {row.winsByRole.undercover}</span>
                  </span>
                  <span className="wins-chip wins-chip--mw" title="Wins as Mr. White">
                    <RoleIcon role="mrwhite" />
                    <span>Mr. White {row.winsByRole.mrwhite}</span>
                  </span>
                </span>
              </li>
            ))}
          </ol>
        </section>
      )}

      {filter !== 'global' && (
      <section className="danger-zone" aria-label="Reset scores">
        {resetStep === 0 ? (
          <GameButton variant="secondary" size="md" full onClick={() => setResetStep(1)}>
            Reset all scores
          </GameButton>
        ) : (
          <div className="danger-panel" role="alertdialog" aria-label="Confirm reset scores">
            <p className="danger-panel__title">Reset all scores?</p>
            <p className="danger-panel__text">Clears every round and score. Your player roster stays.</p>
            <div className="danger-panel__actions">
              <GameButton variant="secondary" size="md" full onClick={() => setResetStep(0)}>
                Cancel
              </GameButton>
              <GameButton variant="coral" size="md" full onClick={() => void handleReset()}>
                Yes, reset
              </GameButton>
            </div>
          </div>
        )}
      </section>
      )}
    </div>
  );
}
