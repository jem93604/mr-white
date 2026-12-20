import { WORDS, type WordPair } from '../data/words';
import { ALL_CATEGORY } from '../logic/constants';
import type {
  BulkWordError,
  CategoryCount,
  CreateWordPairInput,
  ManagedWordPair,
  WordCatalogStats,
  WordSortField,
  WordStatusFilter,
} from './adminTypes';

export const MAX_CATEGORY_LENGTH = 40;
export const MAX_WORD_LENGTH = 40;

export function normalizeText(value: string): string {
  return value.trim().replace(/\s+/g, ' ');
}

export function normalizeKey(value: string): string {
  return normalizeText(value).toLowerCase();
}

/** Deterministic ID for built-in words so local & offline edits stay idempotent. */
export function builtinWordId(pair: WordPair): string {
  const key = `${normalizeKey(pair.category)}::${normalizeKey(pair.a)}::${normalizeKey(pair.b)}`;
  let hash = 2166136261;
  for (let i = 0; i < key.length; i++) {
    hash ^= key.charCodeAt(i);
    hash = Math.imul(hash, 16777619);
  }
  return `builtin-${(hash >>> 0).toString(16).padStart(8, '0')}`;
}

export function seedLocalWords(now = new Date().toISOString()): ManagedWordPair[] {
  return WORDS.map((pair) => ({
    id: builtinWordId(pair),
    category: pair.category,
    a: pair.a,
    b: pair.b,
    isBuiltin: true,
    isActive: true,
    packId: null,
    createdAt: now,
    updatedAt: now,
  }));
}

export function generateLocalId(): string {
  if (typeof crypto !== 'undefined' && typeof crypto.randomUUID === 'function') {
    return crypto.randomUUID();
  }
  return `local-${Date.now()}-${Math.random().toString(16).slice(2, 10)}`;
}

export function validateWordInput(
  input: CreateWordPairInput,
  existing: ManagedWordPair[],
  excludeId?: string,
): { ok: true; value: { category: string; a: string; b: string } } | { ok: false; error: string } {
  const category = normalizeText(input.category);
  const a = normalizeText(input.a);
  const b = normalizeText(input.b);

  if (!category || category.length > MAX_CATEGORY_LENGTH) {
    return { ok: false, error: `Category must be 1–${MAX_CATEGORY_LENGTH} characters.` };
  }
  if (category.toLowerCase() === ALL_CATEGORY.toLowerCase()) {
    return { ok: false, error: `"${ALL_CATEGORY}" is reserved. Choose a specific category.` };
  }
  if (!a || a.length > MAX_WORD_LENGTH) {
    return { ok: false, error: `Word A must be 1–${MAX_WORD_LENGTH} characters.` };
  }
  if (!b || b.length > MAX_WORD_LENGTH) {
    return { ok: false, error: `Word B must be 1–${MAX_WORD_LENGTH} characters.` };
  }
  if (normalizeKey(a) === normalizeKey(b)) {
    return { ok: false, error: 'Word A and Word B must be different.' };
  }

  const activeWords = new Map<string, ManagedWordPair>();
  for (const item of existing) {
    if (!item.isActive) continue;
    if (excludeId && item.id === excludeId) continue;
    activeWords.set(normalizeKey(item.a), item);
    activeWords.set(normalizeKey(item.b), item);
  }

  const dupA = activeWords.get(normalizeKey(a));
  if (dupA) {
    return { ok: false, error: `"${a}" is already used in ${dupA.category} (${dupA.a} / ${dupA.b}).` };
  }
  const dupB = activeWords.get(normalizeKey(b));
  if (dupB) {
    return { ok: false, error: `"${b}" is already used in ${dupB.category} (${dupB.a} / ${dupB.b}).` };
  }

  return { ok: true, value: { category, a, b } };
}

