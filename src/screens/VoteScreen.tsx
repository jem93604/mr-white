import { useState } from 'react';
import { Avatar } from '../components/Avatar';
import { GameButton } from '../components/GameButton';
import type { Player } from '../logic/types';

export interface VoteCandidate {
  player: Player;
  rosterIndex: number;
}

interface VoteScreenProps {
  /** 1-based voting round. */
  roundNumber: number;
  players: VoteCandidate[];
  onVote: (playerId: string) => void;
  onBack: () => void;
}

export function VoteScreen({ roundNumber, players, onVote, onBack }: VoteScreenProps) {
  const [selectedId, setSelectedId] = useState<string | null>(null);
  const selected = players.find((candidate) => candidate.player.id === selectedId) ?? null;

  return (
    <div className="screen vote-screen">
      <header className="topbar">
        <button type="button" className="back-chip" onClick={onBack} aria-label="Back to discussion">
          <span aria-hidden="true">‹</span>
        </button>
        <div className="topbar__titles">
          <span className="kicker">Voting round {roundNumber}</span>
          <h1 className="topbar__title">Who gets voted out?</h1>
        </div>
      </header>

      <p className="vote-note">
        Talk it out, then tap the player the group chose. Their card is revealed to everyone.
      </p>

      <ul className="vote-grid" aria-label="Players still in the game">
        {players.map(({ player, rosterIndex }) => {
          const selectedHere = player.id === selectedId;
          return (
            <li key={player.id}>
              <button
                type="button"
                className={`vote-card ${selectedHere ? 'is-selected' : ''}`}
                aria-pressed={selectedHere}
                onClick={() => setSelectedId(player.id)}
              >
                <Avatar name={player.name} rosterIndex={rosterIndex} size="md" />
                <span className="vote-card__name">{player.name}</span>
              </button>
            </li>
          );
        })}
      </ul>

      <div className="vote-actions">
        {selected && (
          <p className="form-notice form-notice--soft" role="status">
            Tap the button to reveal {selected.player.name}&rsquo;s card.
          </p>
        )}
        <GameButton
          variant={selected ? 'coral' : 'primary'}
          size="lg"
          full
          inactive={!selected}
          onClick={() => selected && onVote(selected.player.id)}
        >
          {selected ? `Vote out ${selected.player.name}` : 'Pick a player to vote out'}
        </GameButton>
      </div>
    </div>
  );
}
