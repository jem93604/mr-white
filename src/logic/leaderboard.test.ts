import { describe, it, expect } from 'vitest';
import {
  buildLeaderboard,
  podiumFrom,
  listFrom,
  removeLatestRound,
  roundsNewestFirst,
} from './leaderboard';
import { totalsFromRounds } from './scoring';
import { renamePlayer } from './players';
import type { Player, Role, Round, RoundEntry } from './types';

const roster: Player[] = [
  { id: 'a', name: 'Aarav' },
  { id: 'b', name: 'Bela' },
  { id: 'c', name: 'Chetan' },
  { id: 'd', name: 'Divya' },
];

function entry(playerId: string, role: Role, points: number): RoundEntry {
  return { playerId, role, points };
}

function round(
  id: string,
  timestamp: string,
  entries: RoundEntry[],
  outcome: Round['outcome'] = 'civilians',
): Round {
  return {
    id,
    timestamp,
    civilianWord: 'coffee',
    undercoverWord: 'tea',
    outcome,
    entries,
  };
}

/** One round where the given winners each score `points`, everyone else loses. */
function winRound(
  id: string,
  timestamp: string,
  participants: string[],
  winnerIds: string[],
  role: Role,
  points: number,
): Round {
  return round(
    id,
    timestamp,
    participants.map((pid) => entry(pid, winnerIds.includes(pid) ? role : 'civilian', winnerIds.includes(pid) ? points : 0)),
  );
}

