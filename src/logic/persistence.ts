import { get, set } from '../storage';
import { CATEGORIES } from '../data/words';
import { ALL_CATEGORY, DEFAULT_SETTINGS, LIMITS } from './constants';
import { validateSettings } from './deal';
import { defaultRoster, normalizeName } from './players';
import type { Outcome, Player, Role, Round, RoundEntry, Settings } from './types';

/**
 * Persistence layer: one storage key per item, each saved as
 * `{ schemaVersion, data }`. Every loader validates what it reads and falls
 * back to clean defaults when data is missing, corrupt, or from another schema.
 */

export const SCHEMA_VERSION = 1;

export const STORAGE_KEYS = {
  players: 'mrwhite.players',
  settings: 'mrwhite.settings',
  rounds: 'mrwhite.rounds',
  usedWords: 'mrwhite.usedWords',
} as const;

interface Envelope<T> {
  schemaVersion: number;
  data: T;
}

const ROLES: Role[] = ['civilian', 'undercover', 'mrwhite'];
const OUTCOMES: Outcome[] = ['civilians', 'undercover', 'mrwhite'];

function isRecord(value: unknown): value is Record<string, unknown> {
  return typeof value === 'object' && value !== null && !Array.isArray(value);
}

/** Returns the payload of a current-schema envelope, or undefined if the shape/version is wrong. */
function unwrap(raw: unknown): unknown | undefined {
  if (!isRecord(raw)) return undefined;
  if (raw.schemaVersion !== SCHEMA_VERSION) return undefined;
  return 'data' in raw ? raw.data : undefined;
}

function wrap<T>(data: T): Envelope<T> {
  return { schemaVersion: SCHEMA_VERSION, data };
}

/* ── Sanitizers (pure, exported for tests) ─────────────────────────── */

export function sanitizePlayers(raw: unknown): Player[] {
  const data = unwrap(raw);
  if (!Array.isArray(data)) return defaultRoster();

  const players: Player[] = [];
  const ids = new Set<string>();
  const names = new Set<string>();

  for (const item of data) {
    if (!isRecord(item)) continue;
    if (typeof item.id !== 'string' || !item.id.trim()) continue;
    if (typeof item.name !== 'string') continue;
    const name = normalizeName(item.name).slice(0, LIMITS.maxNameLength);
    const id = item.id.trim();
    const lowered = name.toLowerCase();
    if (!name || ids.has(id) || names.has(lowered)) continue;
    ids.add(id);
    names.add(lowered);
    players.push({ id, name });
    if (players.length >= LIMITS.maxPlayers) break;
  }

  // A roster referencing Player 1..N is what a fresh install has; if nothing
  // valid survives validation, start clean.
  return players.length > 0 ? players : defaultRoster();
}

export function sanitizeSettings(raw: unknown): Settings {
  const data = unwrap(raw);
  if (!isRecord(data)) return { ...DEFAULT_SETTINGS };

  const validCategories = [ALL_CATEGORY, ...CATEGORIES];
  const category =
    typeof data.category === 'string' && validCategories.includes(data.category) ? data.category : ALL_CATEGORY;

  const candidate: Settings = {
    playerCount: typeof data.playerCount === 'number' ? data.playerCount : NaN,
    undercoverCount: typeof data.undercoverCount === 'number' ? data.undercoverCount : NaN,
    mrWhiteCount: typeof data.mrWhiteCount === 'number' ? data.mrWhiteCount : NaN,
    category,
    mrWhiteHints: typeof data.mrWhiteHints === 'boolean' ? data.mrWhiteHints : false,
  };

  if (validateSettings(candidate)) {
    return { ...DEFAULT_SETTINGS, category };
  }
  return candidate;
}

function sanitizeEntry(raw: unknown): RoundEntry | null {
  if (!isRecord(raw)) return null;
  if (typeof raw.playerId !== 'string' || !raw.playerId.trim()) return null;
  if (typeof raw.role !== 'string' || !ROLES.includes(raw.role as Role)) return null;
  if (typeof raw.points !== 'number' || !Number.isFinite(raw.points) || raw.points < 0) return null;
  return { playerId: raw.playerId, role: raw.role as Role, points: Math.round(raw.points) };
}

export function sanitizeRound(raw: unknown): Round | null {
  if (!isRecord(raw)) return null;
  if (typeof raw.id !== 'string' || !raw.id.trim()) return null;
  if (typeof raw.timestamp !== 'string' || Number.isNaN(Date.parse(raw.timestamp))) return null;
  if (typeof raw.civilianWord !== 'string' || !raw.civilianWord.trim()) return null;
  if (typeof raw.undercoverWord !== 'string' || !raw.undercoverWord.trim()) return null;
  if (typeof raw.outcome !== 'string' || !OUTCOMES.includes(raw.outcome as Outcome)) return null;
  if (!Array.isArray(raw.entries)) return null;

  const entries: RoundEntry[] = [];
  const seen = new Set<string>();
  for (const item of raw.entries) {
    const entry = sanitizeEntry(item);
    if (!entry || seen.has(entry.playerId)) continue;
    seen.add(entry.playerId);
    entries.push(entry);
  }
  if (entries.length === 0) return null;

  return {
    id: raw.id,
    timestamp: raw.timestamp,
    civilianWord: raw.civilianWord,
    undercoverWord: raw.undercoverWord,
    outcome: raw.outcome as Outcome,
    entries,
  };
}

export function sanitizeRounds(raw: unknown): Round[] {
  const data = unwrap(raw);
  if (!Array.isArray(data)) return [];
  const rounds: Round[] = [];
  const ids = new Set<string>();
  for (const item of data) {
    const round = sanitizeRound(item);
    if (!round || ids.has(round.id)) continue;
    ids.add(round.id);
    rounds.push(round);
  }
  return rounds;
}

export function sanitizeUsedWords(raw: unknown): string[] {
  const data = unwrap(raw);
  if (!Array.isArray(data)) return [];
  const keys = new Set<string>();
  for (const item of data) {
    if (typeof item === 'string' && item.length > 0) keys.add(item);
  }
  return Array.from(keys);
}

/* ── Loaders / savers ──────────────────────────────────────────────── */

export async function loadPlayers(): Promise<Player[]> {
  return sanitizePlayers(await get<unknown>(STORAGE_KEYS.players, null));
}

export async function savePlayers(players: Player[]): Promise<boolean> {
  return set(STORAGE_KEYS.players, wrap(players));
}

export async function loadSettings(): Promise<Settings> {
  return sanitizeSettings(await get<unknown>(STORAGE_KEYS.settings, null));
}

export async function saveSettings(settings: Settings): Promise<boolean> {
  return set(STORAGE_KEYS.settings, wrap(settings));
}

export async function loadRounds(): Promise<Round[]> {
  return sanitizeRounds(await get<unknown>(STORAGE_KEYS.rounds, null));
}

export async function saveRounds(rounds: Round[]): Promise<boolean> {
  return set(STORAGE_KEYS.rounds, wrap(rounds));
}

export async function loadUsedWords(): Promise<string[]> {
  return sanitizeUsedWords(await get<unknown>(STORAGE_KEYS.usedWords, null));
}

export async function saveUsedWords(keys: string[]): Promise<boolean> {
  return set(STORAGE_KEYS.usedWords, wrap(keys));
}

/** Clear rounds and the word-repetition history, but keep the roster and settings. */
export async function clearScores(): Promise<boolean> {
  const roundsSaved = await saveRounds([]);
  await saveUsedWords([]);
  return roundsSaved;
}
