import { useEffect, useRef, useState, type FormEvent } from 'react';
import { GameButton } from '../components/GameButton';
import type { OnlineGameController } from '../online/useOnlineGame';

interface OnlineEntryScreenProps {
  controller: OnlineGameController;
  initialRoomCode?: string | null;
  onBack: () => void;
}

export function OnlineEntryScreen({
  controller,
  initialRoomCode = null,
  onBack,
}: OnlineEntryScreenProps) {
  const [name, setName] = useState(controller.savedName);
  const [code, setCode] = useState(initialRoomCode ?? '');
  const nameTouchedRef = useRef(false);
  const codeTouchedRef = useRef(false);

  // Prefill the saved name once, but never overwrite something already typed.
  useEffect(() => {
    if (!nameTouchedRef.current) setName(controller.savedName);
  }, [controller.savedName]);

  // Keep the invited code prefilled until the player edits the field.
  useEffect(() => {
    if (initialRoomCode && !codeTouchedRef.current) setCode(initialRoomCode);
  }, [initialRoomCode]);

  const busy = controller.busy !== null;
  const hasDifferentSavedRoom =
    Boolean(initialRoomCode) &&
    controller.hasSavedSession &&
    Boolean(controller.savedRoomCode) &&
    controller.savedRoomCode!.trim().toUpperCase() !== initialRoomCode!.trim().toUpperCase();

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

  const nameField = (
    <>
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
    </>
  );

  const codeField = (
    <>
      <label className="field-label" htmlFor="online-code">
        Room code
      </label>
      <input
        id="online-code"
        className="text-input online-code-input"
        value={code}
        onChange={(event) => {
          codeTouchedRef.current = true;
          setCode(event.target.value.toUpperCase());
        }}
        maxLength={8}
        autoComplete="off"
        autoCapitalize="characters"
        spellCheck={false}
        enterKeyHint="go"
        placeholder="ROOM CODE"
        data-testid="online-code-input"
      />
    </>
  );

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

      {initialRoomCode && (
        <p className="online-note" data-testid="online-invite-note">
          You&apos;re invited to room <strong className="online-hint__code">{initialRoomCode}</strong>.
          Enter your name to join.
        </p>
      )}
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

      {controller.hasSavedSession && (controller.entryError || hasDifferentSavedRoom) && (
        <div className="online-saved-room">
          {hasDifferentSavedRoom && !controller.entryError && (
            <p className="online-note online-note--yellow" data-testid="online-saved-room-note">
              You&apos;re still in room <strong className="online-hint__code">{controller.savedRoomCode}</strong>.
            </p>
          )}
          <GameButton
            variant="mint"
            size="md"
            full
            disabled={busy}
            onClick={() => void controller.resume()}
            data-testid="online-resume-btn"
          >
            {controller.busy === 'restore'
              ? 'Resuming…'
              : controller.savedRoomCode
                ? `Resume room ${controller.savedRoomCode}`
                : 'Resume saved room'}
          </GameButton>
        </div>
      )}

      {initialRoomCode ? (
        <>
          <form className="online-panel" onSubmit={joinRoom}>
            {nameField}
            {codeField}
            <GameButton
              variant="primary"
              size="lg"
              full
              type="submit"
              disabled={busy}
              data-testid="online-join-btn"
            >
              {controller.busy === 'join' ? 'Joining…' : 'Join room'}
            </GameButton>
          </form>

          <div className="online-divider">
            <span>or create a room</span>
          </div>

          <form className="online-panel" onSubmit={createRoom}>
            <GameButton
              variant="secondary"
              size="lg"
              full
              type="submit"
              disabled={busy}
              data-testid="online-create-btn"
            >
              {controller.busy === 'create' ? 'Creating…' : 'Create room'}
            </GameButton>
          </form>
        </>
      ) : (
        <>
          <form className="online-panel" onSubmit={createRoom}>
            {nameField}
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
            {codeField}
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
        </>
      )}

      <section className="online-panel cloud-account" data-testid="online-cloud-card" aria-label="Cloud profile">
        <div className="cloud-account__head">
          <span className="kicker">Cloud profile</span>
          {controller.cloudProfile ? (
            <span className="online-badge cloud-account__badge">Synced</span>
          ) : controller.cloudEnabled === false ? (
            <span className="cloud-account__status">Offline server</span>
          ) : (
            <span className="cloud-account__status">Optional</span>
          )}
        </div>

        {controller.cloudError && (
          <p className="online-error" role="alert">
            {controller.cloudError}
          </p>
        )}

        {controller.cloudProfile ? (
          <div className="cloud-account__signed-in">
            <p className="cloud-account__desc">
              Signed in as <strong>{controller.cloudProfile.displayName}</strong>. Online wins link to your persistent profile.
            </p>
            <div className="cloud-account__actions">
              <GameButton
                variant="secondary"
                size="sm"
                full
                disabled={controller.cloudBusy || !name.trim() || name.trim() === controller.cloudProfile.displayName}
                onClick={() => void controller.updateCloudName(name)}
                data-testid="cloud-rename-btn"
              >
                {controller.cloudBusy ? 'Saving…' : 'Sync name'}
              </GameButton>
              <GameButton
                variant="secondary"
                size="sm"
                full
                disabled={controller.cloudBusy}
                onClick={() => void controller.signOutCloud()}
                data-testid="cloud-signout-btn"
              >
                Sign out
              </GameButton>
            </div>
          </div>
        ) : controller.cloudEnabled ? (
          <div className="cloud-account__signed-out">
            <p className="cloud-account__desc">
              Enable a guest cloud profile to keep your online leaderboard stats and back up local games.
            </p>
            <GameButton
              variant="mint"
              size="sm"
              full
              disabled={controller.cloudBusy}
              onClick={() => void controller.signInCloud(name || 'Agent')}
              data-testid="cloud-signin-btn"
            >
              {controller.cloudBusy ? 'Connecting…' : 'Enable cloud profile'}
            </GameButton>
          </div>
        ) : (
          <p className="cloud-account__desc">
            Cloud sync is not configured on this server yet. You can still play online rooms normally.
          </p>
        )}
      </section>

      <p className="online-entry__footnote">One room code. One secret word each. No peeking.</p>
    </div>
  );
}
