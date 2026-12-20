import { useEffect, useRef, useState } from 'react';
import { RoleIcon } from '../components/RoleIcon';
import {
  eliminateHaptic,
  flipImpact,
  kickHaptic,
  tapLight,
  voteHaptic,
  winHaptic,
} from '../haptics';
import { playerName, roleLabel } from '../online/onlineLogic';
import type { OnlinePhase } from '../online/onlineTypes';
import type { OnlineConnectionStatus, OnlineGameController } from '../online/useOnlineGame';
import {
  isSoundEnabled,
  playEliminate,
  playFlip,
  playJoin,
  playKick,
  playTap,
  playVote,
  playWin,
  setSoundEnabled,
} from '../sound';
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

interface PrevSnapshot {
  roomCode: string;
  phase: OnlinePhase;
  playerCount: number;
  hasVoted: boolean;
  isHost: boolean;
}

export function OnlineGameScreen({ controller, onLeave }: OnlineGameScreenProps) {
  const view = controller.view;
  const [soundOn, setSoundOn] = useState<boolean>(() => isSoundEnabled());
  const [becameHost, setBecameHost] = useState(false);
  const prevRef = useRef<PrevSnapshot | null>(null);

  useEffect(() => {
    if (!view) {
      prevRef.current = null;
      setBecameHost(false);
      return;
    }

    const current: PrevSnapshot = {
      roomCode: view.roomCode,
      phase: view.phase,
      playerCount: view.players.length,
      hasVoted: view.you.hasVoted,
      isHost: view.you.isHost,
    };

    const prev = prevRef.current;
    prevRef.current = current;

    // Skip the very first snapshot after mount or room switch so initial
    // load/reconnect never blasts sound.
    if (!prev || prev.roomCode !== current.roomCode) {
      setBecameHost(false);
      return;
    }

    if (!prev.isHost && current.isHost) {
      setBecameHost(true);
    } else if (!current.isHost) {
      setBecameHost(false);
    }

    if (current.phase === prev.phase) {
      if (current.phase === 'lobby' && current.playerCount > prev.playerCount) {
        playJoin();
        void tapLight();
      } else if (current.playerCount < prev.playerCount) {
        playKick();
        void kickHaptic();
      }
    }

    if (current.phase !== prev.phase) {
      if (current.phase === 'dealing') {
        playFlip();
        void flipImpact();
      } else if (current.phase === 'elimination') {
        playEliminate();
        void eliminateHaptic();
      } else if (current.phase === 'results') {
        playWin();
        void winHaptic();
      }
    }

    if (!prev.hasVoted && current.hasVoted) {
      playVote();
      void voteHaptic();
    }
  }, [view]);

  if (!view) return null;

  const toggleSound = () => {
    const next = !soundOn;
    setSoundEnabled(next);
    setSoundOn(next);
    if (next) playTap();
  };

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
              className={`online-small-btn online-sound-btn ${soundOn ? 'is-on' : 'is-muted'}`}
              onClick={toggleSound}
              aria-pressed={soundOn}
              data-testid="online-sound-toggle"
            >
              <svg
                className="online-sound-btn__icon"
                viewBox="0 0 24 24"
                width="14"
                height="14"
                fill="none"
                stroke="currentColor"
                strokeWidth="2.4"
                strokeLinecap="round"
                strokeLinejoin="round"
                aria-hidden="true"
              >
                <polygon points="11 5 6 9 2 9 2 15 6 15 11 19 11 5" fill="currentColor" />
                {soundOn ? (
                  <>
                    <path d="M15.5 8.5a5 5 0 0 1 0 7" />
                    <path d="M18.8 5.5a9 9 0 0 1 0 13" />
                  </>
                ) : (
                  <>
                    <line x1="22" y1="9" x2="16" y2="15" />
                    <line x1="16" y1="9" x2="22" y2="15" />
                  </>
                )}
              </svg>
              <span>{soundOn ? 'Sound on' : 'Muted'}</span>
            </button>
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

      {becameHost && (
        <div className="online-host-notice" data-testid="online-host-notice" role="status">
          <span className="online-host-notice__text">You are now the host.</span>
          <button
            type="button"
            className="online-host-notice__dismiss"
            onClick={() => setBecameHost(false)}
          >
            Got it
          </button>
        </div>
      )}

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
