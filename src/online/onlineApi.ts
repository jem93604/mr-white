import type {
  OnlineCategories,
  OnlineCommand,
  OnlinePlayerView,
  OnlineSession,
  OnlineSettings,
} from './onlineTypes';

/** Normalize a configured base URL: trim spaces and remove trailing slashes. */
export function resolveOnlineBaseUrl(raw: string | undefined): string {
  if (typeof raw !== 'string') return '';
  return raw.trim().replace(/\/+$/, '');
}

/**
 * Same-origin in normal web/dev builds (Vite proxies /api and /hubs).
 * Capacitor builds set VITE_ONLINE_API_URL to the deployed server.
 */
export const ONLINE_BASE_URL = resolveOnlineBaseUrl(import.meta.env.VITE_ONLINE_API_URL);

export function onlineUrl(path: string): string {
  return `${ONLINE_BASE_URL}${path}`;
}

/** A REST failure with the HTTP status (or null when the server was unreachable). */
export class OnlineApiError extends Error {
  readonly status: number | null;

  constructor(message: string, status: number | null = null) {
    super(message);
    this.name = 'OnlineApiError';
    this.status = status;
  }
}

/**
 * Turn an error response body into a player-readable message. The server
 * normally sends `{ "error": "..." }`; malformed or empty bodies fall back
 * to a generic message based on the status code.
 */
export function parseApiErrorMessage(status: number, bodyText: string): string {
  const text = bodyText.trim();
  if (text.length > 0) {
    try {
      const parsed: unknown = JSON.parse(text);
      if (typeof parsed === 'object' && parsed !== null && !Array.isArray(parsed)) {
        const message = (parsed as Record<string, unknown>).error;
        if (typeof message === 'string' && message.trim().length > 0) return message;
      }
    } catch {
      /* not JSON: fall through to the status fallback */
    }
  }

  if (status === 401) return 'Your session is no longer valid.';
  if (status === 404) return 'Room not found.';
  return `Request failed (${status}).`;
}

function parseJson<T>(text: string, status: number): T {
  try {
    return JSON.parse(text) as T;
  } catch {
    throw new OnlineApiError('Unexpected response from the server.', status);
  }
}

/**
 * Small fetch wrapper used by every online REST call. Adds the player token
 * header when needed, parses `{ error }` bodies, and never throws raw fetch
 * errors at the UI.
 */
export async function apiRequest<T>(
  method: 'GET' | 'POST' | 'PUT',
  path: string,
  options: { token?: string; bearerToken?: string; body?: unknown } = {},
): Promise<T> {
  const headers: Record<string, string> = {};
  if (options.token) headers['X-Player-Token'] = options.token;
  if (options.bearerToken) headers.Authorization = `Bearer ${options.bearerToken}`;
  if (options.body !== undefined) headers['Content-Type'] = 'application/json';

  let response: Response;
  try {
    response = await fetch(onlineUrl(path), {
      method,
      headers,
      body: options.body === undefined ? undefined : JSON.stringify(options.body),
    });
  } catch {
    throw new OnlineApiError(
      'Could not reach the online server. Check your connection and try again.',
      null,
    );
  }

  // Read the body once so both error and success paths can reuse it.
  let text = '';
  try {
    text = await response.text();
  } catch {
    text = '';
  }

  if (!response.ok) {
    throw new OnlineApiError(parseApiErrorMessage(response.status, text), response.status);
  }

  if (text.trim().length === 0) return undefined as T;
  return parseJson<T>(text, response.status);
}

export interface OnlineMembershipResponse {
  roomCode: string;
  playerId: string;
  token: string;
  state: OnlinePlayerView;
}

export async function fetchCategories(): Promise<OnlineCategories> {
  return apiRequest<OnlineCategories>('GET', '/api/categories');
}

export async function createRoom(
  name: string,
  settings?: OnlineSettings,
  bearerToken?: string,
): Promise<OnlineMembershipResponse> {
  const body: { name: string; settings?: OnlineSettings } = { name };
  if (settings) body.settings = settings;
  return apiRequest<OnlineMembershipResponse>('POST', '/api/rooms', { body, bearerToken });
}

export async function joinRoom(
  roomCode: string,
  name: string,
  bearerToken?: string,
): Promise<OnlineMembershipResponse> {
  return apiRequest<OnlineMembershipResponse>(
    'POST',
    `/api/rooms/${encodeURIComponent(roomCode)}/join`,
    { body: { name }, bearerToken },
  );
}

export async function fetchState(roomCode: string, token: string): Promise<OnlinePlayerView> {
  return apiRequest<OnlinePlayerView>(
    'GET',
    `/api/rooms/${encodeURIComponent(roomCode)}/state`,
    { token },
  );
}

/**
 * Send a room command. The caller supplies the command body when the server
 * expects one (settings, vote, guess); others send no body at all.
 */
export async function sendCommand(
  roomCode: string,
  token: string,
  command: OnlineCommand,
  body?: unknown,
): Promise<void> {
  await apiRequest<unknown>('POST', `/api/rooms/${encodeURIComponent(roomCode)}/${command}`, {
    token,
    body,
  });
}

/** Kept here so callers can type a saved session without another import. */
export type { OnlineSession };
