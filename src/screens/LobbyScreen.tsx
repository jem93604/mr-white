import { useEffect, useRef, useState, type FormEvent } from 'react';
import { CATEGORIES } from '../data/words';
import { ALL_CATEGORY, LIMITS } from '../logic/constants';
import { validateSettings } from '../logic/deal';
import { clamp } from '../logic/format';
import type { RenameResult } from '../logic/players';
import type { Player, Settings } from '../logic/types';
import { Avatar } from '../components/Avatar';
import { GameButton } from '../components/GameButton';
import { useShake } from '../hooks/useShake';

interface LobbyScreenProps {
  roster: Player[];
  settings: Settings;
  onChangeSettings: (next: Settings) => void;
  onRename: (playerId: string, name: string) => RenameResult;
  onDeal: () => void;
  onBack: () => void;
  onBackupToCloud?: () => Promise<string>;
  onRestoreFromCloud?: () => Promise<string>;
}

type CountKey = 'playerCount' | 'undercoverCount' | 'mrWhiteCount';

interface StepperDef {
  key: CountKey;
  label: string;
  min: number;
  max: number;
}

const STEPPERS: StepperDef[] = [
  { key: 'playerCount', label: 'Players', min: LIMITS.minPlayers, max: LIMITS.maxPlayers },
  { key: 'undercoverCount', label: 'Undercover', min: 0, max: LIMITS.maxUndercover },
  { key: 'mrWhiteCount', label: 'Mr. White', min: 0, max: LIMITS.maxMrWhite },
];

