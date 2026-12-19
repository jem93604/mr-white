import { Avatar } from '../../components/Avatar';
import { GameButton } from '../../components/GameButton';
import { playerName } from '../../online/onlineLogic';
import type { OnlinePhaseProps } from './phaseProps';

export function OnlineDiscussion({ view, pending, send }: OnlinePhaseProps) {
  const { you, players } = view;
  const alive = players.filter((player) => player.isAlive);
  const eliminated = players.filter((player) => !player.isAlive);
  const starterName = playerName(players, view.starterId);

  return (
    <div className="online-phase online-discussion" data-testid="online-discussion">
      <h1 className="online-title">
        Discussion <span className="online-title__round" data-testid="online-round-number">— Round {view.roundNumber}</span>
      </h1>

      <section className="online-panel">
        <p className="online-hint">Starter gives the first clue, then everyone gives one clue.</p>
        <div className="online-starter">
          <Avatar name={starterName} rosterIndex={0} size="lg" />
          <p className="online-starter__text">
            <strong data-testid="online-starter-name">{starterName}</strong> gives the first clue.
          </p>
        </div>
      </section>

      {!you.isAlive && (
        <p className="online-note" role="status">
          You are out — watching this round.
        </p>
      )}

      <section className="online-panel">
        <div className="section-head">
          <h2 className="section-title">Still in</h2>
          <span className="section-hint" data-testid="online-alive-count">
            {alive.length} left
          </span>
        </div>
        <ul className="online-roster">
          {alive.map((player) => (
            <li
              key={player.id}
              className={`online-player ${player.id === you.playerId ? 'is-you' : ''}`}
              data-player-id={player.id}
            >
              <Avatar name={player.name} rosterIndex={players.indexOf(player)} size="sm" />
              <span className="online-player__name">{player.name}</span>
              {player.isHost && <span className="online-badge online-badge--host">HOST</span>}
              {player.id === you.playerId && <span className="online-badge">You</span>}
            </li>
          ))}
        </ul>

        {eliminated.length > 0 && (
          <>
            <h2 className="online-subtitle">Voted out</h2>
            <ul className="online-roster online-roster--out">
              {eliminated.map((player) => (
                <li key={player.id} className="online-player is-out" data-player-id={player.id}>
                  <Avatar name={player.name} rosterIndex={players.indexOf(player)} size="sm" />
                  <span className="online-player__name">{player.name}</span>
                </li>
              ))}
            </ul>
          </>
        )}
      </section>

      <div className="online-cta">
        {you.canOpenVoting ? (
          <GameButton
            variant="primary"
            size="lg"
            full
            disabled={pending}
            onClick={() => send('open-voting')}
            data-testid="online-open-voting-btn"
          >
            {pending ? 'Saving…' : 'Start voting'}
          </GameButton>
        ) : (
          <p className="online-hint online-hint--center">Waiting for the host to open voting…</p>
        )}
      </div>
    </div>
  );
}
