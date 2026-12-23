/**
 * TypeScript mirrors of the online server's `PlayerView` and related shapes.
 * The server is authoritative; the client only renders these objects.
 * See docs/online-protocol.md §3 for the full field reference.
 */

export type OnlinePhase =
  | 'lobby'
  | 'dealing'
  | 'discussion'
  | 'voting'
  | 'elimination'
  | 'mrwhite-guess'
  | 'results';

export type OnlineRole = 'civilian' | 'undercover' | 'mrwhite';
export type OnlineOutcome = 'civilians' | 'undercover' | 'mrwhite';
export type OnlineReason = 'specials-eliminated' | 'parity' | 'mrwhite-guess';

export interface OnlineSettings {
  playerCount: number;
  undercoverCount: number;
  mrWhiteCount: number;
  category: string;
  mrWhiteHints?: boolean;
}

export interface OnlinePlayer {
  id: string;
  name: string;
  isHost: boolean;
  isAlive: boolean;
  isConnected: boolean;
  hasSeenCard: boolean;
  score?: number;
}

export interface OnlineVoting {
  votedPlayerIds: string[];
  revoteCandidateIds: string[];
  totalLivingPlayers: number;
}

export interface OnlineElimination {
  playerId: string;
  role: OnlineRole;
}

export interface OnlineGuess {
  guesserId: string;
}

export interface OnlineResultEntry {
  playerId: string;
  role: OnlineRole;
  points: number;
}

export interface OnlineResults {
  outcome: OnlineOutcome;
  reason: OnlineReason;
  civilianWord: string;
  undercoverWord: string;
  entries: OnlineResultEntry[];
}

export interface OnlineYou {
  playerId: string;
  isHost: boolean;
  isAlive: boolean;
  hasSeenCard: boolean;
  hasVoted: boolean;
  votedFor: string | null;
  role: OnlineRole | null;
  word: string | null;
  hint?: string | null;
  hintCategory?: string | null;
  canEditSettings: boolean;
  canStart: boolean;
  canMarkCardSeen: boolean;
  canOpenVoting: boolean;
  canVote: boolean;
  canContinue: boolean;
  canGuess: boolean;
  canRestart: boolean;
}

export interface OnlinePlayerView {
  roomCode: string;
  version: number;
  phase: OnlinePhase;
  hostId: string;
  roundNumber: number;
  gamesPlayed?: number;
  starterId: string | null;
  settings: OnlineSettings;
  players: OnlinePlayer[];
  voting: OnlineVoting;
  elimination: OnlineElimination | null;
  guess: OnlineGuess | null;
  results: OnlineResults | null;
  you: OnlineYou;
}

/** The saved identity for a room. `token` must never be logged or displayed. */
export interface OnlineSession {
  roomCode: string;
  playerId: string;
  token: string;
  name: string;
}

export interface OnlineCategories {
  categories: string[];
  allCategory: string;
}

export type OnlineCommand =
  | 'settings'
  | 'start'
  | 'card-seen'
  | 'open-voting'
  | 'vote'
  | 'continue'
  | 'guess'
  | 'restart'
  | 'leave'
  | 'kick';
