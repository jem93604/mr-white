import { describe, expect, it } from 'vitest';
import {
  buildInviteUrl,
  isStaleVersion,
  livingPlayers,
  normalizeRoomCode,
  outcomeLabel,
  parseInviteRoomCode,
  parseOnlineSession,
  playerName,
  reasonLabel,
  roleLabel,
  sortPlayersByScore,
  votingTargets,
} from './onlineLogic';
import type { OnlinePlayer, OnlinePlayerView, OnlineYou } from './onlineTypes';

function makePlayer(overrides: Partial<OnlinePlayer> & { id: string }): OnlinePlayer {
  return {
    name: overrides.id,
    isHost: false,
    isAlive: true,
    isConnected: true,
    hasSeenCard: false,
    ...overrides,
  };
}

function makeView(overrides: Partial<OnlinePlayerView> = {}): OnlinePlayerView {
  const players: OnlinePlayer[] = [
    makePlayer({ id: 'p1', name: 'Asha', isHost: true }),
    makePlayer({ id: 'p2', name: 'Ravi' }),
    makePlayer({ id: 'p3', name: 'Mina', isAlive: false }),
  ];
  const you: OnlineYou = {
    playerId: 'p1',
    isHost: true,
    isAlive: true,
    hasSeenCard: false,
    hasVoted: false,
    votedFor: null,
    role: null,
    word: null,
    canEditSettings: true,
    canStart: false,
    canMarkCardSeen: false,
    canOpenVoting: false,
    canVote: false,
    canContinue: false,
    canGuess: false,
    canRestart: false,
  };
  return {
    roomCode: 'ABCD',
    version: 1,
    phase: 'lobby',
    hostId: 'p1',
    roundNumber: 0,
    starterId: null,
    settings: { playerCount: 3, undercoverCount: 1, mrWhiteCount: 0, category: 'All' },
    players,
    voting: { votedPlayerIds: [], revoteCandidateIds: [], totalLivingPlayers: 2 },
    elimination: null,
    guess: null,
    results: null,
    you,
    ...overrides,
  };
}

describe('playerName', () => {
  it('returns the matching name', () => {
    const players = [makePlayer({ id: 'a', name: 'Asha' })];
    expect(playerName(players, 'a')).toBe('Asha');
  });

  it('returns Unknown for a missing or null id', () => {
    const players = [makePlayer({ id: 'a', name: 'Asha' })];
    expect(playerName(players, 'missing')).toBe('Unknown');
    expect(playerName(players, null)).toBe('Unknown');
    expect(playerName(players, undefined)).toBe('Unknown');
  });
});

describe('livingPlayers', () => {
  it('returns only players who are alive, in roster order', () => {
    const view = makeView();
    expect(livingPlayers(view).map((player) => player.id)).toEqual(['p1', 'p2']);
  });
});

describe('votingTargets', () => {
  it('excludes the viewer and eliminated players', () => {
    const view = makeView();
    expect(votingTargets(view).map((player) => player.id)).toEqual(['p2']);
  });

  it('restricts a revote to the candidate ids and still excludes self', () => {
    const view = makeView();
    view.voting.revoteCandidateIds = ['p1', 'p2', 'p3'];
    expect(votingTargets(view).map((player) => player.id)).toEqual(['p2']);
  });

  it('preserves roster order when several candidates are living', () => {
    const view = makeView({
      players: [
        makePlayer({ id: 'p1', name: 'Asha', isHost: true }),
        makePlayer({ id: 'p2', name: 'Ravi' }),
        makePlayer({ id: 'p3', name: 'Mina' }),
        makePlayer({ id: 'p4', name: 'Dev' }),
      ],
    });
    view.voting.revoteCandidateIds = ['p4', 'p2'];
    expect(votingTargets(view).map((player) => player.id)).toEqual(['p2', 'p4']);
  });
});

describe('isStaleVersion', () => {
  it('treats lower versions as stale', () => {
    expect(isStaleVersion(5, 4)).toBe(true);
  });

  it('accepts equal versions', () => {
    expect(isStaleVersion(5, 5)).toBe(false);
  });

  it('accepts higher versions', () => {
    expect(isStaleVersion(5, 6)).toBe(false);
  });
});

describe('labels', () => {
  it('labels roles', () => {
    expect(roleLabel('civilian')).toBe('Civilian');
    expect(roleLabel('undercover')).toBe('Undercover');
    expect(roleLabel('mrwhite')).toBe('Mr. White');
    expect(roleLabel(null)).toBe('Unknown');
  });

  it('labels outcomes', () => {
    expect(outcomeLabel('civilians')).toBe('Civilians won');
    expect(outcomeLabel('undercover')).toBe('Undercover won');
    expect(outcomeLabel('mrwhite')).toBe('Mr. White won');
  });

  it('labels reasons with readable sentences', () => {
    expect(reasonLabel('specials-eliminated')).toBe('Every special was voted out.');
    expect(reasonLabel('parity')).toBe('The specials matched the Civilians.');
    expect(reasonLabel('mrwhite-guess')).toBe("Mr. White guessed the Civilians' word.");
  });
});

