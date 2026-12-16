import { describe, it, expect } from 'vitest';
import {
  SCORING,
  OUTCOMES,
  pointsForRole,
  scoreEntries,
  awardSummary,
  totalsFromRounds,
  emptyTotals,
  type PlayerTotals,
} from './scoring';
import type { Outcome, Role, Round, RoundEntry } from './types';

const ROLES: Role[] = ['civilian', 'undercover', 'mrwhite'];
const EXPECTED: Record<Outcome, { role: Role; points: number }> = {
  civilians: { role: 'civilian', points: 2 },
  undercover: { role: 'undercover', points: 4 },
  mrwhite: { role: 'mrwhite', points: 6 },
};

describe('SCORING config', () => {
  it('has one entry per outcome in display order', () => {
    expect(OUTCOMES).toEqual(['civilians', 'undercover', 'mrwhite']);
    for (const outcome of OUTCOMES) {
      expect(SCORING[outcome]).toBeDefined();
    }
  });

  it('awards 2 / 4 / 6 to the correct winning roles', () => {
    for (const outcome of OUTCOMES) {
      const { role, points } = EXPECTED[outcome];
      expect(SCORING[outcome].winningRole).toBe(role);
      expect(SCORING[outcome].points).toBe(points);
    }
  });
});

describe('pointsForRole', () => {
  it('gives the winning role its points and everyone else zero', () => {
    for (const outcome of OUTCOMES) {
      for (const role of ROLES) {
        const expected = role === EXPECTED[outcome].role ? EXPECTED[outcome].points : 0;
        expect(pointsForRole(role, outcome)).toBe(expected);
      }
    }
  });

  it('never awards negative points for any combination', () => {
    for (const outcome of OUTCOMES) {
      for (const role of ROLES) {
        expect(pointsForRole(role, outcome)).toBeGreaterThanOrEqual(0);
      }
    }
  });
});

describe('scoreEntries', () => {
  const roles = [
    { playerId: 'c1', role: 'civilian' as Role },
    { playerId: 'c2', role: 'civilian' as Role },
    { playerId: 'u1', role: 'undercover' as Role },
    { playerId: 'm1', role: 'mrwhite' as Role },
  ];

  it('civilians win → every civilian 2, undercover and mr white 0', () => {
    const entries = scoreEntries(roles, 'civilians');
    expect(entries).toEqual([
      { playerId: 'c1', role: 'civilian', points: 2 },
      { playerId: 'c2', role: 'civilian', points: 2 },
      { playerId: 'u1', role: 'undercover', points: 0 },
      { playerId: 'm1', role: 'mrwhite', points: 0 },
    ]);
  });

  it('undercover win → every undercover 4, others 0', () => {
    const entries = scoreEntries(roles, 'undercover');
    expect(entries.filter((e) => e.points > 0)).toEqual([{ playerId: 'u1', role: 'undercover', points: 4 }]);
    expect(entries.reduce((sum, e) => sum + e.points, 0)).toBe(4);
  });

  it('mr white win → every mr white 6, others 0', () => {
    const entries = scoreEntries(roles, 'mrwhite');
    expect(entries.filter((e) => e.points > 0)).toEqual([{ playerId: 'm1', role: 'mrwhite', points: 6 }]);
    expect(entries.reduce((sum, e) => sum + e.points, 0)).toBe(6);
  });

  it('preserves input order and one entry per role assignment', () => {
    const entries = scoreEntries(roles, 'civilians');
    expect(entries.map((e) => e.playerId)).toEqual(['c1', 'c2', 'u1', 'm1']);
    expect(entries).toHaveLength(roles.length);
  });
});

