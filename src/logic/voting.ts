import type { Deal } from './deal';
import { SCORING } from './scoring';
import type { Outcome, Role, RoundEntry } from './types';

export type WinReason = 'specials-eliminated' | 'parity' | 'mrwhite-guess';

export interface WinState {
  outcome: Outcome;
  reason: WinReason;
  /** Points earned by each player when the game ends this way; absent means 0. */
  points: Record<string, number>;
}

/** Player ids still in the game, in the original pass-the-phone order. */
export function survivors(deal: Deal, eliminatedIds: string[]): string[] {
  const gone = new Set(eliminatedIds);
  return deal.playerIds.filter((playerId) => !gone.has(playerId));
}

function roleOf(deal: Deal, playerId: string): Role {
  return deal.roles.find((assignment) => assignment.playerId === playerId)?.role ?? 'civilian';
}

/**
 * Who gives the first clue this round: the dealt starter while they are still
 * in the game, otherwise the next surviving player in roster order.
 */
export function activeStarter(deal: Deal, eliminatedIds: string[]): string {
  const alive = new Set(survivors(deal, eliminatedIds));
  if (alive.has(deal.starterId)) return deal.starterId;

  const start = deal.playerIds.indexOf(deal.starterId);
  for (let offset = 1; offset <= deal.playerIds.length; offset++) {
    const playerId = deal.playerIds[(start + offset) % deal.playerIds.length];
    if (alive.has(playerId)) return playerId;
  }
  return deal.playerIds[0];
}

/**
 * Decide whether the game is over after the given players have been voted out.
 * Returns null while play continues.
 *
 * - No specials left → Civilians win.
 * - As many specials as Civilians (or more) → the specials win. Undercover is
 *   the winning side if any Undercover is still alive, otherwise Mr. White.
 *
 * Only players still in the game score. Mr. White's winning guess is handled
 * separately by `guessWin`.
 */
export function checkWin(deal: Deal, eliminatedIds: string[]): WinState | null {
  const alive = survivors(deal, eliminatedIds);
  const civilians = alive.filter((playerId) => roleOf(deal, playerId) === 'civilian');
  const specials = alive.filter((playerId) => roleOf(deal, playerId) !== 'civilian');

  if (specials.length === 0) {
    const points: Record<string, number> = {};
    for (const playerId of civilians) points[playerId] = SCORING.civilians.points;
    return { outcome: 'civilians', reason: 'specials-eliminated', points };
  }

  if (specials.length >= civilians.length) {
    const undercoverAlive = specials.some((playerId) => roleOf(deal, playerId) === 'undercover');
    const points: Record<string, number> = {};
    for (const playerId of specials) {
      points[playerId] =
        roleOf(deal, playerId) === 'undercover' ? SCORING.undercover.points : SCORING.mrwhite.points;
    }
    return { outcome: undercoverAlive ? 'undercover' : 'mrwhite', reason: 'parity', points };
  }

  return null;
}

/**
 * Compare Mr. White's guess against the Civilians' word, ignoring surrounding
 * whitespace and letter case.
 */
export function isCorrectGuess(deal: Deal, guess: string): boolean {
  const cleaned = guess.trim();
  if (!cleaned) return false;
  return cleaned.toLowerCase() === deal.civilianWord.trim().toLowerCase();
}

/**
 * Mr. White was voted out and guessed the Civilians' word. The guesser scores
 * even though he is out; any Mr. White still in the game also scores.
 */
export function guessWin(deal: Deal, guesserId: string, eliminatedIds: string[]): WinState {
  const points: Record<string, number> = { [guesserId]: SCORING.mrwhite.points };
  for (const playerId of survivors(deal, eliminatedIds)) {
    if (roleOf(deal, playerId) === 'mrwhite') points[playerId] = SCORING.mrwhite.points;
  }
  return { outcome: 'mrwhite', reason: 'mrwhite-guess', points };
}

/** Per-player entries for a finished game, with 0 for everyone who did not score. */
export function winEntries(deal: Deal, win: WinState): RoundEntry[] {
  return deal.roles.map(({ playerId, role }) => ({
    playerId,
    role,
    points: win.points[playerId] ?? 0,
  }));
}