export function computeWordStats(items: ManagedWordPair[]): WordCatalogStats {
  const counts = new Map<string, CategoryCount>();
  let activePairs = 0;
  let inactivePairs = 0;
  let builtinPairs = 0;
  let customPairs = 0;

  for (const item of items) {
    if (item.isActive) activePairs++;
    else inactivePairs++;

    if (item.isBuiltin) builtinPairs++;
    else customPairs++;

    let bucket = counts.get(item.category);
    if (!bucket) {
      bucket = { category: item.category, activeCount: 0, inactiveCount: 0, totalCount: 0 };
      counts.set(item.category, bucket);
    }
    bucket.totalCount++;
    if (item.isActive) bucket.activeCount++;
    else bucket.inactiveCount++;
  }

  const categoryCounts = Array.from(counts.values()).sort(
    (a, b) => b.activeCount - a.activeCount || a.category.localeCompare(b.category),
  );

  return {
    totalPairs: items.length,
    activePairs,
    inactivePairs,
    builtinPairs,
    customPairs,
    categoriesCount: categoryCounts.filter((c) => c.activeCount > 0).length,
    categoryCounts,
  };
}

export function extractCategories(items: ManagedWordPair[], activeOnly = false): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const item of items) {
    if (activeOnly && !item.isActive) continue;
    if (seen.has(item.category)) continue;
    seen.add(item.category);
    out.push(item.category);
  }
  return out;
}

export interface WordFilterOptions {
  search: string;
  category: string;
  status: WordStatusFilter;
  sortBy: WordSortField;
  sortDir: 'asc' | 'desc';
}

export function filterAndSortWords(items: ManagedWordPair[], options: WordFilterOptions): ManagedWordPair[] {
  const needle = normalizeKey(options.search);
  const category = options.category;

  const filtered = items.filter((item) => {
    if (options.status === 'active' && !item.isActive) return false;
    if (options.status === 'inactive' && item.isActive) return false;
    if (options.status === 'custom' && item.isBuiltin) return false;
    if (options.status === 'builtin' && !item.isBuiltin) return false;

    if (category && category !== ALL_CATEGORY && item.category !== category) return false;

    if (needle) {
      const hay = `${item.category} ${item.a} ${item.b}`.toLowerCase();
      if (!hay.includes(needle)) return false;
    }

    return true;
  });

  const dir = options.sortDir === 'asc' ? 1 : -1;
  return filtered.sort((x, y) => {
    if (options.sortBy === 'category') {
      return x.category.localeCompare(y.category) * dir || x.a.localeCompare(y.a);
    }
    if (options.sortBy === 'a') {
      return x.a.localeCompare(y.a) * dir;
    }
    if (options.sortBy === 'b') {
      return x.b.localeCompare(y.b) * dir;
    }
    // updatedAt
    const tx = Date.parse(x.updatedAt) || 0;
    const ty = Date.parse(y.updatedAt) || 0;
    return (tx - ty) * dir || Number(y.isActive) - Number(x.isActive);
  });
}

export interface ParsedBulkRow {
  index: number;
  category: string;
  a: string;
  b: string;
  error?: string;
}

/**
 * Parses either JSON (`[{ category, a, b }]`) or line-based CSV / pipe-separated input
 * (`category, wordA, wordB` or `category | wordA | wordB`) and validates every row
 * against both the existing catalog and earlier rows in the batch.
 */
