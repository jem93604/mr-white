import { beforeEach, describe, expect, it, vi } from 'vitest';

const h = vi.hoisted(() => {
  const store = new Map<string, string>();
  const get = vi.fn();
  const set = vi.fn();
  const remove = vi.fn();
  return { store, get, set, remove };
});

vi.mock('@capacitor/preferences', () => ({
  Preferences: {
    get: h.get,
    set: h.set,
    remove: h.remove,
  },
}));

import {
  clearOnlineSession,
  hasOnlineSession,
  loadOnlineName,
  loadOnlineSession,
  saveOnlineName,
  saveOnlineSession,
} from './onlineStorage';

const SESSION_KEY = 'mrwhite.onlineSession';
const NAME_KEY = 'mrwhite.onlineName';

const session = {
  roomCode: 'W7WC',
  playerId: 'player-1',
  token: 'secret-token',
  name: 'Asha',
};

beforeEach(() => {
  h.store.clear();
  h.get.mockReset().mockImplementation(async ({ key }: { key: string }) => ({
    value: h.store.has(key) ? h.store.get(key)! : null,
  }));
  h.set.mockReset().mockImplementation(async ({ key, value }: { key: string; value: string }) => {
    h.store.set(key, value);
  });
  h.remove.mockReset().mockImplementation(async ({ key }: { key: string }) => {
    h.store.delete(key);
  });
});

describe('online session storage', () => {
  it('round-trips a saved session', async () => {
    await expect(saveOnlineSession(session)).resolves.toBe(true);
    await expect(loadOnlineSession()).resolves.toEqual(session);
    expect(h.set).toHaveBeenCalledWith({ key: SESSION_KEY, value: JSON.stringify(session) });
  });

  it('returns null for corrupt or missing JSON', async () => {
    h.store.set(SESSION_KEY, '{not json');
    await expect(loadOnlineSession()).resolves.toBeNull();
    await expect(loadOnlineSession()).resolves.toBeNull();
  });

  it('reports whether a valid session exists', async () => {
    await expect(hasOnlineSession()).resolves.toBe(false);
    await saveOnlineSession(session);
    await expect(hasOnlineSession()).resolves.toBe(true);
  });

  it('clears the saved session', async () => {
    await saveOnlineSession(session);
    await clearOnlineSession();
    await expect(loadOnlineSession()).resolves.toBeNull();
    expect(h.store.has(SESSION_KEY)).toBe(false);
  });

  it('returns false when saving fails', async () => {
    h.set.mockRejectedValueOnce(new Error('quota exceeded'));
    await expect(saveOnlineSession(session)).resolves.toBe(false);
  });

  it('returns null for a rejected read instead of throwing', async () => {
    h.get.mockRejectedValueOnce(new Error('native failure'));
    await expect(loadOnlineSession()).resolves.toBeNull();
  });

  it('does not throw when clearing fails', async () => {
    h.remove.mockRejectedValueOnce(new Error('native failure'));
    await expect(clearOnlineSession()).resolves.toBeUndefined();
  });
});

describe('online name storage', () => {
  it('saves a trimmed name and loads it back', async () => {
    await saveOnlineName('  Asha  ');
    expect(h.store.get(NAME_KEY)).toBe('Asha');
    await expect(loadOnlineName()).resolves.toBe('Asha');
  });

  it('returns an empty string when no name is stored', async () => {
    await expect(loadOnlineName()).resolves.toBe('');
  });

  it('trims a loaded name', async () => {
    h.store.set(NAME_KEY, '  Ravi ');
    await expect(loadOnlineName()).resolves.toBe('Ravi');
  });

  it('returns an empty string for a rejected read', async () => {
    h.get.mockRejectedValueOnce(new Error('native failure'));
    await expect(loadOnlineName()).resolves.toBe('');
  });

  it('does not throw when saving the name fails', async () => {
    h.set.mockRejectedValueOnce(new Error('native failure'));
    await expect(saveOnlineName('Asha')).resolves.toBeUndefined();
  });
});
