import { useEffect, useRef, useState, type FormEvent } from 'react';
import { GameButton } from '../components/GameButton';
import type { OnlineGameController } from '../online/useOnlineGame';

interface OnlineEntryScreenProps {
  controller: OnlineGameController;
  onBack: () => void;
}

export function OnlineEntryScreen({ controller, onBack }: OnlineEntryScreenProps) {
  const [name, setName] = useState(controller.savedName);
  const [code, setCode] = useState('');
  const nameTouchedRef = useRef(false);

  // Prefill the saved name once, but never overwrite something already typed.
  useEffect(() => {
    if (!nameTouchedRef.current) setName(controller.savedName);
  }, [controller.savedName]);

  const busy = controller.busy !== null;

  const createRoom = (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    void controller.createRoom(name);
  };

  const joinRoom = (event: FormEvent) => {
    event.preventDefault();
    if (busy) return;
    void controller.joinRoom(code, name);
  };

  return (
    <div className="screen online-entry" data-testid="online-entry">
      <button type="button" className="online-back" onClick={onBack}>
        <span aria-hidden="true">‹</span> Back
      </button>

      <header className="online-entry__head">
        <span className="kicker">Multiplayer</span>
        <h1 className="online-entry__title">Play online</h1>
        <p className="online-entry__hint">Everyone plays on their own phone in the same room.</p>
      </header>

      {controller.entryError && (
        <p className="online-error" data-testid="online-entry-error" role="alert">
          {controller.entryError}
        </p>
      )}
      {controller.restoredExpired && (
        <p className="online-note online-note--yellow" data-testid="online-expired-note">
          Your saved room ended or expired. Create or join a new room.
        </p>
      )}

      {controller.hasSavedSession && controller.entryError && (
        <GameButton
          variant="mint"
          size="md"
          full
          disabled={busy}
          onClick={() => void controller.resume()}
          data-testid="online-resume-btn"
        >
          {controller.busy === 'restore' ? 'Resuming…' : 'Resume saved room'}
        </GameButton>
      )}

      <form className="online-panel" onSubmit={createRoom}>
        <label className="field-label" htmlFor="online-name">
          Your name
        </label>
        <input
          id="online-name"
          className="text-input"
          value={name}
          onChange={(event) => {
            nameTouchedRef.current = true;
            setName(event.target.value);
          }}
          maxLength={20}
          autoComplete="nickname"
          enterKeyHint="go"
          placeholder="Your name"
          data-testid="online-name-input"
        />
        <GameButton
          variant="primary"
          size="lg"
          full
          type="submit"
          disabled={busy}
          data-testid="online-create-btn"
        >
          {controller.busy === 'create' ? 'Creating…' : 'Create room'}
        </GameButton>
      </form>

      <div className="online-divider">
        <span>or join a room</span>
      </div>

      <form className="online-panel" onSubmit={joinRoom}>
        <label className="field-label" htmlFor="online-code">
          Room code
        </label>
        <input
          id="online-code"
          className="text-input online-code-input"
          value={code}
          onChange={(event) => setCode(event.target.value.toUpperCase())}
          maxLength={8}
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          enterKeyHint="go"
          placeholder="ROOM CODE"
          data-testid="online-code-input"
        />
        <GameButton
          variant="secondary"
          size="lg"
          full
          type="submit"
          disabled={busy}
          data-testid="online-join-btn"
        >
          {controller.busy === 'join' ? 'Joining…' : 'Join room'}
        </GameButton>
      </form>

      <p className="online-entry__footnote">One room code. One secret word each. No peeking.</p>
    </div>
  );
}
