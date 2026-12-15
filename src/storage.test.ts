import { describe, it, expect, beforeEach, vi } from 'vitest';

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

import { get, set, remove } from './storage';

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

describe('get', () => {
  it('reads and parses a stored JSON value', async () => {
    h.store.set('k', JSON.stringify({ a: 1 }));
    await expect(get('k', null)).resolves.toEqual({ a: 1 });
  });

  it('returns the fallback for a missing key', async () => {
    const fallback = { fallback: true };
    await expect(get('missing', fallback)).resolves.toBe(fallback);
  });

  it('returns the fallback when the plugin returns null/undefined value', async () => {
    await expect(get('k', 'fb')).resolves.toBe('fb');
    h.get.mockResolvedValueOnce({ value: undefined });
    await expect(get('k', 'fb')).resolves.toBe('fb');
    h.get.mockResolvedValueOnce({ value: null });
    await expect(get('k', 'fb')).resolves.toBe('fb');
  });

  it('returns the fallback for corrupt JSON instead of throwing', async () => {
    for (const bad of ['{not json', '', '{"a":', 'undefined']) {
      h.store.set('k', bad);
      await expect(get('k', 'fb')).resolves.toBe('fb');
    }
  });

  it('returns the fallback when the stored JSON parses to null', async () => {
    h.store.set('k', 'null');
    await expect(get('k', 'fb')).resolves.toBe('fb');
  });

  it('returns the fallback when the plugin rejects', async () => {
    h.get.mockRejectedValueOnce(new Error('native failure'));
    await expect(get('k', 'fb')).resolves.toBe('fb');
  });

  it('passes the key through to the plugin', async () => {
    await get('my-key', null);
    expect(h.get).toHaveBeenCalledWith({ key: 'my-key' });
  });
});

describe('set', () => {
  it('writes JSON and returns true', async () => {
    const value = { a: 1, b: ['x'] };
    await expect(set('k', value)).resolves.toBe(true);
    expect(h.store.get('k')).toBe(JSON.stringify(value));
    expect(h.set).toHaveBeenCalledWith({ key: 'k', value: JSON.stringify(value) });
  });

  it('round-trips through get', async () => {
    const value = { nested: { ok: true }, list: [1, 2, 3] };
    await set('k', value);
    await expect(get('k', null)).resolves.toEqual(value);
  });

  it('returns false when the plugin rejects', async () => {
    h.set.mockRejectedValueOnce(new Error('quota exceeded'));
    await expect(set('k', { a: 1 })).resolves.toBe(false);
  });

  it('returns false when the value cannot be serialized to JSON', async () => {
    await expect(set('k', undefined)).resolves.toBe(false);
    // undefined never reaches the plugin.
    expect(h.set).not.toHaveBeenCalled();
    expect(h.store.has('k')).toBe(false);
  });

  it('returns false rather than throwing on circular values', async () => {
    const circular: Record<string, unknown> = {};
    circular.self = circular;
    await expect(set('k', circular)).resolves.toBe(false);
    expect(h.set).not.toHaveBeenCalled();
  });
});

describe('remove', () => {
  it('removes the key and returns true', async () => {
    h.store.set('k', '"value"');
    await expect(remove('k')).resolves.toBe(true);
    expect(h.store.has('k')).toBe(false);
    expect(h.remove).toHaveBeenCalledWith({ key: 'k' });
  });

  it('returns false when the plugin rejects', async () => {
    h.remove.mockRejectedValueOnce(new Error('nope'));
    await expect(remove('k')).resolves.toBe(false);
  });
});
