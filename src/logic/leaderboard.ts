import type { Player, Role, Round } from './types';
import { totalsFromRounds } from './scoring';

export interface LeaderboardRow {
  playerId: string;
  name: string;
  /** Position in the roster — drives the stable avatar color. */
  rosterIndex: number;
  rank: number;
  total: number;
  wins: number;
  roundsPlayed: number;
  winsByRole: Record<Role, number>;
}

/**
 * Ranked leaderboard, computed fresh from the roster + rounds every time.
 * Order: total points ↓, wins ↓, rounds played ↑, name A→Z (case-insensitive).
 */
export function buildLeaderboard(roster: Player[], rounds: Round[]): LeaderboardRow[] {
  const totals = totalsFromRounds(rounds);

  const rows = roster.map((player, rosterIndex) => {
    const t = totals[player.id];
    return {
      playerId: player.id,
      name: player.name,
      rosterIndex,
      rank: 0,
      total: t?.total ?? 0,
      wins: t?.wins ?? 0,
      roundsPlayed: t?.roundsPlayed ?? 0,
      winsByRole: t?.winsByRole ?? { civilian: 0, undercover: 0, mrwhite: 0 },
    };
  });

  rows.sort((a, b) => {
    if (b.total !== a.total) return b.total - a.total;
    if (b.wins !== a.wins) return b.wins - a.wins;
    if (a.roundsPlayed !== b.roundsPlayed) return a.roundsPlayed - b.roundsPlayed;
    const byName = a.name.localeCompare(b.name, undefined, { sensitivity: 'base' });
    if (byName !== 0) return byName;
    return a.rosterIndex - b.rosterIndex;
  });

  return rows.map((row, i) => ({ ...row, rank: i + 1 }));
}

export interface Podium {
  first: LeaderboardRow | null;
  second: LeaderboardRow | null;
  third: LeaderboardRow | null;
}

/** Only players who have scored points stand on the podium; missing places are empty stands. */
export function podiumFrom(rows: LeaderboardRow[]): Podium {
  const scored = rows.filter((r) => r.total > 0);
  return {
    first: scored[0] ?? null,
    second: scored[1] ?? null,
    third: scored[2] ?? null,
  };
}

/** Everyone who is not standing on the podium (includes players with 0 points). */
export function listFrom(rows: LeaderboardRow[]): LeaderboardRow[] {
  const podiumIds = new Set(Object.values(podiumFrom(rows)).filter(Boolean).map((r) => (r as LeaderboardRow).playerId));
  return rows.filter((r) => !podiumIds.has(r.playerId));
}

/**
 * Remove the most recent round (latest timestamp; ties → the one saved last).
 * Returns a new array; totals must be recomputed from the result.
 */
export function removeLatestRound(rounds: Round[]): { rounds: Round[]; removed: Round | null } {
  if (rounds.length === 0) return { rounds: [], removed: null };
  let latestIndex = 0;
  let latestTime = Date.parse(rounds[0].timestamp);
  for (let i = 1; i < rounds.length; i++) {
    const time = Date.parse(rounds[i].timestamp);
    if (!Number.isFinite(latestTime) || time >= latestTime) {
      latestTime = time;
      latestIndex = i;
    }
  }
  const removed = rounds[latestIndex];
  return { rounds: rounds.filter((_, i) => i !== latestIndex), removed };
}

/** Rounds newest first for the History list (ties keep the most recently saved first). */
export function roundsNewestFirst(rounds: Round[]): Round[] {
  return rounds
    .map((round, index) => ({ round, index, time: Date.parse(round.timestamp) }))
    .sort((a, b) => {
      const at = Number.isFinite(a.time) ? a.time : -Infinity;
      const bt = Number.isFinite(b.time) ? b.time : -Infinity;
      if (bt !== at) return bt - at;
      return b.index - a.index;
    })
    .map((x) => x.round);
}
