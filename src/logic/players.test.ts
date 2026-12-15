import { describe, it, expect } from 'vitest';
import {
  defaultRoster,
  ensureRoster,
  renamePlayer,
  avatarColor,
  initialOf,
  playerName,
  rosterIndex,
} from './players';
import { AVATAR_COLORS, LIMITS } from './constants';
import type { Player } from './types';

describe('defaultRoster', () => {
  it('is a valid 6-player roster with unique ids and default names', () => {
    const roster = defaultRoster();
    expect(roster).toHaveLength(6);
    expect(roster.map((p) => p.id)).toEqual(['p1', 'p2', 'p3', 'p4', 'p5', 'p6']);
    expect(roster.map((p) => p.name)).toEqual([
      'Player 1',
      'Player 2',
      'Player 3',
      'Player 4',
      'Player 5',
      'Player 6',
    ]);
    expect(new Set(roster.map((p) => p.id)).size).toBe(6);
  });

  it('returns a fresh array each call', () => {
    expect(defaultRoster()).not.toBe(defaultRoster());
  });
});

describe('ensureRoster', () => {
  it('returns the same array when already big enough', () => {
    const roster = defaultRoster();
    expect(ensureRoster(roster, 6)).toBe(roster);
    expect(ensureRoster(roster, 4)).toBe(roster);
  });

  it('grows with default names and does not mutate the input', () => {
    const roster = defaultRoster();
    const original = roster.map((p) => ({ ...p }));
    const grown = ensureRoster(roster, 9);
    expect(grown).toHaveLength(9);
    expect(grown.slice(0, 6)).toEqual(original);
    expect(grown.slice(6).map((p) => p.name)).toEqual(['Player 7', 'Player 8', 'Player 9']);
    expect(grown.slice(6).map((p) => p.id)).toEqual(['p7', 'p8', 'p9']);
    // Input untouched.
    expect(roster).toEqual(original);
    expect(roster).toHaveLength(6);
  });

  it('caps at the 12-player maximum', () => {
    expect(ensureRoster([], 50)).toHaveLength(LIMITS.maxPlayers);
    expect(ensureRoster(defaultRoster(), 13)).toHaveLength(12);
    // No duplicate ids or names after growth.
    const grown = ensureRoster([], 12);
    expect(new Set(grown.map((p) => p.id)).size).toBe(12);
    expect(new Set(grown.map((p) => p.name.toLowerCase())).size).toBe(12);
  });

  it('picks the smallest unused default name and id', () => {
    const custom: Player[] = [
      { id: 'p2', name: 'Player 2' },
      { id: 'p1', name: 'Player 5' }, // renamed player still owns id p1
    ];
    const grown = ensureRoster(custom, 4);
    expect(grown).toHaveLength(4);
    // Names: Player 2 and Player 5 taken → smallest free are Player 1, Player 3.
    expect(grown.slice(2).map((p) => p.name)).toEqual(['Player 1', 'Player 3']);
    // Ids: p1 and p2 taken → p3, p4.
    expect(grown.slice(2).map((p) => p.id)).toEqual(['p3', 'p4']);
  });

  it('does not produce duplicate names case-insensitively', () => {
    const custom: Player[] = [{ id: 'x', name: 'player 1' }];
    const grown = ensureRoster(custom, 3);
    expect(grown).toHaveLength(3);
    expect(new Set(grown.map((p) => p.name.toLowerCase())).size).toBe(3);
    expect(grown[1].name).toBe('Player 2');
    expect(grown[2].name).toBe('Player 3');
  });
});

