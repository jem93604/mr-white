import { describe, it, expect } from 'vitest';
import { WORDS, CATEGORIES } from './words';
import type { WordPair } from './words';

const norm = (s: string) => s.trim().toLowerCase();

describe('word list', () => {
  it('has at least 100 pairs', () => {
    expect(WORDS.length).toBeGreaterThanOrEqual(100);
  });

  it('has a non-empty trimmed word in both slots of every pair', () => {
    for (const pair of WORDS) {
      expect(typeof pair.a).toBe('string');
      expect(typeof pair.b).toBe('string');
      expect(pair.a.trim().length).toBeGreaterThan(0);
      expect(pair.b.trim().length).toBeGreaterThan(0);
    }
  });

  it('has no pair where a and b are identical (case-insensitive, trimmed)', () => {
    for (const pair of WORDS) {
      expect(norm(pair.a)).not.toBe(norm(pair.b));
    }
  });

  it('has no duplicate words anywhere across all pairs (case-insensitive, trimmed)', () => {
    const seen = new Map<string, WordPair>();
    for (const pair of WORDS) {
      for (const word of [pair.a, pair.b]) {
        const key = norm(word);
        const previous = seen.get(key);
        expect(previous, `duplicate word "${word}" (also in ${previous?.category}: ${previous?.a}/${previous?.b})`).toBeUndefined();
        seen.set(key, pair);
      }
    }
    // 2 unique words per pair.
    expect(seen.size).toBe(WORDS.length * 2);
  });

  it('uses only known categories', () => {
    const known = new Set(CATEGORIES);
    for (const pair of WORDS) {
      expect(known.has(pair.category)).toBe(true);
    }
  });

  it('CATEGORIES exactly matches the distinct categories used by WORDS', () => {
    const distinct = Array.from(new Set(WORDS.map((p) => p.category)));
    expect([...CATEGORIES].sort()).toEqual([...distinct].sort());
    expect(new Set(CATEGORIES).size).toBe(CATEGORIES.length); // no duplicates
    for (const category of CATEGORIES) {
      expect(typeof category).toBe('string');
      expect(category.trim()).toBe(category);
      expect(category.length).toBeGreaterThan(0);
    }
  });

  it('every category has at least one pair', () => {
    for (const category of CATEGORIES) {
      expect(WORDS.some((p) => p.category === category)).toBe(true);
    }
  });

  it('every pair has a non-empty trimmed hint that does not reveal either word', () => {
    const escapeRegex = (s: string) => s.replace(/[.*+?^${}()|[\]\\]/g, '\\$&');
    for (const pair of WORDS) {
      expect(typeof pair.hint).toBe('string');
      expect(pair.hint.trim().length).toBeGreaterThan(0);
      expect(pair.hint.trim()).toBe(pair.hint);

      const loweredHint = norm(pair.hint);
      for (const word of [pair.a, pair.b]) {
        const pattern = new RegExp(`\\b${escapeRegex(norm(word))}\\b`, 'i');
        expect(pattern.test(loweredHint), `hint "${pair.hint}" leaks word "${word}"`).toBe(false);
      }
    }
  });
});
