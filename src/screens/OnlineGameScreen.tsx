import { RoleIcon } from '../components/RoleIcon';
import { playerName, roleLabel } from '../online/onlineLogic';
import type { OnlineConnectionStatus, OnlineGameController } from '../online/useOnlineGame';
import { OnlineDealing } from './online/OnlineDealing';
import { OnlineDiscussion } from './online/OnlineDiscussion';
import { OnlineElimination } from './online/OnlineElimination';
import { OnlineLobby } from './online/OnlineLobby';
import { OnlineMrWhiteGuess } from './online/OnlineMrWhiteGuess';
import { OnlineResults } from './online/OnlineResults';
import { OnlineVoting } from './online/OnlineVoting';
import type { OnlineSend } from './online/phaseProps';

interface OnlineGameScreenProps {
  controller: OnlineGameController;
  onLeave: () => void;
}

const STATUS_LABELS: Record<OnlineConnectionStatus, string> = {
  idle: 'Connecting…',
  connecting: 'Connecting…',
  connected: 'Connected',
  reconnecting: 'Reconnecting…',
  offline: 'Offline',
};

export function OnlineGameScreen({ controller, onLeave }: OnlineGameScreenProps) {
  const view = controller.view;
  if (!view) return null;

  const { you, players } = view;
  const send: OnlineSend = (action, body) => {
    void controller.command(action, body);
  };
  const yourName = playerName(players, you.playerId);

  let phase;
  switch (view.phase) {
    case 'lobby':
      phase = (
        <OnlineLobby
          view={view}
          pending={controller.pending}
          send={send}
          categories={controller.categories}
          onRetryCategories={() => void controller.refreshCategories()}
        />
      );
      break;
    case 'dealing':
      phase = <OnlineDealing view={view} pending={controller.pending} send={send} />;
      break;
    case 'discussion':
      phase = <OnlineDiscussion view={view} pending={controller.pending} send={send} />;
      break;
    case 'voting':
      phase = <OnlineVoting view={view} pending={controller.pending} send={send} />;
      break;
    case 'elimination':
      phase = <OnlineElimination view={view} pending={controller.pending} send={send} />;
      break;
    case 'mrwhite-guess':
      phase = <OnlineMrWhiteGuess view={view} pending={controller.pending} send={send} />;
      break;
    case 'results':
      phase = <OnlineResults view={view} pending={controller.pending} send={send} />;
      break;
  }

  return (
    <div className="screen online-screen" data-testid="online-screen" data-phase={view.phase}>
      <header className="online-head">
        <div className="online-head__row">
          <div className="online-head__room">
            <span className="kicker">Room</span>
            <span className="online-room-code" data-testid="online-room-code">
              {view.roomCode}
            </span>
          </div>
          <span
            className="online-status"
            data-testid="online-connection-status"
            data-status={controller.status}
          >
            <span className="online-dot" aria-hidden="true" />
            {STATUS_LABELS[controller.status]}
          </span>
        </div>

        <div className="online-head__row online-head__row--sub">
          <span className="online-head__you">You: {yourName}</span>
          <div className="online-head__buttons">
            {controller.status === 'offline' && (
              <button
                type="button"
                className="online-small-btn"
                onClick={() => void controller.reconnect()}
                data-testid="online-reconnect-btn"
              >
                Reconnect
              </button>
            )}
            <button
              type="button"
              className="online-small-btn online-small-btn--danger"
              onClick={onLeave}
              data-testid="online-leave-btn"
            >
              Leave room
            </button>
          </div>
        </div>

        {you.role && (
          <div className="online-your-role" data-testid="online-your-role" data-role={you.role}>
            <RoleIcon role={you.role} />
            <span className="online-your-role__label">{roleLabel(you.role)}</span>
            <span className="online-your-role__word">{you.word ?? 'No word'}</span>
          </div>
        )}
      </header>

      {controller.commandError && (
        <div className="online-error" data-testid="online-error-banner" role="alert">
          <span className="online-error__text">{controller.commandError}</span>
          <button
            type="button"
            className="online-error__dismiss"
            onClick={controller.clearCommandError}
          >
            Dismiss
          </button>
        </div>
      )}

      {phase}
    </div>
  );
}
