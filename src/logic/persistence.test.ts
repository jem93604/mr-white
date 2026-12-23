import { describe, it, expect, beforeEach, vi } from 'vitest';

/**
 * The wrapper under test (src/storage.ts) is backed by @capacitor/preferences.
 * Replace the plugin with an in-memory Map that stores JSON strings exactly
 * like the real plugin does, so persistence exercises the full stack.
 */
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
  STORAGE_KEYS,
  SCHEMA_VERSION,
  sanitizePlayers,
  sanitizeSettings,
  sanitizeRound,
  sanitizeRounds,
  sanitizeUsedWords,
  loadPlayers,
  savePlayers,
  loadSettings,
  saveSettings,
  loadRounds,
  saveRounds,
  loadUsedWords,
  saveUsedWords,
  clearScores,
} from './persistence';
import { DEFAULT_SETTINGS, ALL_CATEGORY } from './constants';
import { defaultRoster } from './players';
import type { Player, Round, Settings } from './types';

function envelope(data: unknown, schemaVersion = SCHEMA_VERSION) {
  return { schemaVersion, data };
}

function put(key: string, value: unknown, schemaVersion = SCHEMA_VERSION) {
  h.store.set(key, typeof value === 'string' ? value : JSON.stringify(envelope(value, schemaVersion)));
}