export function LobbyScreen({
  roster,
  settings,
  onChangeSettings,
  onRename,
  onDeal,
  onBack,
  onBackupToCloud,
  onRestoreFromCloud,
}: LobbyScreenProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draft, setDraft] = useState('');
  const [renameError, setRenameError] = useState('');
  const [shakeTarget, setShakeTarget] = useState<string | null>(null);
  const [backupBusy, setBackupBusy] = useState<'save' | 'restore' | null>(null);
  const [backupMessage, setBackupMessage] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const shakeTimer = useRef<number | undefined>(undefined);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const renameShake = useShake();

  const activePlayers = roster.slice(0, settings.playerCount);
  const editingPlayer = editingId ? roster.find((p) => p.id === editingId) ?? null : null;

  useEffect(() => {
    if (editingId && inputRef.current) {
      inputRef.current.focus();
      inputRef.current.select();
    }
  }, [editingId]);

  useEffect(() => () => window.clearTimeout(shakeTimer.current), []);

  const shakeAt = (target: string) => {
    window.clearTimeout(shakeTimer.current);
    setShakeTarget(null);
    requestAnimationFrame(() => {
      requestAnimationFrame(() => setShakeTarget(target));
    });
    shakeTimer.current = window.setTimeout(() => setShakeTarget(null), 480);
  };

  const error = validateSettings(settings, CATEGORIES);
  const civilians = settings.playerCount - settings.undercoverCount - settings.mrWhiteCount;

  const step = (def: StepperDef, delta: number) => {
    const nextValue = clamp(settings[def.key] + delta, def.min, def.max);
    if (nextValue === settings[def.key]) {
      shakeAt(def.key);
      return;
    }
    onChangeSettings({ ...settings, [def.key]: nextValue });
  };

  const handleDeal = () => {
    if (error) {
      shakeAt('deal');
      return;
    }
    onDeal();
  };

  const openRename = (player: Player) => {
    setEditingId(player.id);
    setDraft(player.name);
    setRenameError('');
  };

  const closeRename = () => {
    setEditingId(null);
    setRenameError('');
  };

  const submitRename = (event: FormEvent) => {
    event.preventDefault();
    if (!editingId) return;
    const result = onRename(editingId, draft);
    if (result.ok) {
      closeRename();
    } else {
      setRenameError(result.error);
      renameShake.triggerShake();
    }
  };

  const helperFor = (key: CountKey): string => {
    if (key === 'playerCount') return civilians > 0 ? `${civilians} Civilian${civilians === 1 ? '' : 's'}` : 'Too many special roles';
    if (key === 'undercoverCount') return 'Gets a similar word';
    return 'Gets no word';
  };

  const runBackup = async (kind: 'save' | 'restore') => {
    const action = kind === 'save' ? onBackupToCloud : onRestoreFromCloud;
    if (!action || backupBusy) return;
    setBackupBusy(kind);
    setBackupMessage(null);
    try {
      const text = await action();
      setBackupMessage({ kind: 'ok', text });
    } catch (err) {
      setBackupMessage({
        kind: 'error',
        text: err instanceof Error ? err.message : 'Cloud backup failed.',
      });
    } finally {
      setBackupBusy(null);
    }
  };

  return (
    <div className="screen lobby-screen">
      <header className="topbar">
        <button type="button" className="back-chip" onClick={onBack} aria-label="Back to title">
          <span aria-hidden="true">‹</span>
        </button>
        <div className="topbar__titles">
          <span className="kicker">Secret briefing</span>
          <h1 className="topbar__title">Set up the squad</h1>
        </div>
      </header>

      <section className="lobby-section" aria-labelledby="lobby-players-label">
        <div className="section-head">
          <h2 id="lobby-players-label" className="section-title">
            The crew
          </h2>
          <span className="section-hint">Tap a name to rename</span>
        </div>
        <div className="crew-grid">
          {activePlayers.map((player, index) => (
            <button
              key={player.id}
              type="button"
              className="crew-chip"
              onClick={() => openRename(player)}
              aria-label={`Rename ${player.name}`}
            >
              <Avatar name={player.name} rosterIndex={index} size="md" />
              <span className="crew-chip__name">{player.name}</span>
            </button>
          ))}
        </div>
      </section>

      <section className="lobby-section" aria-labelledby="lobby-roles-label">
        <div className="section-head">
          <h2 id="lobby-roles-label" className="section-title">
            Roles &amp; heads
          </h2>
        </div>

        <div className="stepper-list">
          {STEPPERS.map((def) => {
            const value = settings[def.key];
            const atMin = value <= def.min;
            const atMax = value >= def.max;
            return (
              <div key={def.key} className={`stepper ${shakeTarget === def.key ? 'shake' : ''}`}>
                <div className="stepper__info">
                  <span className="stepper__label">{def.label}</span>
                  <span className="stepper__helper">{helperFor(def.key)}</span>
                </div>
                <div className="stepper__controls">
                  <button
                    type="button"
                    className={`stepper__btn ${atMin ? 'is-limit' : ''}`}
                    onClick={() => step(def, -1)}
                    aria-label={`Fewer ${def.label}`}
                  >
                    <span aria-hidden="true">−</span>
                  </button>
                  <span className="stepper__value" aria-live="polite" aria-label={`${def.label}: ${value}`}>
                    {value}
                  </span>
                  <button
                    type="button"
                    className={`stepper__btn ${atMax ? 'is-limit' : ''}`}
                    onClick={() => step(def, 1)}
                    aria-label={`More ${def.label}`}
                  >
                    <span aria-hidden="true">+</span>
                  </button>
                </div>
              </div>
            );
          })}
        </div>

        <div className="role-pills" aria-label="Role breakdown">
          <span className="role-pill role-pill--mint">{Math.max(0, civilians)} Civilians</span>
          <span className="role-pill role-pill--coral">{settings.undercoverCount} Undercover</span>
          <span className="role-pill role-pill--white">{settings.mrWhiteCount} Mr. White</span>
        </div>

        <div className="hint-setting">
          <div className="stepper__info">
            <span className="stepper__label" id="lobby-mrwhite-hints-label">
              Mr. White hints
            </span>
            <span className="stepper__helper">
              Private tap-to-reveal category &amp; clue for Mr. White only
            </span>
          </div>
          <button
            type="button"
            role="switch"
            aria-checked={Boolean(settings.mrWhiteHints)}
            aria-labelledby="lobby-mrwhite-hints-label"
            className={`toggle-pill ${settings.mrWhiteHints ? 'is-on' : ''}`}
            data-testid="lobby-mrwhite-hints-toggle"
            onClick={() => onChangeSettings({ ...settings, mrWhiteHints: !settings.mrWhiteHints })}
          >
            <span className="toggle-pill__thumb" aria-hidden="true" />
            <span className="toggle-pill__label">{settings.mrWhiteHints ? 'On' : 'Off'}</span>
          </button>
        </div>
      </section>

      <section className="lobby-section" aria-labelledby="lobby-words-label">
        <div className="section-head">
          <h2 id="lobby-words-label" className="section-title">
            Word category
          </h2>
        </div>
        <div className="chip-wrap" role="group" aria-label="Word category">
          {[ALL_CATEGORY, ...CATEGORIES].map((category) => {
            const selected = settings.category === category;
            return (
              <button
                key={category}
                type="button"
                className={`chip ${selected ? 'is-selected' : ''}`}
                aria-pressed={selected}
                onClick={() => onChangeSettings({ ...settings, category })}
              >
                {category}
              </button>
            );
          })}
        </div>
      </section>

      <div className="lobby-cta">
        {error && (
          <p className={`form-notice ${shakeTarget === 'deal' ? 'shake' : ''}`} role="status">
            {error}
          </p>
        )}
        <GameButton
          variant="primary"
          size="lg"
          full
          inactive={Boolean(error)}
          shaking={shakeTarget === 'deal'}
          onClick={handleDeal}
        >
          Deal the words
        </GameButton>
      </div>

      {(onBackupToCloud || onRestoreFromCloud) && (
        <section className="lobby-section cloud-backup" aria-label="Cloud backup">
          <div className="section-head">
            <h2 className="section-title">Cloud backup</h2>
            <span className="section-hint">Optional Supabase sync</span>
          </div>
          <div className="cloud-backup__actions">
            {onBackupToCloud && (
              <GameButton
                variant="secondary"
                size="sm"
                full
                disabled={backupBusy !== null}
                onClick={() => void runBackup('save')}
                data-testid="lobby-backup-save-btn"
              >
                {backupBusy === 'save' ? 'Backing up…' : 'Back up now'}
              </GameButton>
            )}
            {onRestoreFromCloud && (
              <GameButton
                variant="secondary"
                size="sm"
                full
                disabled={backupBusy !== null}
                onClick={() => void runBackup('restore')}
                data-testid="lobby-backup-restore-btn"
              >
                {backupBusy === 'restore' ? 'Restoring…' : 'Restore backup'}
              </GameButton>
            )}
          </div>
          {backupMessage && (
            <p
              className={`cloud-backup__status ${backupMessage.kind === 'error' ? 'is-error' : ''}`}
              role="status"
            >
              {backupMessage.text}
            </p>
          )}
        </section>
      )}

      {editingPlayer && (
        <div className="sheet-backdrop" onClick={closeRename}>
          <form
            className={`sheet ${renameShake.shaking ? 'shake' : ''}`}
            role="dialog"
            aria-modal="true"
            aria-label={`Rename ${editingPlayer.name}`}
            onClick={(event) => event.stopPropagation()}
            onSubmit={submitRename}
          >
            <div className="sheet__head">
              <Avatar name={draft || editingPlayer.name} rosterIndex={roster.findIndex((p) => p.id === editingPlayer.id)} size="lg" />
              <div>
                <span className="kicker">Secret identity</span>
                <h2 className="sheet__title">Rename player</h2>
              </div>
            </div>
            <label className="field-label" htmlFor="rename-input">
              Code name
            </label>
            <input
              id="rename-input"
              ref={inputRef}
              className="text-input"
              value={draft}
              onChange={(event) => {
                setDraft(event.target.value);
                if (renameError) setRenameError('');
              }}
              maxLength={LIMITS.maxNameLength}
              autoComplete="off"
              enterKeyHint="done"
              placeholder="Type a name"
            />
            <div className="sheet__meta">
              <span className={`sheet__error ${renameError ? '' : 'is-hidden'}`} role="alert">
                {renameError || 'placeholder'}
              </span>
              <span className="sheet__count">
                {Array.from(draft.trim()).length}/{LIMITS.maxNameLength}
              </span>
            </div>
            <div className="sheet__actions">
              <GameButton variant="secondary" size="md" onClick={closeRename}>
                Cancel
              </GameButton>
              <GameButton variant="primary" size="md" type="submit">
                Save name
              </GameButton>
            </div>
          </form>
        </div>
      )}
    </div>
  );
}
