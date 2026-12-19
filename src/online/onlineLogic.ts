import type {
  OnlineOutcome,
  OnlinePlayer,
  OnlinePlayerView,
  OnlineReason,
  OnlineRole,
  OnlineSession,
} from './onlineTypes';

/** Look up a player's display name, or 'Unknown' when the id is missing. */
export function playerName(players: OnlinePlayer[], id: string | null | undefined): string {
  if (!id) return 'Unknown';
  const player = players.find((candidate) => candidate.id === id);
  return player ? player.name : 'Unknown';
}

/**
 * Return a new array of players sorted by cumulative score descending,
 * tie-breaking alphabetically by name (case-insensitive) then by id.
 */
export function sortPlayersByScore(players: OnlinePlayer[]): OnlinePlayer[] {
  return [...players].sort((a, b) => {
    const scoreDiff = (b.score ?? 0) - (a.score ?? 0);
    if (scoreDiff !== 0) return scoreDiff;
    const nameDiff = a.name.toLowerCase().localeCompare(b.name.toLowerCase());
    if (nameDiff !== 0) return nameDiff;
    return a.id.localeCompare(b.id);
  });
}

/** The players who have not been eliminated yet, in roster order. */
export function livingPlayers(view: OnlinePlayerView): OnlinePlayer[] {
  return view.players.filter((player) => player.isAlive);
}

/**
 * The players the viewer may vote for: other living players. During a tie
 * revote the candidates list narrows the choices to the tied players.
 */
export function votingTargets(view: OnlinePlayerView): OnlinePlayer[] {
  const candidates = view.voting.revoteCandidateIds;
  return livingPlayers(view).filter((player) => {
    if (player.id === view.you.playerId) return false;
    if (candidates.length > 0 && !candidates.includes(player.id)) return false;
    return true;
  });
}

/** True when a pushed state is older than the last one we applied. */
export function isStaleVersion(currentVersion: number, incomingVersion: number): boolean {
  return incomingVersion < currentVersion;
}

const ROLE_LABELS: Record<OnlineRole, string> = {
  civilian: 'Civilian',
  undercover: 'Undercover',
  mrwhite: 'Mr. White',
};

export function roleLabel(role: OnlineRole | null): string {
  return role ? ROLE_LABELS[role] : 'Unknown';
}

const OUTCOME_LABELS: Record<OnlineOutcome, string> = {
  civilians: 'Civilians won',
  undercover: 'Undercover won',
  mrwhite: 'Mr. White won',
};

export function outcomeLabel(outcome: OnlineOutcome): string {
  return OUTCOME_LABELS[outcome];
}

const REASON_LABELS: Record<OnlineReason, string> = {
  'specials-eliminated': 'Every special was voted out.',
  parity: 'The specials matched the Civilians.',
  'mrwhite-guess': "Mr. White guessed the Civilians' word.",
};

export function reasonLabel(reason: OnlineReason): string {
  return REASON_LABELS[reason];
}

/**
 * Parse the saved-session JSON without ever throwing. Any malformed or
 * incomplete value is treated as "no session" so the entry screen can open.
 */
export function parseOnlineSession(raw: string | null): OnlineSession | null {
  if (typeof raw !== 'string' || raw.length === 0) return null;

  let parsed: unknown;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return null;
  }

  if (typeof parsed !== 'object' || parsed === null || Array.isArray(parsed)) return null;

  const record = parsed as Record<string, unknown>;
  const roomCode = record.roomCode;
  const playerId = record.playerId;
  const token = record.token;
  const name = record.name;

  if (typeof roomCode !== 'string' || roomCode.length === 0) return null;
  if (typeof playerId !== 'string' || playerId.length === 0) return null;
  if (typeof token !== 'string' || token.length === 0) return null;
  if (typeof name !== 'string' || name.length === 0) return null;

  return { roomCode, playerId, token, name };
}

/** Must match `CodeCharacters` and the 4-character length in `server/Server/RoomManager.cs`. */
const ROOM_CODE_REGEX = /^[ABCDEFGHJKMNPQRSTUVWXYZ23456789]{4}$/;

/**
 * Trim and uppercase a room code, returning null when it does not match the
 * server's 4-character unambiguous alphabet.
 */
export function normalizeRoomCode(raw: string | null | undefined): string | null {
  if (typeof raw !== 'string') return null;
  const normalized = raw.trim().toUpperCase();
  return ROOM_CODE_REGEX.test(normalized) ? normalized : null;
}

/** Extract and validate a `?room=` invite code from a URL search string. */
export function parseInviteRoomCode(search: string): string | null {
  if (typeof search !== 'string' || search.length === 0) return null;
  const params = new URLSearchParams(search);
  return normalizeRoomCode(params.get('room'));
}

/** Build a shareable invite URL from origin, pathname, and room code. */
export function buildInviteUrl(origin: string, pathname: string, roomCode: string): string {
  const cleanOrigin = origin.replace(/\/+$/, '');
  const cleanPath =
    pathname.length === 0 ? '/' : pathname.startsWith('/') ? pathname : `/${pathname}`;
  const code = roomCode.trim().toUpperCase();
  return `${cleanOrigin}${cleanPath}?room=${encodeURIComponent(code)}`;
}
