import { civilianWin, mascotWin, undercoverWin } from '../../assets';
import { Avatar } from '../../components/Avatar';
import { GameButton } from '../../components/GameButton';
import { RoleIcon } from '../../components/RoleIcon';
import {
  outcomeLabel,
  playerName,
  reasonLabel,
  roleLabel,
  sortPlayersByScore,
} from '../../online/onlineLogic';
import type { OnlinePhaseProps } from './phaseProps';

export function OnlineResults({ view, pending, send }: OnlinePhaseProps) {
  const { you, players, results } = view;

  if (!results) {
    return (
      <div className="online-phase">
        <p className="online-hint">No results yet.</p>
      </div>
    );
  }

  const totalPoints = results.entries.reduce((sum, entry) => sum + entry.points, 0);
  const gamesPlayed = view.gamesPlayed ?? 0;
  const rankedPlayers = gamesPlayed > 0 ? sortPlayersByScore(players) : [];
  const topScore = rankedPlayers.length > 0 ? (rankedPlayers[0].score ?? 0) : 0;

  const mrWhiteWon = results.outcome === 'mrwhite';
  const undercoverWon = results.outcome === 'undercover';
  const resultMascot = mrWhiteWon ? mascotWin : undercoverWon ? undercoverWin : civilianWin;
  const resultMascotAlt = mrWhiteWon
    ? 'Mr. White gloating arrogantly with a crown'
    : undercoverWon
      ? 'Undercover spy tipping their hat after winning'
      : 'Civilian cheering happily with a magnifying glass after winning';
  const resultMoodClass = 'mascot-mood--win';

  return (
    <div
      className="online-phase online-results"
      data-testid="online-results"
      data-outcome={results.outcome}
      data-reason={results.reason}
    >
      <div className={`online-banner online-banner--${results.outcome} online-banner--with-mascot`}>
        <img
          className={`mascot-mood ${resultMoodClass} online-banner__mascot`}
          src={resultMascot}
          alt={resultMascotAlt}
          draggable={false}
        />
        <div className="online-banner__copy">
          <span className="online-banner__title">{outcomeLabel(results.outcome)}</span>
          <span className="online-banner__sub">{reasonLabel(results.reason)}</span>
        </div>
      </div>

      <div className="online-word-pair">
        <div className="online-word online-word--civilian">
          <span className="online-word__label">Civilians&rsquo; word</span>
          <span className="online-word__value" data-testid="online-civilian-word">
            {results.civilianWord}
          </span>
        </div>
        <div className="online-word online-word--undercover">
          <span className="online-word__label">Undercover&rsquo;s word</span>
          <span className="online-word__value" data-testid="online-undercover-word">
            {results.undercoverWord}
          </span>
        </div>
      </div>

      <ul className="online-results-list" aria-label="Player results">
        {results.entries.map((entry) => {
          const player = players.find((candidate) => candidate.id === entry.playerId);
          const name = playerName(players, entry.playerId);
          return (
            <li
              key={entry.playerId}
              className={`online-result-row ${entry.points > 0 ? 'is-winner' : ''}`}
              data-testid="online-result-row"
              data-player-id={entry.playerId}
              data-player-name={name}
              data-role={entry.role}
              data-points={entry.points}
            >
              <Avatar name={name} rosterIndex={player ? players.indexOf(player) : 0} size="xs" />
              <span className="online-result-row__name">
                {name}
                {entry.playerId === you.playerId && <span className="online-badge">You</span>}
              </span>
              <span className="online-result-row__role">
                <RoleIcon role={entry.role} />
                {roleLabel(entry.role)}
              </span>
              <span className="online-result-row__points">+{entry.points}</span>
            </li>
          );
        })}
      </ul>

      <div className="online-total-row">
        <span>Total points</span>
        <span className="online-total-row__value" data-testid="online-total-points">
          {totalPoints}
        </span>
      </div>

      {gamesPlayed > 0 && (
        <section className="online-panel online-scoreboard" data-testid="online-scoreboard">
          <div className="section-head">
            <h2 className="section-title">Scoreboard</h2>
            <span className="section-hint">Games played: {gamesPlayed}</span>
          </div>
          <ol className="online-scoreboard__list">
            {rankedPlayers.map((player) => {
              const score = player.score ?? 0;
              const rank = 1 + rankedPlayers.findIndex((candidate) => (candidate.score ?? 0) === score);
              const isLeader = topScore > 0 && score === topScore;
              const isYou = player.id === you.playerId;
              return (
                <li
                  key={player.id}
                  className={`online-scoreboard__row ${isLeader ? 'is-leader' : ''} ${isYou ? 'is-you' : ''}`}
                  data-player-id={player.id}
                >
                  <span className="online-scoreboard__rank" aria-label={`Rank ${rank}`}>
                    #{rank}
                  </span>
                  <Avatar name={player.name} rosterIndex={players.indexOf(player)} size="xs" />
                  <span className="online-scoreboard__name">
                    {player.name}
                    {isYou && <span className="online-badge">You</span>}
                  </span>
                  <span className="online-scoreboard__score">
                    {score} {score === 1 ? 'pt' : 'pts'}
                  </span>
                </li>
              );
            })}
          </ol>
        </section>
      )}

      <div className="online-cta">
        {you.canRestart ? (
          <GameButton
            variant="primary"
            size="lg"
            full
            disabled={pending}
            onClick={() => send('restart')}
            data-testid="online-restart-btn"
          >
            {pending ? 'Saving…' : 'Back to lobby'}
          </GameButton>
        ) : (
          <p className="online-hint online-hint--center">Waiting for the host to restart…</p>
        )}
      </div>
    </div>
  );
}