describe('buildLeaderboard — ordering', () => {
  it('orders by total points descending and ranks 1..n', () => {
    const rounds = [
      winRound('r1', '2026-01-01T00:00:00Z', ['a', 'b', 'c'], ['c'], 'undercover', 4),
      winRound('r2', '2026-01-02T00:00:00Z', ['a', 'b', 'c'], ['a'], 'mrwhite', 6),
      winRound('r3', '2026-01-03T00:00:00Z', ['a', 'b', 'c'], ['b'], 'civilian', 2),
      winRound('r4', '2026-01-04T00:00:00Z', ['a', 'b', 'c'], ['b'], 'civilian', 2),
    ];
    const rows = buildLeaderboard(roster, rounds);
    // b and c tie on 4 points; b has 2 wins to c's 1, so b comes first.
    expect(rows.map((r) => r.playerId)).toEqual(['a', 'b', 'c', 'd']);
    expect(rows.map((r) => r.total)).toEqual([6, 4, 4, 0]);
    expect(rows.map((r) => r.rank)).toEqual([1, 2, 3, 4]);
  });

  it('breaks equal totals by more wins', () => {
    // a: one undercover win worth 4 (1 win). b: two civilian wins worth 2+2 (2 wins).
    const rounds = [
      winRound('r1', '2026-01-01T00:00:00Z', ['a', 'b'], ['a'], 'undercover', 4),
      winRound('r2', '2026-01-02T00:00:00Z', ['a', 'b'], ['b'], 'civilian', 2),
      winRound('r3', '2026-01-03T00:00:00Z', ['a', 'b'], ['b'], 'civilian', 2),
    ];
    const rows = buildLeaderboard(roster, rounds);
    const a = rows.find((r) => r.playerId === 'a')!;
    const b = rows.find((r) => r.playerId === 'b')!;
    expect(a.total).toBe(4);
    expect(b.total).toBe(4);
    expect(b.wins).toBe(2);
    expect(a.wins).toBe(1);
    expect(rows.map((r) => r.playerId)).toEqual(['b', 'a', 'c', 'd']);
  });

  it('breaks equal totals and wins by fewer rounds played', () => {
    // a: 1 round, 2 points, 1 win. b: 2 rounds, 2 points, 1 win (one loss).
    const rounds = [
      winRound('r1', '2026-01-01T00:00:00Z', ['a', 'b'], ['a'], 'civilian', 2),
      round('r2', '2026-01-02T00:00:00Z', [entry('a', 'civilian', 0), entry('b', 'civilian', 2)]),
      // Override a's r2 entry to a loss so totals match: rebuild below instead.
    ];
    // Rebuild cleanly: a wins r1 only; b wins r2 only but also played r1 (loss).
    const cleanRounds = [
      round('r1', '2026-01-01T00:00:00Z', [entry('a', 'civilian', 2), entry('b', 'undercover', 0)]),
      round('r2', '2026-01-02T00:00:00Z', [entry('a', 'undercover', 0), entry('b', 'civilian', 2)]),
    ];
    void rounds;

    const rows = buildLeaderboard(roster, cleanRounds);
    const a = rows.find((r) => r.playerId === 'a')!;
    const b = rows.find((r) => r.playerId === 'b')!;
    expect(a.total).toBe(2);
    expect(b.total).toBe(2);
    expect(a.wins).toBe(1);
    expect(b.wins).toBe(1);
    expect(a.roundsPlayed).toBe(2);
    expect(b.roundsPlayed).toBe(2);

    // Same rounds played here, so fall through to name: Aarav before Bela.
    expect(rows[0].playerId).toBe('a');

    // Now make b play an extra scoreless round: a should still lead on fewer rounds.
    const extra = round('r3', '2026-01-03T00:00:00Z', [entry('b', 'civilian', 0), entry('c', 'civilian', 2)]);
    const rows2 = buildLeaderboard(roster, [...cleanRounds, extra]);
    const a2 = rows2.find((r) => r.playerId === 'a')!;
    const b2 = rows2.find((r) => r.playerId === 'b')!;
    expect(a2.total).toBe(2);
    expect(b2.total).toBe(2);
    expect(a2.wins).toBe(1);
    expect(b2.wins).toBe(1);
    expect(a2.roundsPlayed).toBe(2);
    expect(b2.roundsPlayed).toBe(3);
    expect(a2.rank).toBeLessThan(b2.rank);
  });

  it('breaks full ties by name A→Z, case-insensitively', () => {
    const tiedRoster: Player[] = [
      { id: '1', name: 'zoe' },
      { id: '2', name: 'Alice' },
      { id: '3', name: 'bob' },
      { id: '4', name: 'alice' }, // duplicate-ish name only differs by case; still distinct ids
      { id: '5', name: 'Carol' },
    ];
    const rows = buildLeaderboard(tiedRoster, []);
    expect(rows.map((r) => r.name)).toEqual(['Alice', 'alice', 'bob', 'Carol', 'zoe']);
    expect(rows.map((r) => r.rank)).toEqual([1, 2, 3, 4, 5]);
  });

  it('gives players with no rounds 0 / 0 / 0 and empty winsByRole', () => {
    const rows = buildLeaderboard(roster, []);
    expect(rows).toHaveLength(roster.length);
    for (const row of rows) {
      expect(row.total).toBe(0);
      expect(row.wins).toBe(0);
      expect(row.roundsPlayed).toBe(0);
      expect(row.winsByRole).toEqual({ civilian: 0, undercover: 0, mrwhite: 0 });
    }
    // Lipogram names sort alphabetically when everything else ties.
    expect(rows.map((r) => r.name)).toEqual(['Aarav', 'Bela', 'Chetan', 'Divya']);
  });

  it('ignores rounds referencing ids that are not in the roster', () => {
    const rows = buildLeaderboard(roster, [winRound('r1', '2026-01-01T00:00:00Z', ['ghost', 'a'], ['ghost'], 'civilian', 2)]);
    expect(rows.find((r) => r.playerId === 'a')!.total).toBe(0);
    expect(rows.find((r) => r.playerId === 'ghost')).toBeUndefined();
  });

  it('assigns rosterIndex by roster position, independent of ranking', () => {
    const rounds = [winRound('r1', '2026-01-01T00:00:00Z', ['a', 'd'], ['d'], 'civilian', 2)];
    const rows = buildLeaderboard(roster, rounds);
    expect(rows[0].playerId).toBe('d');
    expect(rows[0].rosterIndex).toBe(3);
    expect(rows.find((r) => r.playerId === 'a')!.rosterIndex).toBe(0);
  });
});

