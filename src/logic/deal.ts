import type { Role, RoleAssignment, Settings } from './types';
import type { WordPair } from '../data/words';
import { ALL_CATEGORY, LIMITS } from './constants';

/** Stable identifier for a word pair, used to avoid repeats. */
export function pairKey(pair: WordPair): string {
  return `${pair.category}::${pair.a}::${pair.b}`;
}

/**
 * Returns null when the settings are playable, otherwise a short message
 * explaining what to fix.
 */
export function validateSettings(settings: Settings, validCategories?: string[]): string | null {
  const { playerCount, undercoverCount, mrWhiteCount, category } = settings;
  if (!Number.isInteger(playerCount) || playerCount < LIMITS.minPlayers || playerCount > LIMITS.maxPlayers) {
    return `Pick between ${LIMITS.minPlayers} and ${LIMITS.maxPlayers} players.`;
  }
  if (!Number.isInteger(undercoverCount) || undercoverCount < 0 || undercoverCount > LIMITS.maxUndercover) {
    return `Undercover can be 0 to ${LIMITS.maxUndercover}.`;
  }
  if (!Number.isInteger(mrWhiteCount) || mrWhiteCount < 0 || mrWhiteCount > LIMITS.maxMrWhite) {
    return `Mr. White can be 0 to ${LIMITS.maxMrWhite}.`;
  }
  if (undercoverCount + mrWhiteCount < LIMITS.minSpecial) {
    return 'Add at least one Undercover or Mr. White.';
  }
  const specials = undercoverCount + mrWhiteCount;
  const civilians = playerCount - specials;
  if (civilians <= specials) {
    return 'Civilians must outnumber Undercover + Mr. White.';
  }
  if (validCategories && category !== ALL_CATEGORY && !validCategories.includes(category)) {
    return 'Pick a word category.';
  }
  return null;
}

/** Uniform random integer in [0, n) using the injected rng. */
function randomIndex(n: number, rng: () => number): number {
  return Math.min(n - 1, Math.max(0, Math.floor(rng() * n)));
}

function shuffle<T>(items: T[], rng: () => number): T[] {
  const arr = [...items];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = randomIndex(i + 1, rng);
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

export interface WordChoice {
  pair: WordPair;
  civilianWord: string;
  undercoverWord: string;
  pairKey: string;
  /** The used-pair list after this pick. */
  usedKeys: string[];
}

/**
 * Pick a word pair from the chosen category, never repeating a pair until every
 * pair in that category has been used. At deal time one of a/b becomes the
 * Civilian word at random; the other becomes the Undercover word.
 */
export function chooseWordPair(
  allPairs: WordPair[],
  category: string,
  usedKeys: string[],
  rng: () => number = Math.random,
): WordChoice {
  const pool = category === ALL_CATEGORY ? allPairs : allPairs.filter((p) => p.category === category);
  const validPool = pool.filter((p) => p.a.trim().toLowerCase() !== p.b.trim().toLowerCase());
  if (validPool.length === 0) {
    throw new Error(`No word pairs available for category "${category}".`);
  }

  const used = new Set(usedKeys);
  const poolKeys = validPool.map(pairKey);
  let available = validPool.filter((p) => !used.has(pairKey(p)));

  // Every pair in this category has been used → start a fresh cycle for it.
  if (available.length === 0) {
    for (const key of poolKeys) used.delete(key);
    available = validPool;
  }

  const pair = available[randomIndex(available.length, rng)];
  const key = pairKey(pair);
  used.add(key);

  // Keep only keys that still belong to the current word list, so the stored
  // list never grows unbounded if the word list is edited later.
  const validKeys = new Set(allPairs.map(pairKey));
  const nextUsed = Array.from(used).filter((k) => validKeys.has(k));

  const civilianIsA = rng() < 0.5;
  return {
    pair,
    civilianWord: civilianIsA ? pair.a : pair.b,
    undercoverWord: civilianIsA ? pair.b : pair.a,
    pairKey: key,
    usedKeys: nextUsed,
  };
}

export interface Deal {
  /** Active players in pass-the-phone order (roster order). */
  playerIds: string[];
  roles: RoleAssignment[];
  civilianWord: string;
  undercoverWord: string;
  category: string;
  /** Subtle clue shared by both words; shown only to Mr. White when hints are enabled. */
  hint: string;
  /** Player who gives the first clue. Never Mr. White. */
  starterId: string;
  pairKey: string;
  /** Updated used-pair list after this deal. */
  usedKeys: string[];
}

/**
 * Deal one round: assign roles, pick the word pair, and pick a starter.
 * Undercover and Mr. White counts always equal the (validated) settings, so
 * they can never exceed the limits.
 */
export function dealRound(
  playerIds: string[],
  settings: Settings,
  allPairs: WordPair[],
  usedKeys: string[] = [],
  rng: () => number = Math.random,
): Deal {
  const error = validateSettings(settings);
  if (error) throw new Error(error);

  const uniqueIds = Array.from(new Set(playerIds));
  if (uniqueIds.length < settings.playerCount) {
    throw new Error('Not enough players to deal.');
  }
  const active = uniqueIds.slice(0, settings.playerCount);

  const order = shuffle(active, rng);
  const roles: RoleAssignment[] = order.map((playerId, i) => {
    let role: Role = 'civilian';
    if (i < settings.undercoverCount) role = 'undercover';
    else if (i < settings.undercoverCount + settings.mrWhiteCount) role = 'mrwhite';
    return { playerId, role };
  });

  const choice = chooseWordPair(allPairs, settings.category, usedKeys, rng);

  // The starter is any non-Mr. White player (Civilians and Undercover are both fine).
  const candidates = roles.filter((r) => r.role !== 'mrwhite');
  const starterId = candidates[randomIndex(candidates.length, rng)].playerId;

  return {
    playerIds: active,
    roles,
    civilianWord: choice.civilianWord,
    undercoverWord: choice.undercoverWord,
    category: choice.pair.category,
    hint: choice.pair.hint,
    starterId,
    pairKey: choice.pairKey,
    usedKeys: choice.usedKeys,
  };
}

/** The role a specific player was dealt. */
export function roleOf(deal: Deal, playerId: string): Role | undefined {
  return deal.roles.find((r) => r.playerId === playerId)?.role;
}
