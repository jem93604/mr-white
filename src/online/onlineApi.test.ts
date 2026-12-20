import { afterEach, describe, expect, it, vi } from 'vitest';
import {
  ONLINE_BASE_URL,
  OnlineApiError,
  apiRequest,
  onlineUrl,
  parseApiErrorMessage,
  resolveOnlineBaseUrl,
  sendCommand,
} from './onlineApi';

afterEach(() => {
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

describe('resolveOnlineBaseUrl', () => {
  it('returns an empty string for undefined or blank values', () => {
    expect(resolveOnlineBaseUrl(undefined)).toBe('');
    expect(resolveOnlineBaseUrl('')).toBe('');
    expect(resolveOnlineBaseUrl('   ')).toBe('');
  });

  it('trims whitespace and strips trailing slashes', () => {
    expect(resolveOnlineBaseUrl('  https://example.test/  ')).toBe('https://example.test');
    expect(resolveOnlineBaseUrl('http://localhost:5080///')).toBe('http://localhost:5080');
  });

  it('keeps a normal URL untouched', () => {
    expect(resolveOnlineBaseUrl('https://example.test/api')).toBe('https://example.test/api');
  });
});

describe('onlineUrl', () => {
  it('prefixes a path with the resolved base URL', () => {
    expect(onlineUrl('/api/health')).toBe(`${ONLINE_BASE_URL}/api/health`);
  });
});

describe('parseApiErrorMessage', () => {
  it('uses a JSON error message when present', () => {
    expect(parseApiErrorMessage(429, '{"error":"Too many requests. Please wait a moment."}')).toBe(
      'Too many requests. Please wait a moment.',
    );
  });

  it('falls back to the status when the body is empty or malformed', () => {
    expect(parseApiErrorMessage(500, '')).toBe('Request failed (500).');
    expect(parseApiErrorMessage(500, 'not json')).toBe('Request failed (500).');
    expect(parseApiErrorMessage(500, '{"error":""}')).toBe('Request failed (500).');
  });

  it('uses a readable fallback for auth and missing rooms', () => {
    expect(parseApiErrorMessage(401, '')).toBe('Your session is no longer valid.');
    expect(parseApiErrorMessage(404, '')).toBe('Room not found.');
  });
});

describe('apiRequest', () => {
  it('sends the token, JSON content type, and body', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(
      apiRequest('POST', '/api/rooms/ABCD/vote', {
        token: 'secret',
        body: { targetId: 'player-2' },
      }),
    ).resolves.toBeUndefined();

    expect(fetchMock).toHaveBeenCalledWith(onlineUrl('/api/rooms/ABCD/vote'), {
      method: 'POST',
      headers: {
        'X-Player-Token': 'secret',
        'Content-Type': 'application/json',
      },
      body: JSON.stringify({ targetId: 'player-2' }),
    });
  });

  it('parses a successful JSON response', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ categories: ['Food'], allCategory: 'All' }), {
          status: 200,
        }),
      ),
    );

    await expect(apiRequest('GET', '/api/categories')).resolves.toEqual({
      categories: ['Food'],
      allCategory: 'All',
    });
  });

  it('turns a network failure into a friendly OnlineApiError', async () => {
    vi.stubGlobal('fetch', vi.fn().mockRejectedValue(new TypeError('Failed to fetch')));

    await expect(apiRequest('GET', '/api/categories')).rejects.toMatchObject({
      name: 'OnlineApiError',
      status: null,
      message: 'Could not reach the online server. Check your connection and try again.',
    });
  });

  it('turns a JSON error response into an OnlineApiError with its status', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(
        new Response(JSON.stringify({ error: 'Too many requests. Please wait a moment.' }), {
          status: 429,
        }),
      ),
    );

    await expect(apiRequest('POST', '/api/rooms')).rejects.toMatchObject({
      name: 'OnlineApiError',
      status: 429,
      message: 'Too many requests. Please wait a moment.',
    });
  });

  it('reports invalid JSON in a successful response', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn().mockResolvedValue(new Response('not json', { status: 200 })),
    );

    const error = await apiRequest('GET', '/api/categories').catch((caught: unknown) => caught);
    expect(error).toBeInstanceOf(OnlineApiError);
    expect(error).toMatchObject({
      message: 'Unexpected response from the server.',
      status: 200,
    });
  });
});

describe('sendCommand', () => {
  it('posts leave with the player token and no JSON body', async () => {
    const fetchMock = vi.fn().mockResolvedValue(new Response('{"ok":true}', { status: 200 }));
    vi.stubGlobal('fetch', fetchMock);

    await expect(sendCommand('W7WC', 'secret', 'leave')).resolves.toBeUndefined();

    expect(fetchMock).toHaveBeenCalledWith(onlineUrl('/api/rooms/W7WC/leave'), {
      method: 'POST',
      headers: {
        'X-Player-Token': 'secret',
      },
      body: undefined,
    });
  });
});
