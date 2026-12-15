import { Preferences } from '@capacitor/preferences';

/**
 * The single storage wrapper for the whole app.
 *
 * Uses @capacitor/preferences, which stores data natively on Android and
 * falls back to localStorage in a normal browser. Values are stored as JSON.
 * Every call is wrapped in try/catch: a missing value, corrupt JSON, or a
 * failing plugin returns the fallback instead of throwing.
 */

/** Read a JSON value. Returns `fallback` when missing, corrupt, or unreadable. */
export async function get<T>(key: string, fallback: T): Promise<T> {
  try {
    const { value } = await Preferences.get({ key });
    if (value === null || value === undefined) return fallback;
    const parsed: unknown = JSON.parse(value);
    if (parsed === null || parsed === undefined) return fallback;
    return parsed as T;
  } catch {
    return fallback;
  }
}

/** Write a JSON value. Returns true on success, false if storage failed. */
export async function set<T>(key: string, value: T): Promise<boolean> {
  try {
    const json = JSON.stringify(value);
    if (json === undefined) return false;
    await Preferences.set({ key, value: json });
    return true;
  } catch {
    return false;
  }
}

/** Remove a key. Returns true on success. */
export async function remove(key: string): Promise<boolean> {
  try {
    await Preferences.remove({ key });
    return true;
  } catch {
    return false;
  }
}
