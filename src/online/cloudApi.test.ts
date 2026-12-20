import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const prefsStore = new Map<string, string>();

vi.mock('@capacitor/preferences', () => ({
  Preferences: {
    get: vi.fn(async ({ key }: { key: string }) => ({ value: prefsStore.get(key) ?? null })),
    set: vi.fn(async ({ key, value }: { key: string; value: string }) => {
      prefsStore.set(key, value);
    }),
    remove: vi.fn(async ({ key }: { key: string }) => {
      prefsStore.delete(key);
    }),
  },
}));

import {
  downloadOfflineBackup,
  fetchGlobalLeaderboard,
  fetchOnlineMatches,
  getActiveCloudSession,
  signInAnonymously,
  uploadOfflineBackup,
} from './cloudApi';
import { loadCloudSession, parseCloudSession, saveCloudSession } from './cloudStorage';
import { createRoom } from './onlineApi';

describe('cloudStorage', () => {
  beforeEach(() => prefsStore.clear());

  it('rejects malformed or incomplete sessions', () => {
    expect(parseCloudSession(null)).toBeNull();
    expect(parseCloudSession('{bad json')).toBeNull();
    expect(parseCloudSession(JSON.stringify({ accessToken: 'a' }))).toBeNull();
  });

  it('round-trips a valid cloud session', async () => {
    const session = {
      accessToken: 'at-1',
      refreshToken: 'rt-1',
      expiresAt: Date.now() + 3600_000,
      profile: { id: 'u-1', displayName: 'Alice', isAnonymous: true },
    };
    await saveCloudSession(session);
    expect(await loadCloudSession()).toEqual(session);
  });
});

describe('cloudApi', () => {
  const fetchMock = vi.fn();

  beforeEach(() => {
    prefsStore.clear();
    fetchMock.mockReset();
    vi.stubGlobal('fetch', fetchMock);
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('signs in anonymously and persists the session', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          accessToken: 'at-1',
          refreshToken: 'rt-1',
          expiresIn: 3600,
          profile: { id: 'u-1', displayName: 'Alice', isAnonymous: true },
        }),
        { status: 200 },
      ),
    );

    const session = await signInAnonymously('  Alice ');
    expect(session.accessToken).toBe('at-1');
    expect((await loadCloudSession())?.profile.displayName).toBe('Alice');
    const [url, init] = fetchMock.mock.calls[0];
    expect(url).toBe('/api/auth/anonymous');
    expect(JSON.parse(init.body)).toEqual({ displayName: 'Alice' });
  });

  it('refreshes an expiring cloud session automatically', async () => {
    await saveCloudSession({
      accessToken: 'expired-at',
      refreshToken: 'rt-1',
      expiresAt: Date.now() + 10_000,
      profile: { id: 'u-1', displayName: 'Alice', isAnonymous: true },
    });

    fetchMock.mockResolvedValueOnce(
      new Response(
        JSON.stringify({
          accessToken: 'fresh-at',
          refreshToken: 'rt-2',
          expiresIn: 3600,
          profile: { id: 'u-1', displayName: 'Alice', isAnonymous: true },
        }),
        { status: 200 },
      ),
    );

    const active = await getActiveCloudSession();
    expect(active?.accessToken).toBe('fresh-at');
    expect(fetchMock.mock.calls[0][0]).toBe('/api/auth/refresh');
  });

  it('clears saved session when refresh returns 401', async () => {
    await saveCloudSession({
      accessToken: 'expired-at',
      refreshToken: 'bad-rt',
      expiresAt: Date.now() - 1000,
      profile: { id: 'u-1', displayName: 'Alice', isAnonymous: true },
    });

    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ error: 'Expired' }), { status: 401 }),
    );

    expect(await getActiveCloudSession()).toBeNull();
    expect(await loadCloudSession()).toBeNull();
  });

  it('fetches global leaderboard and online matches', async () => {
    fetchMock
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ enabled: true, entries: [{ rank: 1, displayName: 'Alice' }] }), {
          status: 200,
        }),
      )
      .mockResolvedValueOnce(
        new Response(JSON.stringify({ enabled: true, matches: [{ id: 'm-1', roomCode: 'W7WC' }] }), {
          status: 200,
        }),
      );

    const lb = await fetchGlobalLeaderboard(20);
    const matches = await fetchOnlineMatches(10);
    expect(lb.enabled).toBe(true);
    expect(matches.matches[0].roomCode).toBe('W7WC');
    expect(fetchMock.mock.calls[0][0]).toBe('/api/leaderboard?limit=20');
    expect(fetchMock.mock.calls[1][0]).toBe('/api/matches?limit=10');
  });

  it('uploads and downloads offline backups with bearer token', async () => {
    await saveCloudSession({
      accessToken: 'at-live',
      refreshToken: 'rt-live',
      expiresAt: Date.now() + 3600_000,
      profile: { id: 'u-1', displayName: 'Alice', isAnonymous: true },
    });

    fetchMock
      .mockResolvedValueOnce(new Response(JSON.stringify({ exists: true, updatedAt: '2026-12-20T00:00:00Z' }), { status: 200 }))
      .mockResolvedValueOnce(new Response(JSON.stringify({ exists: true, schemaVersion: 1, players: [] }), { status: 200 }));

    await uploadOfflineBackup({
      schemaVersion: 1,
      players: [{ id: 'p1', name: 'Alice' }],
      settings: { playerCount: 6, undercoverCount: 1, mrWhiteCount: 1, category: 'All' },
      rounds: [],
      usedWords: [],
    });
    const downloaded = await downloadOfflineBackup();

    expect(downloaded.exists).toBe(true);
    expect(fetchMock.mock.calls[0][1].method).toBe('PUT');
    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe('Bearer at-live');
    expect(fetchMock.mock.calls[1][1].headers.Authorization).toBe('Bearer at-live');
  });

  it('attaches bearer token when creating an online room', async () => {
    fetchMock.mockResolvedValueOnce(
      new Response(JSON.stringify({ roomCode: 'ABCD', playerId: 'p1', token: 't1', state: {} }), {
        status: 201,
      }),
    );

    await createRoom('Alice', undefined, 'cloud-jwt');
    expect(fetchMock.mock.calls[0][1].headers.Authorization).toBe('Bearer cloud-jwt');
  });
});
