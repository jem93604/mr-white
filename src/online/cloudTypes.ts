import type { Player, Round, Settings } from '../logic/types';
import type { OnlineOutcome, OnlineReason, OnlineRole } from './onlineTypes';

export interface CloudProfile {
  id: string;
  displayName: string;
  isAnonymous: boolean;
}

export interface CloudSession {
  accessToken: string;
  refreshToken: string;
  /** Unix epoch ms when accessToken expires. */
  expiresAt: number;
  profile: CloudProfile;
}

export interface PersistenceStatusResponse {
  enabled: boolean;
}

export interface AuthSessionResponse {
  accessToken: string;
  refreshToken: string;
  expiresIn: number;
  profile: CloudProfile;
}

export interface GlobalLeaderboardEntry {
  rank: number;
  playerKey: string;
  accountId: string | null;
  displayName: string;
  totalPoints: number;
  wins: number;
  roundsPlayed: number;
  civilianWins: number;
  undercoverWins: number;
  mrWhiteWins: number;
  lastPlayedAt: string | null;
}

export interface GlobalLeaderboardResponse {
  enabled: boolean;
  entries: GlobalLeaderboardEntry[];
}

export interface OnlineMatchEntry {
  accountId: string | null;
  playerName: string;
  role: OnlineRole;
  points: number;
  won: boolean;
}

export interface OnlineMatchHistoryItem {
  id: string;
  roomCode: string;
  playedAt: string;
  outcome: OnlineOutcome;
  reason: OnlineReason;
  civilianWord: string;
  undercoverWord: string;
  category: string;
  playerCount: number;
  entries: OnlineMatchEntry[];
}

export interface OnlineMatchHistoryResponse {
  enabled: boolean;
  matches: OnlineMatchHistoryItem[];
}

export interface OfflineBackupPayload {
  schemaVersion: number;
  players: Player[];
  settings: Settings;
  rounds: Round[];
  usedWords: string[];
}

export interface OfflineBackupResponse {
  exists: boolean;
  schemaVersion: number;
  players: unknown;
  settings: unknown;
  rounds: unknown;
  usedWords: unknown;
  updatedAt: string | null;
}