export function parseBulkInput(raw: string, existing: ManagedWordPair[]): ParsedBulkRow[] {
  const trimmed = raw.trim();
  if (!trimmed) return [];

  let candidates: Array<{ category: string; a: string; b: string }> = [];

  if (trimmed.startsWith('[')) {
    try {
      const parsed: unknown = JSON.parse(trimmed);
      if (!Array.isArray(parsed)) {
        return [{ index: 0, category: '', a: '', b: '', error: 'JSON must be an array of { category, a, b } objects.' }];
      }
      candidates = parsed.map((row) => {
        if (typeof row !== 'object' || row === null) {
          return { category: '', a: '', b: '' };
        }
        const rec = row as Record<string, unknown>;
        return {
          category: typeof rec.category === 'string' ? rec.category : '',
          a: typeof rec.a === 'string' ? rec.a : typeof rec.wordA === 'string' ? rec.wordA : '',
          b: typeof rec.b === 'string' ? rec.b : typeof rec.wordB === 'string' ? rec.wordB : '',
        };
      });
    } catch {
      return [{ index: 0, category: '', a: '', b: '', error: 'Could not parse JSON. Check quotes and commas.' }];
    }
  } else {
    const lines = trimmed.split(/\r?\n/);
    for (const line of lines) {
      const clean = line.trim();
      if (!clean) continue;
      // Skip common CSV header rows.
      if (/^category\s*[,|\t]\s*(word[\s_-]?a|a)\s*[,|\t]\s*(word[\s_-]?b|b)$/i.test(clean)) {
        continue;
      }
      const sep = clean.includes('|') ? '|' : clean.includes('\t') ? '\t' : ',';
      const parts = clean.split(sep).map((p) => p.trim().replace(/^["']|["']$/g, ''));
      candidates.push({
        category: parts[0] ?? '',
        a: parts[1] ?? '',
        b: parts[2] ?? '',
      });
    }
  }

  const running: ManagedWordPair[] = [...existing];
  const results: ParsedBulkRow[] = [];

  candidates.forEach((cand, index) => {
    const check = validateWordInput(cand, running);
    if (check.ok) {
      results.push({ index, category: check.value.category, a: check.value.a, b: check.value.b });
      running.push({
        id: `preview-${index}`,
        category: check.value.category,
        a: check.value.a,
        b: check.value.b,
        isBuiltin: false,
        isActive: true,
        createdAt: '',
        updatedAt: '',
      });
    } else {
      results.push({
        index,
        category: normalizeText(cand.category),
        a: normalizeText(cand.a),
        b: normalizeText(cand.b),
        error: check.error,
      });
    }
  });

  return results;
}

export function exportWordsAsJson(items: ManagedWordPair[]): string {
  return JSON.stringify(
    items.map((item) => ({
      category: item.category,
      a: item.a,
      b: item.b,
      isActive: item.isActive,
      source: item.isBuiltin ? 'builtin' : 'custom',
    })),
    null,
    2,
  );
}

function escapeCsvCell(value: string): string {
  if (/[",\n\r]/.test(value)) {
    return `"${value.replace(/"/g, '""')}"`;
  }
  return value;
}

export function exportWordsAsCsv(items: ManagedWordPair[]): string {
  const header = 'category,wordA,wordB,status,source';
  const rows = items.map((item) =>
    [
      escapeCsvCell(item.category),
      escapeCsvCell(item.a),
      escapeCsvCell(item.b),
      item.isActive ? 'active' : 'hidden',
      item.isBuiltin ? 'builtin' : 'custom',
    ].join(','),
  );
  return [header, ...rows].join('\n');
}

export function sanitizeStoredWords(raw: unknown): ManagedWordPair[] | null {
  if (!Array.isArray(raw)) return null;
  const out: ManagedWordPair[] = [];
  const seenIds = new Set<string>();
  const now = new Date().toISOString();
  for (const item of raw) {
    if (typeof item !== 'object' || item === null) continue;
    const rec = item as Record<string, unknown>;
    if (typeof rec.id !== 'string' || !rec.id.trim()) continue;
    if (typeof rec.category !== 'string' || typeof rec.a !== 'string' || typeof rec.b !== 'string') continue;
    const id = rec.id.trim();
    if (seenIds.has(id)) continue;
    seenIds.add(id);
    out.push({
      id,
      category: normalizeText(rec.category),
      a: normalizeText(rec.a),
      b: normalizeText(rec.b),
      isBuiltin: Boolean(rec.isBuiltin),
      isActive: rec.isActive !== false,
      packId: typeof rec.packId === 'string' && rec.packId.trim() ? rec.packId.trim() : null,
      createdAt: typeof rec.createdAt === 'string' ? rec.createdAt : now,
      updatedAt: typeof rec.updatedAt === 'string' ? rec.updatedAt : now,
    });
  }
  return out;
}

export function applyLocalBulkAdd(
  existing: ManagedWordPair[],
  inputs: CreateWordPairInput[],
): { items: ManagedWordPair[]; added: ManagedWordPair[]; errors: BulkWordError[] } {
  const next = [...existing];
  const added: ManagedWordPair[] = [];
  const errors: BulkWordError[] = [];
  const now = new Date().toISOString();

  inputs.forEach((input, index) => {
    const check = validateWordInput(input, next);
    if (!check.ok) {
      errors.push({
        index,
        category: normalizeText(input.category),
        a: normalizeText(input.a),
        b: normalizeText(input.b),
        error: check.error,
      });
      return;
    }
    const created: ManagedWordPair = {
      id: generateLocalId(),
      category: check.value.category,
      a: check.value.a,
      b: check.value.b,
      isBuiltin: false,
      isActive: true,
      packId: input.packId ?? null,
      createdAt: now,
      updatedAt: now,
    };
    next.push(created);
    added.push(created);
  });

  return { items: next, added, errors };
}
