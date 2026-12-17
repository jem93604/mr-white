import { Preferences } from '@capacitor/preferences';
import { parseOnlineSession } from './onlineLogic';
import type { OnlineSession } from './onlineTypes';

/**
 * Online-only storage. Uses @capacitor/preferences (localStorage on web,
 * SharedPreferences on Android). Every call swallows plugin errors so a
 * broken storage layer cannot stop a player from joining a room.
 */

const SESSION_KEY = 'mrwhite.onlineSession';
const NAME_KEY = 'mrwhite.onlineName';

export async function loadOnlineSession(): Promise<OnlineSession | null> {
  try {
    const { value } = await Preferences.get({ key: SESSION_KEY });
    return parseOnlineSession(value);
  } catch {
    return null;
  }
}

/** Returns false when the device storage rejected the write. */
export async function saveOnlineSession(session: OnlineSession): Promise<boolean> {
  try {
    await Preferences.set({ key: SESSION_KEY, value: JSON.stringify(session) });
    return true;
  } catch {
    return false;
  }
}

export async function clearOnlineSession(): Promise<void> {
  try {
    await Preferences.remove({ key: SESSION_KEY });
  } catch {
    /* a session that cannot be removed will simply fail validation later */
  }
}

export async function hasOnlineSession(): Promise<boolean> {
  return (await loadOnlineSession()) !== null;
}

export async function loadOnlineName(): Promise<string> {
  try {
    const { value } = await Preferences.get({ key: NAME_KEY });
    return typeof value === 'string' ? value.trim() : '';
  } catch {
    return '';
  }
}

export async function saveOnlineName(name: string): Promise<void> {
  try {
    await Preferences.set({ key: NAME_KEY, value: name.trim() });
  } catch {
    /* the name is only a convenience prefill; failing to save it is harmless */
  }
}
