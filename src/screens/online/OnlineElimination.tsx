import { civilianCaught, mascotCaught, undercoverCaught } from '../../assets';
import { Avatar } from '../../components/Avatar';
import { GameButton } from '../../components/GameButton';
import { RoleIcon } from '../../components/RoleIcon';
import { playerName, roleLabel } from '../../online/onlineLogic';
import type { OnlinePhaseProps } from './phaseProps';

export function OnlineElimination({ view, pending, send }: OnlinePhaseProps) {
  const { you, players, elimination } = view;

  if (!elimination) {
    return (
      <div className="online-phase">
        <p className="online-hint">No elimination yet.</p>
      </div>
    );
  }

  const player = players.find((entry) => entry.id === elimination.playerId);
  const name = playerName(players, elimination.playerId);
  const rosterIndex = player ? players.indexOf(player) : 0;

  return (
    <div className="online-phase online-elimination" data-testid="online-elimination">
      <h1 className="online-title">Voted out</h1>

      <div
        className={`online-elim-card online-elim-card--${elimination.role}`}
        data-testid="online-elimination-result"
        data-player-id={elimination.playerId}
        data-role={elimination.role}
      >
        {elimination.role === 'mrwhite' ? (
          <img
            className="mascot-mood mascot-mood--caught online-elim-card__mascot"
            src={mascotCaught}
            alt="Mr. White sweating nervously after being caught"
            draggable={false}
          />
        ) : elimination.role === 'undercover' ? (
          <img
            className="mascot-mood mascot-mood--caught online-elim-card__mascot"
            src={undercoverCaught}
            alt="Undercover spy looking shocked after being caught"
            draggable={false}
          />
        ) : (
          <img
            className="mascot-mood mascot-mood--caught online-elim-card__mascot"
            src={civilianCaught}
            alt="Innocent civilian looking shocked after being voted out"
            draggable={false}
          />
        )}
        <Avatar name={name} rosterIndex={rosterIndex} size="xl" />
        <span className="online-elim-card__name">{name}</span>
        <span className="online-elim-card__role">
          <RoleIcon role={elimination.role} />
          {roleLabel(elimination.role)}
        </span>
      </div>

      <div className="online-cta">
        {you.canContinue ? (
          <GameButton
            variant="primary"
            size="lg"
            full
            disabled={pending}
            onClick={() => send('continue')}
            data-testid="online-continue-btn"
          >
            {pending ? 'Saving…' : 'Continue'}
          </GameButton>
        ) : (
          <p className="online-hint online-hint--center">Waiting for the host…</p>
        )}
      </div>
    </div>
  );
}