describe('parseOnlineSession', () => {
  const valid = {
    roomCode: 'ABCD',
    playerId: 'player-1',
    token: 'secret',
    name: 'Asha',
  };

  it('parses a complete session', () => {
    expect(parseOnlineSession(JSON.stringify(valid))).toEqual(valid);
  });

  it('returns null for null, empty, and malformed JSON', () => {
    expect(parseOnlineSession(null)).toBeNull();
    expect(parseOnlineSession('')).toBeNull();
    expect(parseOnlineSession('{not json')).toBeNull();
  });

  it('returns null for a value that is not an object', () => {
    expect(parseOnlineSession('null')).toBeNull();
    expect(parseOnlineSession('"text"')).toBeNull();
    expect(parseOnlineSession('42')).toBeNull();
    expect(parseOnlineSession('[]')).toBeNull();
  });

  it('returns null when a field is missing, blank, or the wrong type', () => {
    for (const field of ['roomCode', 'playerId', 'token', 'name'] as const) {
      const missing: Record<string, unknown> = { ...valid };
      delete missing[field];
      expect(parseOnlineSession(JSON.stringify(missing))).toBeNull();

      expect(parseOnlineSession(JSON.stringify({ ...valid, [field]: '' }))).toBeNull();
      expect(parseOnlineSession(JSON.stringify({ ...valid, [field]: 7 }))).toBeNull();
    }
  });
});

describe('normalizeRoomCode', () => {
  it('trims and uppercases valid 4-character codes', () => {
    expect(normalizeRoomCode('abcd')).toBe('ABCD');
    expect(normalizeRoomCode('  w2z9  ')).toBe('W2Z9');
  });

  it('rejects null, empty, wrong length, symbols, and ambiguous characters', () => {
    expect(normalizeRoomCode(null)).toBeNull();
    expect(normalizeRoomCode(undefined)).toBeNull();
    expect(normalizeRoomCode('')).toBeNull();
    expect(normalizeRoomCode('   ')).toBeNull();
    expect(normalizeRoomCode('ABC')).toBeNull();
    expect(normalizeRoomCode('ABCDE')).toBeNull();
    expect(normalizeRoomCode('AB-C')).toBeNull();
    // Excluded by server CodeCharacters: I, L, O, 0, 1.
    expect(normalizeRoomCode('ABIC')).toBeNull();
    expect(normalizeRoomCode('ABLC')).toBeNull();
    expect(normalizeRoomCode('ABOC')).toBeNull();
    expect(normalizeRoomCode('AB0C')).toBeNull();
    expect(normalizeRoomCode('AB1C')).toBeNull();
  });
});

describe('parseInviteRoomCode', () => {
  it('parses a valid room query parameter with or without leading question mark', () => {
    expect(parseInviteRoomCode('?room=abcd')).toBe('ABCD');
    expect(parseInviteRoomCode('room=k7m9')).toBe('K7M9');
    expect(parseInviteRoomCode('?foo=1&room=%20pqr2%20&bar=2')).toBe('PQR2');
  });

  it('uses the first room parameter when repeated', () => {
    expect(parseInviteRoomCode('?room=abcd&room=wxyz')).toBe('ABCD');
  });

  it('returns null when missing or invalid', () => {
    expect(parseInviteRoomCode('')).toBeNull();
    expect(parseInviteRoomCode('?other=ABCD')).toBeNull();
    expect(parseInviteRoomCode('?room=')).toBeNull();
    expect(parseInviteRoomCode('?room=AB')).toBeNull();
    expect(parseInviteRoomCode('?room=ABCDE')).toBeNull();
    expect(parseInviteRoomCode('?room=AB1O')).toBeNull();
    expect(parseInviteRoomCode('?room=!!@@')).toBeNull();
  });
});

describe('buildInviteUrl', () => {
  it('builds a shareable URL with a normalized room code', () => {
    expect(buildInviteUrl('https://mrwhite.app', '/', 'abcd')).toBe(
      'https://mrwhite.app/?room=ABCD',
    );
    expect(buildInviteUrl('http://localhost:5173', '/play/', '  w2z9  ')).toBe(
      'http://localhost:5173/play/?room=W2Z9',
    );
  });

  it('normalizes trailing origin slashes and empty or relative pathnames', () => {
    expect(buildInviteUrl('https://mrwhite.app/', '', 'ABCD')).toBe(
      'https://mrwhite.app/?room=ABCD',
    );
    expect(buildInviteUrl('https://mrwhite.app', 'app/', 'ABCD')).toBe(
      'https://mrwhite.app/app/?room=ABCD',
    );
  });
});

describe('sortPlayersByScore', () => {
  it('sorts players by score descending without mutating the input array', () => {
    const input = [
      makePlayer({ id: 'p1', name: 'Asha', score: 2 }),
      makePlayer({ id: 'p2', name: 'Ravi', score: 7 }),
      makePlayer({ id: 'p3', name: 'Mina', score: 4 }),
    ];
    const snapshot = input.map((p) => p.id);

    const sorted = sortPlayersByScore(input);

    expect(sorted.map((p) => p.id)).toEqual(['p2', 'p3', 'p1']);
    expect(input.map((p) => p.id)).toEqual(snapshot);
  });

  it('treats missing scores as zero', () => {
    const input = [
      makePlayer({ id: 'p1', name: 'Zara' }),
      makePlayer({ id: 'p2', name: 'Ben', score: 1 }),
      makePlayer({ id: 'p3', name: 'Amy', score: 0 }),
    ];

    expect(sortPlayersByScore(input).map((p) => p.id)).toEqual(['p2', 'p3', 'p1']);
  });

  it('tie-breaks alphabetically by name (case-insensitive) then by id', () => {
    const input = [
      makePlayer({ id: 'p3', name: 'dev', score: 5 }),
      makePlayer({ id: 'p2', name: 'Asha', score: 5 }),
      makePlayer({ id: 'p4', name: 'Dev', score: 5 }),
      makePlayer({ id: 'p1', name: 'asha', score: 5 }),
    ];

    expect(sortPlayersByScore(input).map((p) => p.id)).toEqual(['p1', 'p2', 'p3', 'p4']);
  });

  it('handles an empty array', () => {
    expect(sortPlayersByScore([])).toEqual([]);
  });
});
