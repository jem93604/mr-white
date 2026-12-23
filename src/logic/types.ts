export type Role = 'civilian' | 'undercover' | 'mrwhite';
export type Outcome = 'civilians' | 'undercover' | 'mrwhite';

export interface Player {
  id: string;
  name: string;
}

export interface Settings {
  playerCount: number;
  undercoverCount: number;
  mrWhiteCount: number;
  category: string;
  mrWhiteHints?: boolean;
}

export interface RoundEntry {
  playerId: string;
  role: Role;
  points: number;
}

export interface Round {
  id: string;
  timestamp: string;
  civilianWord: string;
  undercoverWord: string;
  outcome: Outcome;
  entries: RoundEntry[];
}

export interface RoleAssignment {
  playerId: string;
  role: Role;
}
