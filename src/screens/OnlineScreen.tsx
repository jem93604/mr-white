import '../online.css';
import { logo } from '../assets';
import { useOnlineGame } from '../online/useOnlineGame';
import { OnlineEntryScreen } from './OnlineEntryScreen';
import { OnlineGameScreen } from './OnlineGameScreen';

interface OnlineScreenProps {
  onExit: () => void;
}

/**
 * Owns the online game hook for as long as the online screen is mounted, so
 * the hub and saved session survive phase changes and in-room re-renders.
 */
export function OnlineScreen({ onExit }: OnlineScreenProps) {
  const controller = useOnlineGame();

  if (!controller.ready) {
    return (
      <div className="screen loading-screen">
        <img className="loading-screen__logo" src={logo} alt="Mr. White" draggable={false} />
        <p className="loading-screen__text">Connecting…</p>
      </div>
    );
  }

  if (!controller.view) {
    return <OnlineEntryScreen controller={controller} onBack={onExit} />;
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
