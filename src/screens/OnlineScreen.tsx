import { useEffect } from 'react';
import '../online.css';
import { logo } from '../assets';
import { useOnlineGame } from '../online/useOnlineGame';
import { OnlineEntryScreen } from './OnlineEntryScreen';
import { OnlineGameScreen } from './OnlineGameScreen';

interface OnlineScreenProps {
  onExit: () => void;
  inviteRoomCode?: string | null;
  onClearInvite?: () => void;
}

/**
 * Owns the online game hook for as long as the online screen is mounted, so
 * the hub and saved session survive phase changes and in-room re-renders.
 */
export function OnlineScreen({
  onExit,
  inviteRoomCode = null,
  onClearInvite,
}: OnlineScreenProps) {
  const controller = useOnlineGame({ inviteRoomCode });

  // Once the player enters a room, drop the pending invite so leaving later
  // opens the regular entry screen instead of re-highlighting the old link.
  useEffect(() => {
    if (controller.view && inviteRoomCode) {
      onClearInvite?.();
    }
  }, [controller.view, inviteRoomCode, onClearInvite]);

  if (!controller.ready) {
    return (
      <div className="screen loading-screen">
        <img className="loading-screen__logo" src={logo} alt="Mr. White" draggable={false} />
        <p className="loading-screen__text">Connecting…</p>
      </div>
    );
  }

  if (!controller.view) {
    return (
      <OnlineEntryScreen
        controller={controller}
        initialRoomCode={inviteRoomCode}
        onBack={onExit}
      />
    );
  }

  return (
    <OnlineGameScreen
      controller={controller}
      onLeave={() => {
        void controller.leave();
      }}
    />
  );
}