describe('awardSummary', () => {
  const roles = [
    { playerId: 'c1', role: 'civilian' as Role },
    { playerId: 'c2', role: 'civilian' as Role },
    { playerId: 'u1', role: 'undercover' as Role },
    { playerId: 'm1', role: 'mrwhite' as Role },
  ];

  it('counts winners and totals points per outcome', () => {
    expect(awardSummary(scoreEntries(roles, 'civilians'), 'civilians')).toEqual({
      winners: 2,
      pointsEach: 2,
      total: 4,
    });
    expect(awardSummary(scoreEntries(roles, 'undercover'), 'undercover')).toEqual({
      winners: 1,
      pointsEach: 4,
      total: 4,
    });
    expect(awardSummary(scoreEntries(roles, 'mrwhite'), 'mrwhite')).toEqual({
      winners: 1,
      pointsEach: 6,
      total: 6,
    });
  });

  it('sums mixed winner points and reports no single per-player value', () => {
    const entries = [
      entry('u1', 'undercover', 4),
      entry('m1', 'mrwhite', 6),
      entry('c1', 'civilian', 0),
    ];
    expect(awardSummary(entries, 'undercover')).toEqual({ winners: 2, pointsEach: 0, total: 10 });
  });

  it('total equals the sum of entry points', () => {
    for (const outcome of OUTCOMES) {
      const entries = scoreEntries(roles, outcome);
      const sum = entries.reduce((s, e) => s + e.points, 0);
      expect(awardSummary(entries, outcome).total).toBe(sum);
    }
  });
});

function entry(playerId: string, role: Role, points: number): RoundEntry {
  return { playerId, role, points };
}

function round(id: string, entries: RoundEntry[]): Round {
  return {
    id,
    timestamp: '2026-01-01T00:00:00.000Z',
    civilianWord: 'coffee',
    undercoverWord: 'tea',
    outcome: 'civilians',
    entries,
  };
}

describe('totalsFromRounds', () => {
  it('returns an empty object for no rounds', () => {
    expect(totalsFromRounds([])).toEqual({});
  });

  it('starts every new player at all zeros', () => {
    expect(emptyTotals()).toEqual({
      total: 0,
      wins: 0,
      roundsPlayed: 0,
      winsByRole: { civilian: 0, undercover: 0, mrwhite: 0 },
    });
  });

  it('matches an independently hand-calculated tally', () => {
    const rounds: Round[] = [
      // Round 1: civilians win.
      round('r1', [entry('a', 'civilian', 2), entry('b', 'civilian', 2), entry('c', 'undercover', 0)]),
      // Round 2: undercover win.
      round('r2', [entry('a', 'civilian', 0), entry('b', 'mrwhite', 0), entry('c', 'undercover', 4)]),
      // Round 3: mr white win.
      round('r3', [entry('a', 'mrwhite', 6), entry('b', 'civilian', 0), entry('c', 'civilian', 0)]),
    ];

    const totals = totalsFromRounds(rounds);

    // Hand calculation:
    // a: total 2+0+6=8, wins 2, rounds 3, winsByRole civ 1, uc 0, mw 1
    // b: total 2+0+0=2, wins 1, rounds 3, winsByRole civ 1, uc 0, mw 0
    // c: total 0+4+0=4, wins 1, rounds 3, winsByRole civ 0, uc 1, mw 0
    expect(totals.a).toEqual({
      total: 8,
      wins: 2,
      roundsPlayed: 3,
      winsByRole: { civilian: 1, undercover: 0, mrwhite: 1 },
    } satisfies PlayerTotals);
    expect(totals.b).toEqual({
      total: 2,
      wins: 1,
      roundsPlayed: 3,
      winsByRole: { civilian: 1, undercover: 0, mrwhite: 0 },
    });
    expect(totals.c).toEqual({
      total: 4,
      wins: 1,
      roundsPlayed: 3,
      winsByRole: { civilian: 0, undercover: 1, mrwhite: 0 },
    });

    // Overall total is the sum of all entry points.
    const sum = rounds.flatMap((r) => r.entries).reduce((s, e) => s + e.points, 0);
    const computed = Object.values(totals).reduce((s, t) => s + t.total, 0);
    expect(computed).toBe(sum);
    expect(computed).toBe(14);
  });

  it('counts losses as rounds played but not as wins', () => {
    const totals = totalsFromRounds([
      round('r1', [entry('a', 'civilian', 2), entry('b', 'undercover', 0)]),
      round('r2', [entry('a', 'civilian', 0), entry('b', 'undercover', 4)]),
    ]);
    expect(totals.a).toMatchObject({ total: 2, wins: 1, roundsPlayed: 2 });
    expect(totals.b).toMatchObject({ total: 4, wins: 1, roundsPlayed: 2 });
  });

  it('counts a player once per round even for zero-point losses', () => {
    const totals = totalsFromRounds([round('r1', [entry('z', 'civilian', 0)])]);
    expect(totals.z).toEqual({
      total: 0,
      wins: 0,
      roundsPlayed: 1,
      winsByRole: { civilian: 0, undercover: 0, mrwhite: 0 },
    });
  });
});
