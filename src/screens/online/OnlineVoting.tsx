import { Avatar } from '../../components/Avatar';
import { tapLight } from '../../haptics';
import { livingPlayers, playerName, votingTargets } from '../../online/onlineLogic';
import { playTap } from '../../sound';
import type { OnlinePhaseProps } from './phaseProps';

export function OnlineVoting({ view, pending, send }: OnlinePhaseProps) {
  const { you, players, voting } = view;
  const targets = you.isAlive ? votingTargets(view) : [];
  const living = livingPlayers(view);
  const tiedPlayers = players.filter((player) => voting.revoteCandidateIds.includes(player.id));
  const votedNames = voting.votedPlayerIds.map((id) => playerName(players, id));

  return (
    <div className="online-phase online-voting" data-testid="online-voting">
      <h1 className="online-title">
        Voting <span className="online-title__round" data-testid="online-round-number">— Round {view.roundNumber}</span>
      </h1>

      {tiedPlayers.length > 0 && (
        <p className="online-note online-note--yellow" data-testid="online-revote-note">
          Tie! Vote again for one of: {tiedPlayers.map((player) => player.name).join(', ')}. Votes were reset.
        </p>
      )}

      {!you.isAlive && (
        <p className="online-note" role="status">
          You are out — watching the vote.
        </p>
      )}

      {you.isAlive && (
        <ul className="online-vote-grid" aria-label="Players you can vote for">
          {targets.map((player) => {
            const selected = you.votedFor === player.id;
            return (
              <li key={player.id}>
                <button
                  type="button"
                  className={`online-vote ${selected ? 'is-selected' : ''}`}
                  data-testid="online-vote-target"
                  data-player-id={player.id}
                  aria-pressed={selected}
                  disabled={!you.canVote || pending}
                  onClick={() => send('vote', { targetId: player.id })}
                >
                  <Avatar name={player.name} rosterIndex={players.indexOf(player)} size="md" />
                  <span className="online-vote__name">{player.name}</span>
                  <span className="online-vote__tags">
                    {player.isHost && <span className="online-badge online-badge--host">HOST</span>}
                    {player.id === you.playerId && <span className="online-badge">You</span>}
                  </span>
                </button>
              </li>
            );
          })}
        </ul>
      )}

      <p className="online-your-vote" data-testid="online-your-vote" data-target-id={you.votedFor ?? ''}>
        {you.votedFor
          ? `Your vote: ${playerName(players, you.votedFor)} — tap another player to change it.`
          : 'Tap a player to vote for them.'}
      </p>

      <section className="online-panel online-progress-panel">
        <div className="online-progress" data-testid="online-vote-progress">
          {voting.votedPlayerIds.length} of {voting.totalLivingPlayers} living players have voted
        </div>
        {!you.isHost && votedNames.length > 0 && (
          <p className="online-hint">Voted: {votedNames.join(', ')}</p>
        )}
        {you.isHost && (
          <ul className="online-roster">
            {living.map((player) => {
              const isYou = player.id === you.playerId;
              const hasVoted = voting.votedPlayerIds.includes(player.id);
              return (
                <li
                  key={player.id}
                  className={`online-player ${isYou ? 'is-you' : ''}`}
                  data-player-id={player.id}
                  data-connected={String(player.isConnected)}
                >
                  <Avatar name={player.name} rosterIndex={players.indexOf(player)} size="xs" />
                  <span className="online-player__name">{player.name}</span>
                  <span className="online-player__status">
                    {hasVoted ? 'Voted' : 'Waiting'}
                  </span>
                  <span
                    className={`online-player__conn ${player.isConnected ? 'is-on' : ''}`}
                    title={player.isConnected ? 'Connected' : 'Disconnected'}
                  >
                    <span className="online-dot" aria-hidden="true" />
                    {player.isConnected ? 'On' : 'Off'}
                  </span>
                  {!player.isHost && !isYou && (
                    <button
                      type="button"
                      className="online-small-btn online-small-btn--danger online-kick-btn"
                      disabled={pending}
                      onClick={() => {
                        playTap();
                        void tapLight();
                        send('kick', { targetId: player.id });
                      }}
                      aria-label={`Kick ${player.name}`}
                      data-testid="online-kick-btn"
                      data-player-id={player.id}
                    >
                      Kick
                    </button>
                  )}
                </li>
              );
            })}
          </ul>
        )}
      </section>

      {you.isAlive && pending && <p className="online-hint online-hint--center">Sending…</p>}
    </div>
  );
}
