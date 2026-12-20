import { apiRequest, OnlineApiError } from './onlineApi';
import {
  clearCloudSession,
  loadCloudSession,
  saveCloudSession,
} from './cloudStorage';
import type {
  AuthSessionResponse,
  CloudProfile,
  CloudSession,
  GlobalLeaderboardResponse,
  OfflineBackupPayload,
  OfflineBackupResponse,
  OnlineMatchHistoryResponse,
  PersistenceStatusResponse,
} from './cloudTypes';

const REFRESH_BUFFER_MS = 60_000;

function toCloudSession(response: AuthSessionResponse, now = Date.now()): CloudSession {
  const ttlSeconds = Number.isFinite(response.expiresIn) && response.expiresIn > 0
    ? response.expiresIn
    : 3600;
  return {
    accessToken: response.accessToken,
    refreshToken: response.refreshToken,
    expiresAt: now + ttlSeconds * 1000,
    profile: response.profile,
  };
}

export async function fetchPersistenceStatus(): Promise<PersistenceStatusResponse> {
  return apiRequest<PersistenceStatusResponse>('GET', '/api/persistence/status');
}

export async function signInAnonymously(displayName: string): Promise<CloudSession> {
  const response = await apiRequest<AuthSessionResponse>('POST', '/api/auth/anonymous', {
    body: { displayName: displayName.trim() },
  });
  const session = toCloudSession(response);
  await saveCloudSession(session);
  return session;
}

export async function refreshCloudSession(refreshToken: string): Promise<CloudSession> {
  const response = await apiRequest<AuthSessionResponse>('POST', '/api/auth/refresh', {
    body: { refreshToken },
  });
  const session = toCloudSession(response);
  await saveCloudSession(session);
  return session;
}

/**
 * Returns a valid cloud session (refreshing automatically if near expiry), or
 * null when signed out or if refresh fails.
 */
export async function getActiveCloudSession(now = Date.now()): Promise<CloudSession | null> {
  const saved = await loadCloudSession();
  if (!saved) return null;
  if (saved.expiresAt - now > REFRESH_BUFFER_MS) {
    return saved;
  }
  try {
    return await refreshCloudSession(saved.refreshToken);
  } catch (error) {
    if (error instanceof OnlineApiError && (error.status === 401 || error.status === 503)) {
      if (error.status === 401) await clearCloudSession();
      return null;
    }
    // Keep existing session on transient network failure.
    return saved;
  }
}

export async function fetchMyProfile(accessToken: string): Promise<CloudProfile> {
  return apiRequest<CloudProfile>('GET', '/api/auth/me', { bearerToken: accessToken });
}

export async function updateCloudDisplayName(displayName: string): Promise<CloudSession> {
  const session = await getActiveCloudSession();
  if (!session) {
    throw new OnlineApiError('Sign in to your cloud account first.', 401);
  }
  const profile = await apiRequest<CloudProfile>('POST', '/api/auth/profile', {
    bearerToken: session.accessToken,
    body: { displayName: displayName.trim() },
  });
  const updated: CloudSession = { ...session, profile };
  await saveCloudSession(updated);
  return updated;
}

export async function signOutCloud(): Promise<void> {
  await clearCloudSession();
}

export async function fetchGlobalLeaderboard(limit = 50): Promise<GlobalLeaderboardResponse> {
  return apiRequest<GlobalLeaderboardResponse>('GET', `/api/leaderboard?limit=${encodeURIComponent(String(limit))}`);
}

export async function fetchOnlineMatches(limit = 30): Promise<OnlineMatchHistoryResponse> {
  return apiRequest<OnlineMatchHistoryResponse>('GET', `/api/matches?limit=${encodeURIComponent(String(limit))}`);
}

export async function uploadOfflineBackup(payload: OfflineBackupPayload): Promise<OfflineBackupResponse> {
  const session = await getActiveCloudSession();
  if (!session) {
    throw new OnlineApiError('Enable a cloud account first to save backups.', 401);
  }
  return apiRequest<OfflineBackupResponse>('PUT', '/api/backup', {
    bearerToken: session.accessToken,
    body: payload,
  });
}

export async function downloadOfflineBackup(): Promise<OfflineBackupResponse> {
  const session = await getActiveCloudSession();
  if (!session) {
    throw new OnlineApiError('Enable a cloud account first to restore backups.', 401);
  }
  return apiRequest<OfflineBackupResponse>('GET', '/api/backup', {
    bearerToken: session.accessToken,
  });
}
