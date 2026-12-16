import type { Outcome, Role, RoleAssignment, Round, RoundEntry } from './types';

/**
 * ─────────────────────────────────────────────────────────────
 *  SCORING CONFIG — change the numbers here and nowhere else.
 * ─────────────────────────────────────────────────────────────
 *  The winning side's players get `points`; everyone else gets 0.
 *  Nobody ever loses points.
 */
export const SCORING: Record<Outcome, { label: string; shortLabel: string; winningRole: Role; points: number }> = {
  civilians: { label: 'Civilians won', shortLabel: 'Civilians', winningRole: 'civilian', points: 2 },
  undercover: { label: 'Undercover won', shortLabel: 'Undercover', winningRole: 'undercover', points: 4 },
  mrwhite: { label: 'Mr. White won', shortLabel: 'Mr. White', winningRole: 'mrwhite', points: 6 },
};

/** Display order of the outcome buttons. */
export const OUTCOMES: Outcome[] = ['civilians', 'undercover', 'mrwhite'];

export const ROLE_LABELS: Record<Role, string> = {
  civilian: 'Civilian',
  undercover: 'Undercover',
  mrwhite: 'Mr. White',
};

/** Points a single role earns for a given outcome. */
export function pointsForRole(role: Role, outcome: Outcome): number {
  return SCORING[outcome].winningRole === role ? SCORING[outcome].points : 0;
}

/** Build the per-player entries for a round from the dealt roles and the outcome. */
export function scoreEntries(roles: RoleAssignment[], outcome: Outcome): RoundEntry[] {
  return roles.map(({ playerId, role }) => ({
    playerId,
    role,
    points: pointsForRole(role, outcome),
  }));
}

/** How many players earn points for this outcome, and the total awarded. */
export function awardSummary(entries: RoundEntry[], _outcome: Outcome): { winners: number; pointsEach: number; total: number } {
  const scoring = entries.filter((entry) => entry.points > 0);
  const total = entries.reduce((sum, entry) => sum + entry.points, 0);
  // A single per-player value only exists when every winner earned the same
  // amount. Mixed wins (e.g. Undercover + Mr. White at parity) report 0.
  const pointsEach =
    scoring.length > 0 && scoring.every((entry) => entry.points === scoring[0].points) ? scoring[0].points : 0;
  return { winners: scoring.length, pointsEach, total };
}

/**
 * Recompute every player's totals straight from the stored rounds.
 * Totals are never stored separately, so they can never drift.
 */
export interface PlayerTotals {
  total: number;
  wins: number;
  roundsPlayed: number;
  winsByRole: Record<Role, number>;
}

export function emptyTotals(): PlayerTotals {
  return { total: 0, wins: 0, roundsPlayed: 0, winsByRole: { civilian: 0, undercover: 0, mrwhite: 0 } };
}

export function totalsFromRounds(rounds: Round[]): Record<string, PlayerTotals> {
  const totals: Record<string, PlayerTotals> = {};
  for (const round of rounds) {
    for (const entry of round.entries) {
      const t = (totals[entry.playerId] ??= emptyTotals());
      t.total += entry.points;
      t.roundsPlayed += 1;
      if (entry.points > 0) {
        t.wins += 1;
        t.winsByRole[entry.role] += 1;
      }
    }
  }
  return totals;
}