describe('renamePlayer', () => {
  const roster = defaultRoster();

  it('trims and collapses internal whitespace, keeping the id', () => {
    const result = renamePlayer(roster, 'p1', '  Ada    Lovelace  ');
    expect(result.ok).toBe(true);
    if (!result.ok) return;
    expect(result.name).toBe('Ada Lovelace');
    const renamed = result.roster.find((p) => p.id === 'p1')!;
    expect(renamed).toEqual({ id: 'p1', name: 'Ada Lovelace' });
    // Roster length and other players unchanged.
    expect(result.roster).toHaveLength(roster.length);
    expect(result.roster.find((p) => p.id === 'p2')).toEqual(roster.find((p) => p.id === 'p2'));
    // Input untouched.
    expect(roster.find((p) => p.id === 'p1')!.name).toBe('Player 1');
  });

  it('rejects an empty or whitespace-only name', () => {
    for (const name of ['', '   ', '\t\n']) {
      const result = renamePlayer(roster, 'p1', name);
      expect(result.ok).toBe(false);
      if (!result.ok) expect(result.error).toMatch(/empty/i);
    }
  });

  it('rejects names longer than 20 characters but accepts exactly 20', () => {
    const tooLong = renamePlayer(roster, 'p1', 'a'.repeat(LIMITS.maxNameLength + 1));
    expect(tooLong.ok).toBe(false);
    if (!tooLong.ok) expect(tooLong.error).toMatch(/20/);

    const exact = renamePlayer(roster, 'p1', 'a'.repeat(LIMITS.maxNameLength));
    expect(exact.ok).toBe(true);

    // Length is measured after trimming/normalizing.
    const padded = renamePlayer(roster, 'p1', `  ${'b'.repeat(21)}  `);
    expect(padded.ok).toBe(false);
  });

  it('rejects a duplicate name case-insensitively, including extra spaces', () => {
    const result = renamePlayer(roster, 'p1', '  player   2 ');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/already taken/i);

    // Same case-insensitive collision against a custom roster.
    const custom: Player[] = [
      { id: 'a', name: 'Ada' },
      { id: 'b', name: 'Bob' },
    ];
    expect(renamePlayer(custom, 'b', 'ADA').ok).toBe(false);
    expect(renamePlayer(custom, 'a', 'bob').ok).toBe(false);
  });

  it("allows changing only one's own name's case", () => {
    const result = renamePlayer(roster, 'p1', 'PLAYER 1');
    expect(result.ok).toBe(true);
    if (result.ok) {
      expect(result.name).toBe('PLAYER 1');
      expect(result.roster.find((p) => p.id === 'p1')!.name).toBe('PLAYER 1');
    }

    // Changing the same name's case on a player who is not p1 is a clash.
    const clash = renamePlayer(roster, 'p1', 'PLAYER 2');
    expect(clash.ok).toBe(false);
  });

  it('rejects an unknown player id', () => {
    const result = renamePlayer(roster, 'nope', 'Someone');
    expect(result.ok).toBe(false);
    if (!result.ok) expect(result.error).toMatch(/not in the roster/i);
  });

  it('does not mutate the original roster on success', () => {
    const snapshot = roster.map((p) => ({ ...p }));
    const result = renamePlayer(roster, 'p3', 'Chandra');
    expect(result.ok).toBe(true);
    expect(roster).toEqual(snapshot);
  });
});

describe('avatarColor', () => {
  it('is stable for the same index', () => {
    for (let i = 0; i < 20; i++) {
      expect(avatarColor(i)).toBe(avatarColor(i));
    }
  });

  it('provides 12 distinct colors across the first 12 roster positions', () => {
    const colors = Array.from({ length: LIMITS.maxPlayers }, (_, i) => avatarColor(i));
    expect(colors).toHaveLength(12);
    expect(new Set(colors).size).toBe(12);
    expect(colors).toEqual([...AVATAR_COLORS]);
  });

  it('wraps around for larger indexes and handles negatives', () => {
    expect(avatarColor(12)).toBe(avatarColor(0));
    expect(avatarColor(13)).toBe(avatarColor(1));
    expect(avatarColor(-1)).toBe(avatarColor(11));
    expect(avatarColor(-12)).toBe(avatarColor(0));
  });
});

describe('initialOf', () => {
  it('returns the first letter upper-cased', () => {
    expect(initialOf('ada')).toBe('A');
    expect(initialOf('  bob')).toBe('B');
    expect(initialOf('Chandra')).toBe('C');
  });

  it('returns ? for an empty or blank name', () => {
    expect(initialOf('')).toBe('?');
    expect(initialOf('   ')).toBe('?');
  });

  it('works for non-Latin scripts', () => {
    expect(initialOf('émile')).toBe('É');
    expect(initialOf('Ωmega')).toBe('Ω');
  });
});

describe('playerName / rosterIndex', () => {
  const roster = defaultRoster();

  it('looks up a known player', () => {
    expect(playerName(roster, 'p2')).toBe('Player 2');
    expect(rosterIndex(roster, 'p2')).toBe(1);
  });

  it('falls back to a neutral label for unknown ids', () => {
    expect(playerName(roster, 'ghost')).toBe('Unknown player');
    expect(rosterIndex(roster, 'ghost')).toBe(0);
  });
});