const validRound: Round = {
  id: 'round-1',
  timestamp: '2026-01-01T12:00:00.000Z',
  civilianWord: 'coffee',
  undercoverWord: 'tea',
  outcome: 'civilians',
  entries: [
    { playerId: 'p1', role: 'civilian', points: 2 },
    { playerId: 'p2', role: 'undercover', points: 0 },
    { playerId: 'p3', role: 'mrwhite', points: 0 },
  ],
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

describe('round trip: save then load', () => {
  it('round-trips rounds exactly, including settings-independent fields', async () => {
    expect(await saveRounds([validRound])).toBe(true);
    expect(await loadRounds()).toEqual([validRound]);
  });

  it('round-trips the roster exactly', async () => {
    const players: Player[] = [
      { id: 'alpha', name: 'Ada' },
      { id: 'beta', name: 'Bela' },
      { id: 'gamma', name: 'Chandra' },
    ];
    expect(await savePlayers(players)).toBe(true);
    expect(await loadPlayers()).toEqual(players);
  });

  it('round-trips settings exactly', async () => {
    const settings: Settings = {
      playerCount: 8,
      undercoverCount: 2,
      mrWhiteCount: 1,
      category: 'Food',
      mrWhiteHints: true,
    };
    expect(await saveSettings(settings)).toBe(true);
    expect(await loadSettings()).toEqual(settings);
  });

  it('round-trips used word keys exactly, de-duplicating on load', async () => {
    const keys = ['Food::coffee::tea', 'Animals::lion::tiger'];
    expect(await saveUsedWords(keys)).toBe(true);
    expect(await loadUsedWords()).toEqual(keys);

    expect(await saveUsedWords([...keys, keys[0]])).toBe(true);
    expect(await loadUsedWords()).toEqual(keys);
  });

  it('stores each item under its own key in a schema envelope', async () => {
    await savePlayers([{ id: 'x', name: 'Xena' }]);
    const raw = h.store.get(STORAGE_KEYS.players)!;
    const parsed = JSON.parse(raw);
    expect(parsed.schemaVersion).toBe(SCHEMA_VERSION);
    expect(parsed.data).toEqual([{ id: 'x', name: 'Xena' }]);
  });
});

describe('corrupt / missing data never throws and falls back to defaults', () => {
  const corruptValues = ['{not json', 'null', '{"schemaVersion":1,"data":[', '', '{"schemaVersion":1,"data":{"bad":true}}'];

  it('players fall back to the default roster', async () => {
    for (const value of corruptValues) {
      h.store.set(STORAGE_KEYS.players, value);
      await expect(loadPlayers()).resolves.toEqual(defaultRoster());
    }
  });

  it('settings fall back to valid defaults', async () => {
    for (const value of corruptValues) {
      h.store.set(STORAGE_KEYS.settings, value);
      const settings = await loadSettings();
      expect(settings).toEqual(DEFAULT_SETTINGS);
    }
  });

  it('rounds fall back to an empty array', async () => {
    for (const value of corruptValues) {
      h.store.set(STORAGE_KEYS.rounds, value);
      await expect(loadRounds()).resolves.toEqual([]);
    }
  });

  it('used words fall back to an empty array', async () => {
    for (const value of corruptValues) {
      h.store.set(STORAGE_KEYS.usedWords, value);
      await expect(loadUsedWords()).resolves.toEqual([]);
    }
  });

  it('missing keys load clean defaults', async () => {
    expect(await loadPlayers()).toEqual(defaultRoster());
    expect(await loadSettings()).toEqual(DEFAULT_SETTINGS);
    expect(await loadRounds()).toEqual([]);
    expect(await loadUsedWords()).toEqual([]);
  });

  it('rejects a wrong (future or past) schemaVersion', async () => {
    put(STORAGE_KEYS.players, [{ id: 'x', name: 'Xena' }], SCHEMA_VERSION + 1);
    put(STORAGE_KEYS.settings, { playerCount: 9, undercoverCount: 2, mrWhiteCount: 1, category: 'Food' }, SCHEMA_VERSION + 1);
    put(STORAGE_KEYS.rounds, [validRound], SCHEMA_VERSION + 1);
    put(STORAGE_KEYS.usedWords, ['Food::coffee::tea'], SCHEMA_VERSION + 1);

    expect(await loadPlayers()).toEqual(defaultRoster());
    expect(await loadSettings()).toEqual(DEFAULT_SETTINGS);
    expect(await loadRounds()).toEqual([]);
    expect(await loadUsedWords()).toEqual([]);

    put(STORAGE_KEYS.players, [{ id: 'x', name: 'Xena' }], 0);
    expect(await loadPlayers()).toEqual(defaultRoster());
  });
});

describe('sanitizePlayers', () => {
  it('drops invalid, duplicate and malformed entries', () => {
    const raw = envelope([
      { id: 'p1', name: 'Ada' },
      { id: 'p1', name: 'Duplicate Id' },
      { id: 'p2', name: 'ada' }, // duplicate name, case-insensitive
      { id: '', name: 'No Id' },
      { id: 'p3', name: 42 },
      { id: 'p4' },
      null,
      'nope',
      [1, 2],
      { id: 'p5', name: '  Bela   B  ' }, // normalized
    ]);
    expect(sanitizePlayers(raw)).toEqual([
      { id: 'p1', name: 'Ada' },
      { id: 'p5', name: 'Bela B' },
    ]);
  });

  it('caps at 12 players', () => {
    const many = Array.from({ length: 20 }, (_, i) => ({ id: `id${i}`, name: `Name ${i}` }));
    expect(sanitizePlayers(envelope(many))).toHaveLength(12);
  });

  it('truncates over-long names to 20 characters', () => {
    const result = sanitizePlayers(envelope([{ id: 'p1', name: 'a'.repeat(30) }]));
    expect(result).toEqual([{ id: 'p1', name: 'a'.repeat(20) }]);
  });

  it('returns the default roster when nothing valid survives', () => {
    expect(sanitizePlayers(envelope([]))).toEqual(defaultRoster());
    expect(sanitizePlayers(envelope([{ nope: true }]))).toEqual(defaultRoster());
    expect(sanitizePlayers(null)).toEqual(defaultRoster());
  });

  it('trims ids', () => {
    expect(sanitizePlayers(envelope([{ id: '  p9  ', name: 'Nine' }]))).toEqual([{ id: 'p9', name: 'Nine' }]);
  });
});

describe('sanitizeSettings', () => {
  it('repairs an invalid stored combination while keeping a valid category', () => {
    const raw = envelope({ playerCount: 20, undercoverCount: 2, mrWhiteCount: 2, category: 'Food' });
    expect(sanitizeSettings(raw)).toEqual({ ...DEFAULT_SETTINGS, category: 'Food' });
  });

  it('repairs an invalid category while keeping valid counts', () => {
    const raw = envelope({ playerCount: 8, undercoverCount: 2, mrWhiteCount: 1, category: 'Bogus' });
    expect(sanitizeSettings(raw)).toEqual({
      playerCount: 8,
      undercoverCount: 2,
      mrWhiteCount: 1,
      category: ALL_CATEGORY,
      mrWhiteHints: false,
    });
  });

  it('defaults mrWhiteHints to false when missing or non-boolean', () => {
    expect(
      sanitizeSettings(envelope({ playerCount: 6, undercoverCount: 1, mrWhiteCount: 1, category: 'Food' })).mrWhiteHints,
    ).toBe(false);
    expect(
      sanitizeSettings(
        envelope({ playerCount: 6, undercoverCount: 1, mrWhiteCount: 1, category: 'Food', mrWhiteHints: 'yes' }),
      ).mrWhiteHints,
    ).toBe(false);
    expect(
      sanitizeSettings(
        envelope({ playerCount: 6, undercoverCount: 1, mrWhiteCount: 1, category: 'Food', mrWhiteHints: true }),
      ).mrWhiteHints,
    ).toBe(true);
  });

  it('replaces non-numeric fields with defaults', () => {
    const raw = envelope({ playerCount: '8', undercoverCount: null, mrWhiteCount: undefined, category: 'Places' });
    expect(sanitizeSettings(raw)).toEqual({ ...DEFAULT_SETTINGS, category: 'Places' });
  });

  it('accepts a valid stored combination unchanged', () => {
    const settings: Settings = { playerCount: 11, undercoverCount: 3, mrWhiteCount: 2, category: 'Jobs', mrWhiteHints: false };
    expect(sanitizeSettings(envelope(settings))).toEqual(settings);
  });

  it('falls back to DEFAULT_SETTINGS with ALL_CATEGORY for non-object data', () => {
    expect(sanitizeSettings(envelope('nope'))).toEqual(DEFAULT_SETTINGS);
    expect(sanitizeSettings(null)).toEqual(DEFAULT_SETTINGS);
  });
});

describe('sanitizeRounds / sanitizeRound', () => {
  it('accepts a fully valid round', () => {
    expect(sanitizeRound(validRound)).toEqual(validRound);
  });

  it.each([
    ['missing id', { ...validRound, id: '' }],
    ['missing timestamp', { ...validRound, timestamp: undefined }],
    ['bad timestamp', { ...validRound, timestamp: 'not-a-date' }],
    ['empty civilian word', { ...validRound, civilianWord: '  ' }],
    ['empty undercover word', { ...validRound, undercoverWord: '' }],
    ['unknown outcome', { ...validRound, outcome: 'draw' }],
    ['missing entries', { ...validRound, entries: undefined }],
    ['empty entries', { ...validRound, entries: [] }],
    ['all entries invalid', { ...validRound, entries: [{ playerId: 'x', role: 'wizard', points: 2 }] }],
    ['not a record', 'round'],
  ])('rejects a round with %s', (_label, bad) => {
    expect(sanitizeRound(bad)).toBeNull();
  });

  it('filters invalid entries within an otherwise valid round', () => {
    const round = sanitizeRound({
      ...validRound,
      entries: [
        { playerId: 'p1', role: 'civilian', points: 2 },
        { playerId: 'p1', role: 'undercover', points: 4 }, // duplicate player
        { playerId: '', role: 'civilian', points: 2 }, // no id
        { playerId: 'p2', role: 'wizard', points: 2 }, // bad role
        { playerId: 'p3', role: 'civilian', points: -3 }, // negative points
        { playerId: 'p4', role: 'civilian', points: Number.NaN },
        { playerId: 'p5', role: 'mrwhite', points: 5.6 }, // rounded
        'junk',
      ],
    })!;
    expect(round.entries).toEqual([
      { playerId: 'p1', role: 'civilian', points: 2 },
      { playerId: 'p5', role: 'mrwhite', points: 6 },
    ]);
  });

  it('drops invalid rounds, keeps valid ones, and de-duplicates ids', () => {
    const duplicate = { ...validRound, timestamp: '2026-01-02T00:00:00.000Z' };
    const invalid = { ...validRound, id: 'bad', outcome: 'nope' };
    const rounds = sanitizeRounds(envelope([validRound, invalid, duplicate, 'junk', null]));
    expect(rounds.map((r) => r.id)).toEqual(['round-1']);
  });

  it('returns [] for a non-array payload', () => {
    expect(sanitizeRounds(envelope({ not: 'an array' }))).toEqual([]);
    expect(sanitizeRounds(null)).toEqual([]);
  });

  it('loaders drop invalid/partial rounds stored on disk', async () => {
    const partial = {
      ...validRound,
      id: 'partial',
      entries: [
        { playerId: 'p1', role: 'civilian', points: 2 },
        { playerId: 'p2', role: 'bogus', points: 2 },
      ],
    };
    h.store.set(STORAGE_KEYS.rounds, JSON.stringify(envelope([validRound, partial, { id: 'broken' }])));
    const loaded = await loadRounds();
    expect(loaded.map((r) => r.id)).toEqual(['round-1', 'partial']);
    expect(loaded[1].entries).toEqual([{ playerId: 'p1', role: 'civilian', points: 2 }]);
  });
});

describe('sanitizeUsedWords', () => {
  it('drops non-strings and empty strings and de-duplicates', () => {
    const raw = envelope(['a', 'a', '', 1, null, 'b', 'b']);
    expect(sanitizeUsedWords(raw)).toEqual(['a', 'b']);
  });

  it('returns [] for a non-array payload', () => {
    expect(sanitizeUsedWords(envelope('nope'))).toEqual([]);
    expect(sanitizeUsedWords(null)).toEqual([]);
  });
});

describe('clearScores', () => {
  it('empties rounds and used words but keeps the roster and settings untouched', async () => {
    const players: Player[] = [
      { id: 'p1', name: 'Ada' },
      { id: 'p2', name: 'Bela' },
    ];
    const settings: Settings = { playerCount: 6, undercoverCount: 1, mrWhiteCount: 1, category: 'Nature', mrWhiteHints: true };

    await savePlayers(players);
    await saveSettings(settings);
    await saveRounds([validRound]);
    await saveUsedWords(['Nature::rain::storm']);

    const playersRawBefore = h.store.get(STORAGE_KEYS.players);
    const settingsRawBefore = h.store.get(STORAGE_KEYS.settings);

    await expect(clearScores()).resolves.toBe(true);

    expect(await loadRounds()).toEqual([]);
    expect(await loadUsedWords()).toEqual([]);
    // Roster and settings keys are byte-for-byte untouched.
    expect(h.store.get(STORAGE_KEYS.players)).toBe(playersRawBefore);
    expect(h.store.get(STORAGE_KEYS.settings)).toBe(settingsRawBefore);
    expect(await loadPlayers()).toEqual(players);
    expect(await loadSettings()).toEqual(settings);
  });

  it('works when scores were never saved', async () => {
    await expect(clearScores()).resolves.toBe(true);
    expect(await loadRounds()).toEqual([]);
    expect(await loadUsedWords()).toEqual([]);
  });
});
