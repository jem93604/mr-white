import { Preferences } from '@capacitor/preferences';
import type { CloudSession } from './cloudTypes';

const CLOUD_SESSION_KEY = 'mrwhite.cloudSession';

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

export function parseCloudSession(raw: string | null): CloudSession | null {
  if (!raw) return null;
  try {
    const parsed: unknown = JSON.parse(raw);
    if (!isRecord(parsed)) return null;
    if (typeof parsed.accessToken !== 'string' || !parsed.accessToken.trim()) return null;
    if (typeof parsed.refreshToken !== 'string' || !parsed.refreshToken.trim()) return null;
    if (typeof parsed.expiresAt !== 'number' || !Number.isFinite(parsed.expiresAt)) return null;
    if (!isRecord(parsed.profile)) return null;
    const profile = parsed.profile;
    if (typeof profile.id !== 'string' || !profile.id.trim()) return null;
    if (typeof profile.displayName !== 'string' || !profile.displayName.trim()) return null;

    return {
      accessToken: parsed.accessToken,
      refreshToken: parsed.refreshToken,
      expiresAt: parsed.expiresAt,
      profile: {
        id: profile.id,
        displayName: profile.displayName,
        isAnonymous: typeof profile.isAnonymous === 'boolean' ? profile.isAnonymous : true,
      },
    };
  } catch {
    return null;
  }
}

export async function loadCloudSession(): Promise<CloudSession | null> {
  try {
    const { value } = await Preferences.get({ key: CLOUD_SESSION_KEY });
    return parseCloudSession(value);
  } catch {
    return null;
  }
}

export async function saveCloudSession(session: CloudSession): Promise<boolean> {
  try {
    await Preferences.set({ key: CLOUD_SESSION_KEY, value: JSON.stringify(session) });
    return true;
  } catch {
    return false;
  }
}

export async function clearCloudSession(): Promise<void> {
  try {
    await Preferences.remove({ key: CLOUD_SESSION_KEY });
  } catch {
    /* ignore removal errors */
  }
}