describe('podiumFrom / listFrom', () => {
  const rounds = [
    winRound('r1', '2026-01-01T00:00:00Z', ['a', 'b', 'c', 'd'], ['a'], 'mrwhite', 6),
    winRound('r2', '2026-01-02T00:00:00Z', ['a', 'b', 'c', 'd'], ['b'], 'civilian', 2),
  ];

  it('puts the top three scored players on the podium', () => {
    const rows = buildLeaderboard(roster, [...rounds, winRound('r3', '2026-01-03T00:00:00Z', ['a', 'b', 'c', 'd'], ['c'], 'undercover', 4)]);
    const podium = podiumFrom(rows);
    expect(podium.first?.playerId).toBe('a');
    expect(podium.second?.playerId).toBe('c');
    expect(podium.third?.playerId).toBe('b');
  });

  it('leaves empty stands as null when fewer than three players scored', () => {
    const rows = buildLeaderboard(roster, [winRound('r1', '2026-01-01T00:00:00Z', ['a', 'b', 'c', 'd'], ['a'], 'mrwhite', 6)]);
    const podium = podiumFrom(rows);
    expect(podium.first?.playerId).toBe('a');
    expect(podium.second).toBeNull();
    expect(podium.third).toBeNull();
  });

  it('excludes zero-point players from the podium but keeps them in the list', () => {
    const rows = buildLeaderboard(roster, rounds);
    const podium = podiumFrom(rows);
    expect(podium.first?.playerId).toBe('a');
    expect(podium.second?.playerId).toBe('b');
    expect(podium.third).toBeNull();

    const rest = listFrom(rows);
    expect(rest.map((r) => r.playerId)).toEqual(['c', 'd']);
    expect(rest.every((r) => r.total === 0)).toBe(true);
    // Podium players never appear in the list.
    for (const id of ['a', 'b']) {
      expect(rest.some((r) => r.playerId === id)).toBe(false);
    }
  });

  it('is all-null podium and full list when nobody has scored', () => {
    const rows = buildLeaderboard(roster, []);
    expect(podiumFrom(rows)).toEqual({ first: null, second: null, third: null });
    expect(listFrom(rows).map((r) => r.playerId)).toEqual(roster.map((p) => p.id));
  });
});

describe('removeLatestRound', () => {
  it('returns no-op for an empty list', () => {
    expect(removeLatestRound([])).toEqual({ rounds: [], removed: null });
  });

  it('removes the round with the latest timestamp, not the last array element', () => {
    const r1 = winRound('r1', '2026-01-01T00:00:00Z', ['a', 'b'], ['a'], 'civilian', 2);
    const r2 = winRound('r2', '2026-01-03T00:00:00Z', ['a', 'b'], ['b'], 'civilian', 2);
    const r3 = winRound('r3', '2026-01-02T00:00:00Z', ['a', 'b'], ['a'], 'civilian', 2);
    const { rounds, removed } = removeLatestRound([r1, r2, r3]);
    expect(removed?.id).toBe('r2');
    expect(rounds.map((r) => r.id)).toEqual(['r1', 'r3']);
    // Original array untouched.
    expect([r1, r2, r3].map((r) => r.id)).toEqual(['r1', 'r2', 'r3']);
  });

  it('breaks timestamp ties in favour of the round saved last', () => {
    const ts = '2026-01-02T00:00:00Z';
    const first = winRound('first', ts, ['a', 'b'], ['a'], 'civilian', 2);
    const middle = winRound('middle', '2026-01-01T00:00:00Z', ['a', 'b'], ['b'], 'civilian', 2);
    const lastTie = winRound('lastTie', ts, ['a', 'b'], ['a'], 'civilian', 2);
    const { removed, rounds } = removeLatestRound([first, middle, lastTie]);
    expect(removed?.id).toBe('lastTie');
    expect(rounds.map((r) => r.id)).toEqual(['first', 'middle']);
  });

  it('recomputes totals from the remaining rounds and they match a manual sum', () => {
    const r1 = winRound('r1', '2026-01-01T00:00:00Z', ['a', 'b', 'c'], ['a'], 'civilian', 2);
    const r2 = winRound('r2', '2026-01-02T00:00:00Z', ['a', 'b', 'c'], ['b'], 'undercover', 4);
    const r3 = winRound('r3', '2026-01-03T00:00:00Z', ['a', 'b', 'c'], ['c'], 'mrwhite', 6);

    const before = totalsFromRounds([r1, r2, r3]);
    expect(before.a.total).toBe(2);
    expect(before.b.total).toBe(4);
    expect(before.c.total).toBe(6);

    const { rounds: remaining } = removeLatestRound([r1, r2, r3]);
    const after = totalsFromRounds(remaining);
    expect(after.a.total).toBe(2);
    expect(after.b.total).toBe(4);
    expect(after.c?.total ?? 0).toBe(0);
    expect(after.c?.roundsPlayed ?? 0).toBe(2);

    // Leaderboard built from the remaining rounds reflects the deletion.
    // c has 0 points after 2 rounds; d has 0 points over 0 rounds, so d ranks ahead.
    const rows = buildLeaderboard(roster, remaining);
    expect(rows.map((r) => r.playerId)).toEqual(['b', 'a', 'd', 'c']);
  });

  it('handles unparseable timestamps without throwing', () => {
    const bad = round('bad', 'not-a-date', [entry('a', 'civilian', 2)]);
    const good = round('good', '2026-01-01T00:00:00Z', [entry('b', 'civilian', 2)]);
    const { removed } = removeLatestRound([bad, good]);
    expect(removed?.id).toBe('good');
    expect(() => removeLatestRound([bad])).not.toThrow();
    expect(removeLatestRound([bad]).removed?.id).toBe('bad');
  });
});

