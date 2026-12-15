import { AVATAR_COLORS, LIMITS } from './constants';
import type { Player } from './types';

/** Fresh install roster: Player 1 … Player 6, so a 6-player game can start instantly. */
export function defaultRoster(): Player[] {
  return Array.from({ length: 6 }, (_, i) => ({ id: `p${i + 1}`, name: `Player ${i + 1}` }));
}

export function normalizeName(name: string): string {
  return name.trim().replace(/\s+/g, ' ');
}

/** Avatar color comes from the player's position in the roster, so it never changes on rename. */
export function avatarColor(rosterIndex: number): string {
  const i = ((rosterIndex % AVATAR_COLORS.length) + AVATAR_COLORS.length) % AVATAR_COLORS.length;
  return AVATAR_COLORS[i];
}

/** First letter of the name, upper-cased. Works for non-Latin scripts too. */
export function initialOf(name: string): string {
  const trimmed = name.trim();
  if (!trimmed) return '?';
  return Array.from(trimmed)[0].toUpperCase();
}

/**
 * Grow the roster with default-named players ("Player N") until it has at
 * least `count` players. Existing players and their order are untouched.
 */
export function ensureRoster(roster: Player[], count: number): Player[] {
  const target = Math.min(count, LIMITS.maxPlayers);
  if (roster.length >= target) return roster;

  const next = [...roster];
  const usedNames = new Set(next.map((p) => p.name.toLowerCase()));
  const usedIds = new Set(next.map((p) => p.id));

  while (next.length < target) {
    // Smallest unused default name.
    let n = 1;
    while (usedNames.has(`player ${n}`)) n += 1;
    // Smallest unused id ("pN").
    let idNum = 1;
    while (usedIds.has(`p${idNum}`)) idNum += 1;
    const player: Player = { id: `p${idNum}`, name: `Player ${n}` };
    usedNames.add(player.name.toLowerCase());
    usedIds.add(player.id);
    next.push(player);
  }
  return next;
}

export type RenameResult =
  | { ok: true; roster: Player[]; name: string }
  | { ok: false; error: string };

/**
 * Rename a player. The id is kept so history and scores stay linked.
 * Names must be non-empty, at most 20 characters, and unique (case-insensitive).
 */
export function renamePlayer(roster: Player[], playerId: string, rawName: string): RenameResult {
  const name = normalizeName(rawName);
  if (!name) return { ok: false, error: "Name can't be empty." };
  if (Array.from(name).length > LIMITS.maxNameLength) {
    return { ok: false, error: `Keep it to ${LIMITS.maxNameLength} characters or fewer.` };
  }
  const target = roster.find((p) => p.id === playerId);
  if (!target) return { ok: false, error: 'That player is not in the roster.' };

  const lowered = name.toLowerCase();
  const clash = roster.some((p) => p.id !== playerId && p.name.toLowerCase() === lowered);
  if (clash) return { ok: false, error: `${name} is already taken.` };

  return {
    ok: true,
    name,
    roster: roster.map((p) => (p.id === playerId ? { ...p, name } : p)),
  };
}

/** Find a player by id, falling back to a neutral label if history references an unknown id. */
export function playerName(roster: Player[], playerId: string): string {
  return roster.find((p) => p.id === playerId)?.name ?? 'Unknown player';
}

export function rosterIndex(roster: Player[], playerId: string): number {
  const i = roster.findIndex((p) => p.id === playerId);
  return i < 0 ? 0 : i;
}
