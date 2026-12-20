import { Avatar } from '../../components/Avatar';
import { GameButton } from '../../components/GameButton';
import { tapLight } from '../../haptics';
import { playerName } from '../../online/onlineLogic';
import { playTap } from '../../sound';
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
          {alive.map((player) => {
            const isYou = player.id === you.playerId;
            return (
              <li
                key={player.id}
                className={`online-player ${isYou ? 'is-you' : ''}`}
                data-player-id={player.id}
                data-connected={String(player.isConnected)}
              >
                <Avatar name={player.name} rosterIndex={players.indexOf(player)} size="sm" />
                <span className="online-player__name">{player.name}</span>
                {player.isHost && <span className="online-badge online-badge--host">HOST</span>}
                {isYou && <span className="online-badge">You</span>}
                <span
                  className={`online-player__conn ${player.isConnected ? 'is-on' : ''}`}
                  title={player.isConnected ? 'Connected' : 'Disconnected'}
                >
                  <span className="online-dot" aria-hidden="true" />
                  {player.isConnected ? 'On' : 'Off'}
                </span>
                {you.isHost && !player.isHost && !isYou && (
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