describe('roundsNewestFirst', () => {
  it('orders newest first without mutating the input', () => {
    const r1 = round('r1', '2026-01-01T00:00:00Z', [entry('a', 'civilian', 2)]);
    const r2 = round('r2', '2026-01-03T00:00:00Z', [entry('a', 'civilian', 2)]);
    const r3 = round('r3', '2026-01-02T00:00:00Z', [entry('a', 'civilian', 2)]);
    const input = [r1, r2, r3];
    expect(roundsNewestFirst(input).map((r) => r.id)).toEqual(['r2', 'r3', 'r1']);
    expect(input.map((r) => r.id)).toEqual(['r1', 'r2', 'r3']);
  });

  it('keeps ties in most-recently-saved-first order', () => {
    const ts = '2026-01-01T00:00:00Z';
    const a = round('a', ts, [entry('a', 'civilian', 2)]);
    const b = round('b', ts, [entry('a', 'civilian', 2)]);
    const c = round('c', '2026-01-02T00:00:00Z', [entry('a', 'civilian', 2)]);
    expect(roundsNewestFirst([a, b, c]).map((r) => r.id)).toEqual(['c', 'b', 'a']);
  });

  it('sorts invalid timestamps last', () => {
    const bad = round('bad', 'nope', [entry('a', 'civilian', 2)]);
    const good = round('good', '2026-01-01T00:00:00Z', [entry('a', 'civilian', 2)]);
    expect(roundsNewestFirst([bad, good]).map((r) => r.id)).toEqual(['good', 'bad']);
  });
});

describe('rename keeps history linked', () => {
  it('buildLeaderboard shows the new name with the same totals after a rename', () => {
    const rounds = [
      winRound('r1', '2026-01-01T00:00:00Z', ['a', 'b'], ['a'], 'mrwhite', 6),
      winRound('r2', '2026-01-02T00:00:00Z', ['a', 'b'], ['a'], 'civilian', 2),
    ];
    const before = buildLeaderboard(roster, rounds);
    const beforeA = before.find((r) => r.playerId === 'a')!;
    expect(beforeA.total).toBe(8);
    expect(beforeA.name).toBe('Aarav');

    const rename = renamePlayer(roster, 'a', '  Aanya  ');
    expect(rename.ok).toBe(true);
    if (!rename.ok) return;
    // Same id, new display name.
    expect(rename.roster.find((p) => p.id === 'a')!.name).toBe('Aanya');

    const after = buildLeaderboard(rename.roster, rounds);
    const afterA = after.find((r) => r.playerId === 'a')!;
    expect(afterA.name).toBe('Aanya');
    expect(afterA.total).toBe(beforeA.total);
    expect(afterA.wins).toBe(beforeA.wins);
    expect(afterA.roundsPlayed).toBe(beforeA.roundsPlayed);
    expect(afterA.rank).toBe(beforeA.rank);
    // Other players unaffected.
    expect(after.find((r) => r.playerId === 'b')!.total).toBe(before.find((r) => r.playerId === 'b')!.total);
  });
});
