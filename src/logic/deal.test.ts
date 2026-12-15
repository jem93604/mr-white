import { describe, it, expect } from 'vitest';
import {
  validateSettings,
  dealRound,
  chooseWordPair,
  pairKey,
  roleOf,
} from './deal';
import { ALL_CATEGORY, LIMITS } from './constants';
import { WORDS } from '../data/words';
import type { WordPair } from '../data/words';
import type { Role, Settings } from './types';

/** Deterministic PRNG (mulberry32) so randomness tests are reproducible. */
function mulberry32(seed: number): () => number {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

function settings(
  playerCount: number,
  undercoverCount: number,
  mrWhiteCount: number,
  category = ALL_CATEGORY,
): Settings {
  return { playerCount, undercoverCount, mrWhiteCount, category };
}

const PRESETS: Array<[number, number, number]> = [
  [3, 1, 0],
  [3, 0, 1],
  [5, 1, 1],
  [6, 1, 1],
  [7, 2, 1],
  [9, 3, 1],
  [11, 3, 2],
  [12, 3, 2],
];

const ids = (n: number) => Array.from({ length: n }, (_, i) => `player-${i + 1}`);

function countRoles(roles: Array<{ role: Role }>): Record<Role, number> {
  return roles.reduce(
    (acc, r) => {
      acc[r.role] += 1;
      return acc;
    },
    { civilian: 0, undercover: 0, mrwhite: 0 } as Record<Role, number>,
  );
}

describe('validateSettings', () => {
  it.each([
    ['too few players', settings(2, 1, 0)],
    ['too many players', settings(13, 1, 0)],
    ['non-integer players', settings(6.5, 1, 0)],
    ['undercover negative', settings(6, -1, 1)],
    ['undercover over limit', settings(6, 4, 1)],
    ['undercover non-integer', settings(6, 1.5, 1)],
    ['mr white negative', settings(6, 1, -1)],
    ['mr white over limit', settings(6, 1, 3)],
    ['mr white non-integer', settings(6, 1, 0.5)],
    ['no specials at all', settings(5, 0, 0)],
    ['civilians equal specials (4/1/1)', settings(4, 1, 1)],
    ['civilians fewer than specials (3/2/0)', settings(3, 2, 0)],
    ['civilians equal specials (6/2/1)', settings(6, 2, 1)],
    ['civilians equal specials (10/3/2)', settings(10, 3, 2)],
  ])('rejects %s', (_label, s) => {
    expect(validateSettings(s)).not.toBeNull();
    expect(typeof validateSettings(s)).toBe('string');
  });

  it.each([
    [3, 1, 0],
    [3, 0, 1],
    [5, 2, 0],
    [6, 1, 1],
    [11, 3, 2],
    [12, 3, 2],
    [12, 3, 1],
    [5, 0, 2],
  ])('accepts %i players / %i undercover / %i mr white', (p, u, m) => {
    expect(validateSettings(settings(p, u, m))).toBeNull();
  });

  it('enforces category validity only when a category list is supplied', () => {
    expect(validateSettings(settings(6, 1, 1, 'Food'), ['Food', 'Places'])).toBeNull();
    expect(validateSettings(settings(6, 1, 1, ALL_CATEGORY), ['Food', 'Places'])).toBeNull();
    expect(validateSettings(settings(6, 1, 1, 'Nope'), ['Food', 'Places'])).not.toBeNull();
    // Without a list, any category is accepted.
    expect(validateSettings(settings(6, 1, 1, 'Nope'))).toBeNull();
  });

  it('never accepts a valid-looking setting where civilians do not outnumber specials', () => {
    for (const [p, u, m] of PRESETS) {
      expect(u + m).toBeGreaterThanOrEqual(LIMITS.minSpecial);
      expect(p - (u + m)).toBeGreaterThan(u + m);
      expect(validateSettings(settings(p, u, m))).toBeNull();
    }
  });
});

describe('dealRound — role distribution', () => {
  it('deals exactly the requested role counts over 500 seeded runs per preset', () => {
    const rng = mulberry32(0xc0ffee);
    const all = ids(12);
    for (const [p, u, m] of PRESETS) {
      for (let run = 0; run < 500; run++) {
        const s = settings(p, u, m);
        const deal = dealRound(all.slice(0, p), s, WORDS, [], rng);

        expect(deal.roles).toHaveLength(p);
        expect(deal.playerIds).toHaveLength(p);
        expect(new Set(deal.playerIds).size).toBe(p);
        expect(new Set(deal.roles.map((r) => r.playerId))).toEqual(new Set(deal.playerIds));

        const counts = countRoles(deal.roles);
        expect(counts.undercover).toBe(u);
        expect(counts.mrwhite).toBe(m);
        expect(counts.civilian).toBe(p - u - m);
        // Limits are never exceeded by a valid deal.
        expect(counts.undercover).toBeLessThanOrEqual(LIMITS.maxUndercover);
        expect(counts.mrwhite).toBeLessThanOrEqual(LIMITS.maxMrWhite);
        expect(counts.civilian).toBeGreaterThan(counts.undercover + counts.mrwhite);
      }
    }
  });

  it('also works with real Math.random across all presets', () => {
    const all = ids(12);
    for (const [p, u, m] of PRESETS) {
      for (let run = 0; run < 500; run++) {
        const deal = dealRound(all.slice(0, p), settings(p, u, m), WORDS, []);
        const counts = countRoles(deal.roles);
        expect(counts.undercover).toBe(u);
        expect(counts.mrwhite).toBe(m);
        expect(counts.civilian).toBe(p - u - m);
        expect(new Set(deal.roles.map((r) => r.playerId)).size).toBe(p);
      }
    }
  });

  it('only assigns roles to the first N unique ids, excluding extras and duplicates', () => {
    const rng = mulberry32(7);
    const deal = dealRound(['a', 'b', 'a', 'c', 'd', 'e'], settings(3, 1, 0), WORDS, [], rng);
    expect(deal.playerIds).toEqual(['a', 'b', 'c']);
    expect(new Set(deal.roles.map((r) => r.playerId))).toEqual(new Set(['a', 'b', 'c']));
    for (const extra of ['d', 'e']) {
      expect(roleOf(deal, extra)).toBeUndefined();
    }
    for (const active of deal.playerIds) {
      expect(roleOf(deal, active)).toBeDefined();
    }
  });

  it('throws when there are fewer unique players than playerCount', () => {
    expect(() => dealRound(['a', 'b'], settings(3, 1, 0), WORDS)).toThrow(/Not enough players/);
    expect(() => dealRound(['a', 'b', 'b'], settings(3, 1, 0), WORDS)).toThrow(/Not enough players/);
  });

  it('throws on invalid settings instead of dealing', () => {
    for (const s of [
      settings(2, 1, 0),
      settings(13, 1, 0),
      settings(6, 4, 0),
      settings(6, 0, 3),
      settings(5, 0, 0),
      settings(4, 1, 1),
      settings(3, 2, 0),
      settings(6, 2, 1),
      settings(10, 3, 2),
    ]) {
      expect(() => dealRound(ids(12), s, WORDS)).toThrow();
    }
  });
});

describe('dealRound — starter', () => {
  it('is always an active player and never Mr. White over many runs', () => {
    const rng = mulberry32(1234);
    const all = ids(12);
    let sawUndercoverStarter = false;
    let sawCivilianStarter = false;
    for (const [p, u, m] of PRESETS) {
      if (m === 0) continue;
      for (let run = 0; run < 500; run++) {
        const deal = dealRound(all.slice(0, p), settings(p, u, m), WORDS, [], rng);
        expect(deal.playerIds).toContain(deal.starterId);
        expect(roleOf(deal, deal.starterId)).not.toBe('mrwhite');
        expect(roleOf(deal, deal.starterId)).toBeDefined();
        const role = roleOf(deal, deal.starterId);
        if (role === 'undercover') sawUndercoverStarter = true;
        if (role === 'civilian') sawCivilianStarter = true;
      }
    }
    // Both civilian and undercover starters are possible, not a fixed side.
    expect(sawUndercoverStarter).toBe(true);
    expect(sawCivilianStarter).toBe(true);
  });
});

describe('dealRound — words', () => {
  it('always gives differing civilian / undercover words from a real pair', () => {
    const rng = mulberry32(99);
    const pairLookup = new Map<string, WordPair>();
    for (const pair of WORDS) pairLookup.set(`${pair.a}\u0000${pair.b}`, pair);

    let orientationA = 0;
    let orientationB = 0;

    for (const category of [ALL_CATEGORY, 'Food', 'Animals']) {
      for (let run = 0; run < 300; run++) {
        const deal = dealRound(ids(6), settings(6, 1, 1, category), WORDS, [], rng);
        expect(deal.civilianWord).not.toBe(deal.undercoverWord);
        expect(deal.civilianWord.trim()).not.toBe('');
        expect(deal.undercoverWord.trim()).not.toBe('');

        const pair =
          pairLookup.get(`${deal.civilianWord}\u0000${deal.undercoverWord}`) ??
          pairLookup.get(`${deal.undercoverWord}\u0000${deal.civilianWord}`);
        expect(pair).toBeDefined();
        expect(deal.pairKey).toBe(pairKey(pair!));

        if (category !== ALL_CATEGORY) {
          expect(deal.category).toBe(category);
          expect(pair!.category).toBe(category);
        } else {
          expect(deal.category).toBe(pair!.category);
        }

        if (deal.civilianWord === pair!.a) orientationA += 1;
        if (deal.civilianWord === pair!.b) orientationB += 1;
      }
    }
    // Both a→civilian and b→civilian occur across runs.
    expect(orientationA).toBeGreaterThan(0);
    expect(orientationB).toBeGreaterThan(0);
  });
});

describe('chooseWordPair — no repeats until the pool is exhausted', () => {
  const pool: WordPair[] = [
    { category: 'X', a: 'a1', b: 'b1' },
    { category: 'X', a: 'a2', b: 'b2' },
    { category: 'X', a: 'a3', b: 'b3' },
    { category: 'Y', a: 'a4', b: 'b4' },
  ];

  it('uses every pair in the category before repeating, then cycles', () => {
    const rng = mulberry32(42);
    const picks: string[] = [];
    let used: string[] = [];
    for (let i = 0; i < 12; i++) {
      const choice = chooseWordPair(pool, 'X', used, rng);
      picks.push(choice.pairKey);
      used = choice.usedKeys;
      // Never grows unbounded: at most the whole word list.
      expect(used.length).toBeLessThanOrEqual(pool.length);
    }
    // Every group of 3 consecutive picks is a complete permutation of X's 3 pairs.
    for (let cycle = 0; cycle < 4; cycle++) {
      const slice = picks.slice(cycle * 3, cycle * 3 + 3);
      expect(new Set(slice).size).toBe(3);
      expect(new Set(slice)).toEqual(new Set(['X::a1::b1', 'X::a2::b2', 'X::a3::b3']));
    }
  });

  it('respects the category filter (including when other categories are unused)', () => {
    const rng = mulberry32(5);
    let used: string[] = [];
    for (let i = 0; i < 20; i++) {
      const choice = chooseWordPair(pool, 'Y', used, rng);
      expect(choice.pair.category).toBe('Y');
      expect(choice.pairKey).toBe('Y::a4::b4');
      used = choice.usedKeys;
    }
  });

  it('does not leak used keys from categories that are not in allPairs', () => {
    const rng = mulberry32(11);
    // "Ghost" keys must be dropped from the returned list.
    const choice = chooseWordPair(pool, 'X', ['Ghost::a::b'], rng);
    expect(choice.usedKeys).not.toContain('Ghost::a::b');
    expect(choice.usedKeys).toHaveLength(1);
  });

  it('throws when a category has no pairs', () => {
    expect(() => chooseWordPair(pool, 'Nope', [], mulberry32(1))).toThrow(/No word pairs/);
  });

  it('ignores pairs whose a and b are identical', () => {
    const rng = mulberry32(3);
    const withBad: WordPair[] = [
      { category: 'Z', a: 'same', b: ' SAME ' },
      { category: 'Z', a: 'x', b: 'y' },
    ];
    for (let i = 0; i < 30; i++) {
      const choice = chooseWordPair(withBad, 'Z', [], rng);
      expect(choice.pairKey).toBe('Z::x::y');
    }
    // A category made up only of identical-word pairs is not playable.
    expect(() => chooseWordPair([{ category: 'Z', a: 'same', b: 'same' }], 'Z', [], rng)).toThrow();
  });

  it('produces the documented pairKey format', () => {
    expect(pairKey({ category: 'Food', a: 'coffee', b: 'tea' })).toBe('Food::coffee::tea');
  });

  it('injected rng fully controls selection', () => {
    // rng always 0 -> first available pair, civilian is A (since 0 < 0.5).
    const zero = () => 0;
    const choice = chooseWordPair(pool, 'X', [], zero);
    expect(choice.pairKey).toBe('X::a1::b1');
    expect(choice.civilianWord).toBe('a1');
    expect(choice.undercoverWord).toBe('b1');

    // rng approaching 1 -> last available pair and b as the civilian word.
    const almostOne = () => 0.999999;
    const last = chooseWordPair(pool, 'X', [], almostOne);
    expect(last.pairKey).toBe('X::a3::b3');
    expect(last.civilianWord).toBe('b3');
    expect(last.undercoverWord).toBe('a3');
  });
});
