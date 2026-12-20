import { describe, expect, it } from 'vitest';
import {
  applyLocalBulkAdd,
  computeWordStats,
  exportWordsAsCsv,
  exportWordsAsJson,
  filterAndSortWords,
  parseBulkInput,
  seedLocalWords,
  validateWordInput,
} from './wordCatalog';
import { WORDS } from '../data/words';
import { ALL_CATEGORY } from '../logic/constants';

describe('admin wordCatalog', () => {
  it('seeds built-in words matching WORDS length', () => {
    const seeded = seedLocalWords('2026-01-01T00:00:00.000Z');
    expect(seeded).toHaveLength(WORDS.length);
    expect(seeded.every((w) => w.isBuiltin && w.isActive)).toBe(true);
  });

  it('rejects empty, identical, reserved category, and duplicate words', () => {
    const existing = seedLocalWords();
    expect(validateWordInput({ category: '', a: 'x', b: 'y' }, existing).ok).toBe(false);
    expect(validateWordInput({ category: ALL_CATEGORY, a: 'zephyr', b: 'breeze' }, existing).ok).toBe(false);
    expect(validateWordInput({ category: 'Space', a: 'Star', b: ' star ' }, existing).ok).toBe(false);
    expect(validateWordInput({ category: 'Drinks', a: 'COFFEE', b: 'espresso' }, existing).ok).toBe(false);
    expect(validateWordInput({ category: 'Space', a: 'comet', b: 'asteroid' }, existing).ok).toBe(true);
  });

  it('computes stats and filters by search, category, and status', () => {
    const seeded = seedLocalWords();
    const { items } = applyLocalBulkAdd(seeded, [
      { category: 'SciFi', a: 'lightsaber', b: 'phaser' },
    ]);
    items[0] = { ...items[0], isActive: false };

    const stats = computeWordStats(items);
    expect(stats.totalPairs).toBe(WORDS.length + 1);
    expect(stats.activePairs).toBe(WORDS.length);
    expect(stats.inactivePairs).toBe(1);
    expect(stats.customPairs).toBe(1);

    const custom = filterAndSortWords(items, {
      search: 'laser',
      category: ALL_CATEGORY,
      status: 'custom',
      sortBy: 'category',
      sortDir: 'asc',
    });
    expect(custom).toHaveLength(0);

    const sciFi = filterAndSortWords(items, {
      search: 'phaser',
      category: 'SciFi',
      status: 'active',
      sortBy: 'a',
      sortDir: 'asc',
    });
    expect(sciFi).toHaveLength(1);
    expect(sciFi[0].a).toBe('lightsaber');
  });

  it('parses CSV and JSON bulk inputs and catches intra-batch duplicates', () => {
    const existing = seedLocalWords();
    const csv = `category,wordA,wordB\nSpace, comet, asteroid\nSpace, comet, meteor\nMovies, director, producer`;
    const parsedCsv = parseBulkInput(csv, existing);
    expect(parsedCsv).toHaveLength(3);
    expect(parsedCsv[0].error).toBeUndefined();
    expect(parsedCsv[1].error).toMatch(/already used/i);
    expect(parsedCsv[2].error).toBeUndefined();

    const json = JSON.stringify([
      { category: 'Space', a: 'galaxy', b: 'nebula' },
      { category: 'Space', a: 'coffee', b: 'latte' },
    ]);
    const parsedJson = parseBulkInput(json, existing);
    expect(parsedJson).toHaveLength(2);
    expect(parsedJson[0].error).toBeUndefined();
    expect(parsedJson[1].error).toMatch(/already used/i);
  });

  it('exports valid CSV and JSON payloads', () => {
    const sample = seedLocalWords().slice(0, 2);
    const json = JSON.parse(exportWordsAsJson(sample)) as Array<{ category: string; a: string; b: string }>;
    expect(json).toHaveLength(2);
    expect(json[0].a).toBe(sample[0].a);

    const csv = exportWordsAsCsv(sample);
    expect(csv.split('\n')).toHaveLength(3);
    expect(csv).toContain('category,wordA,wordB,status,source');
  });
});
