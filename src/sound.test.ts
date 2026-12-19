import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

function createMemoryStorage() {
  const store = new Map<string, string>();
  return {
    getItem: vi.fn((key: string) => store.get(key) ?? null),
    setItem: vi.fn((key: string, value: string) => {
      store.set(key, value);
    }),
    removeItem: vi.fn((key: string) => {
      store.delete(key);
    }),
    clear: vi.fn(() => {
      store.clear();
    }),
    get length() {
      return store.size;
    },
    key: vi.fn((index: number) => Array.from(store.keys())[index] ?? null),
  };
}

describe('sound', () => {
  beforeEach(() => {
    vi.resetModules();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it('defaults isSoundEnabled() to true when storage is missing or empty', async () => {
    const soundMissing = await import('./sound.ts');
    expect(soundMissing.isSoundEnabled()).toBe(true);

    vi.resetModules();
    vi.stubGlobal('localStorage', createMemoryStorage());
    const soundEmpty = await import('./sound.ts');
    expect(soundEmpty.isSoundEnabled()).toBe(true);
  });

  it('persists and reads false for stored "0" or "false" and true otherwise', async () => {
    const storage = createMemoryStorage();
    vi.stubGlobal('localStorage', storage);
    const { isSoundEnabled, setSoundEnabled } = await import('./sound.ts');

    setSoundEnabled(false);
    expect(storage.setItem).toHaveBeenCalledWith('mrwhite.soundEnabled', '0');
    expect(isSoundEnabled()).toBe(false);

    setSoundEnabled(true);
    expect(storage.setItem).toHaveBeenCalledWith('mrwhite.soundEnabled', '1');
    expect(isSoundEnabled()).toBe(true);

    storage.setItem('mrwhite.soundEnabled', 'false');
    expect(isSoundEnabled()).toBe(false);

    storage.setItem('mrwhite.soundEnabled', 'true');
    expect(isSoundEnabled()).toBe(true);

    storage.setItem('mrwhite.soundEnabled', '0');
    expect(isSoundEnabled()).toBe(false);

    storage.clear();
    expect(isSoundEnabled()).toBe(true);
  });

  it('falls back to in-memory state when localStorage throws', async () => {
    const throwingStorage = {
      getItem: vi.fn(() => {
        throw new Error('blocked');
      }),
      setItem: vi.fn(() => {
        throw new Error('blocked');
      }),
      removeItem: vi.fn(),
      clear: vi.fn(),
      length: 0,
      key: vi.fn(() => null),
    };
    vi.stubGlobal('localStorage', throwingStorage);
    const { isSoundEnabled, setSoundEnabled } = await import('./sound.ts');

    expect(isSoundEnabled()).toBe(true);
    setSoundEnabled(false);
    expect(isSoundEnabled()).toBe(false);
    setSoundEnabled(true);
    expect(isSoundEnabled()).toBe(true);
  });

  it('safely no-ops all play* functions in Node without window/AudioContext', async () => {
    const sound = await import('./sound.ts');
    expect(() => sound.playTap()).not.toThrow();
    expect(() => sound.playFlip()).not.toThrow();
    expect(() => sound.playJoin()).not.toThrow();
    expect(() => sound.playVote()).not.toThrow();
    expect(() => sound.playEliminate()).not.toThrow();
    expect(() => sound.playWin()).not.toThrow();
    expect(() => sound.playKick()).not.toThrow();
  });

  it('handles setItem throwing when getItem still returns null', async () => {
    const partialStorage = {
      getItem: vi.fn(() => null),
      setItem: vi.fn(() => {
        throw new Error('quota exceeded');
      }),
      removeItem: vi.fn(),
      clear: vi.fn(),
      length: 0,
      key: vi.fn(() => null),
    };
    vi.stubGlobal('localStorage', partialStorage);
    const { isSoundEnabled, setSoundEnabled } = await import('./sound.ts');

    expect(isSoundEnabled()).toBe(true);
    setSoundEnabled(false);
    expect(isSoundEnabled()).toBe(false);
    setSoundEnabled(true);
    expect(isSoundEnabled()).toBe(true);
  });
});
