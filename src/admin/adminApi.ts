import { get, set } from '../storage';
import { apiRequest, OnlineApiError } from '../online/onlineApi';
import { WORDS } from '../data/words';
import { ALL_CATEGORY } from '../logic/constants';
import {
  applyLocalBulkAdd,
  computeWordStats,
  extractCategories,
  generateLocalId,
  normalizeText,
  sanitizeStoredWords,
  seedLocalWords,
  validateWordInput,
} from './wordCatalog';
import type {
  AdminWordsResponse,
  BulkWordPairsResponse,
  CreateWordPairInput,
  DeleteWordResponse,
  ManagedWordPair,
  PublicWordCatalogResponse,
  ResetDefaultsResponse,
  SyncSource,
  UpdateWordPairInput,
} from './adminTypes';

const LOCAL_WORDS_KEY = 'mrwhite.admin.words.v1';

async function adminRequest<T>(
  method: 'GET' | 'POST' | 'PUT' | 'DELETE',
  path: string,
  body?: unknown,
): Promise<T> {
  if (method !== 'DELETE') {
    return apiRequest<T>(method, path, { body });
  }
  const base = (import.meta.env.VITE_ONLINE_API_URL ?? '').trim().replace(/\/+$/, '');
  const response = await fetch(`${base}${path}`, {
    method: 'DELETE',
    headers: body !== undefined ? { 'Content-Type': 'application/json' } : undefined,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const text = await response.text().catch(() => '');
  if (!response.ok) {
    let msg = `Request failed (${response.status}).`;
    try {
      const parsed = JSON.parse(text) as { error?: unknown };
      if (typeof parsed.error === 'string' && parsed.error.trim()) msg = parsed.error;
    } catch {
      /* ignore non-json error */
    }
    throw new OnlineApiError(msg, response.status);
  }
  return (text.trim() ? JSON.parse(text) : undefined) as T;
}

export async function loadLocalWords(): Promise<ManagedWordPair[]> {
  const stored = await get<unknown>(LOCAL_WORDS_KEY, null);
  const sanitized = sanitizeStoredWords(stored);
  if (sanitized && sanitized.length > 0) return sanitized;
  return seedLocalWords();
}

export async function saveLocalWords(items: ManagedWordPair[]): Promise<void> {
  await set(LOCAL_WORDS_KEY, items);
}

export interface LoadedAdminWords {
  data: AdminWordsResponse;
  source: SyncSource;
}

/**
 * Loads the full managed word catalog from the server. When the backend is
 * unreachable (pure static/offline mode), gracefully falls back to local storage
 * seeded with built-in words so the backoffice always remains usable.
 */
export async function loadAdminWords(): Promise<LoadedAdminWords> {
  try {
    const data = await adminRequest<AdminWordsResponse>('GET', '/api/admin/words');
    await saveLocalWords(data.words);
    return {
      data,
      source: data.persistenceEnabled ? 'server-cloud' : 'server-memory',
    };
  } catch (err) {
    // Only fall back on network errors or 404 (older server without admin endpoints).
    if (err instanceof OnlineApiError && err.status !== null && err.status !== 404) {
      throw err;
    }
    const local = await loadLocalWords();
    return {
      data: {
        persistenceEnabled: false,
        words: local,
        categories: extractCategories(local),
        stats: computeWordStats(local),
      },
      source: 'local',
    };
  }
}

export async function loadRuntimeWordCatalog(): Promise<PublicWordCatalogResponse> {
  try {
    const remote = await adminRequest<PublicWordCatalogResponse>('GET', '/api/catalog/words');
    if (Array.isArray(remote.words) && remote.words.length > 0) {
      return remote;
    }
  } catch {
    /* fall through to local overrides or built-ins */
  }
  const stored = await get<unknown>(LOCAL_WORDS_KEY, null);
  const sanitized = sanitizeStoredWords(stored);
  if (sanitized && sanitized.length > 0) {
    const active = sanitized.filter((w) => w.isActive);
    if (active.length > 0) {
      return {
        words: active.map((w) => ({ category: w.category, a: w.a, b: w.b })),
        categories: extractCategories(active, true),
        allCategory: ALL_CATEGORY,
        updatedAt: new Date().toISOString(),
      };
    }
  }
  return {
    words: WORDS,
    categories: extractCategories(seedLocalWords(), true),
    allCategory: ALL_CATEGORY,
    updatedAt: new Date().toISOString(),
  };
}

export async function addWordPair(
  input: CreateWordPairInput,
  currentSource: SyncSource,
  currentItems: ManagedWordPair[],
): Promise<{ created: ManagedWordPair; items: ManagedWordPair[]; source: SyncSource }> {
  if (currentSource !== 'local') {
    const created = await adminRequest<ManagedWordPair>('POST', '/api/admin/words', input);
    const items = [created, ...currentItems];
    await saveLocalWords(items);
    return { created, items, source: currentSource };
  }

  const check = validateWordInput(input, currentItems);
  if (!check.ok) throw new OnlineApiError(check.error, 400);
  const now = new Date().toISOString();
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
  const items = [created, ...currentItems];
  await saveLocalWords(items);
  return { created, items, source: 'local' };
}

export async function updateWordPair(
  id: string,
  input: UpdateWordPairInput,
  currentSource: SyncSource,
  currentItems: ManagedWordPair[],
): Promise<{ updated: ManagedWordPair; items: ManagedWordPair[]; source: SyncSource }> {
  if (currentSource !== 'local') {
    const updated = await adminRequest<ManagedWordPair>('PUT', `/api/admin/words/${encodeURIComponent(id)}`, input);
    const items = currentItems.map((item) => (item.id === id ? updated : item));
    await saveLocalWords(items);
    return { updated, items, source: currentSource };
  }

  const existing = currentItems.find((item) => item.id === id);
  if (!existing) throw new OnlineApiError('Word pair not found.', 404);
  const nextActive = input.isActive ?? existing.isActive;
  const candidate = {
    category: input.category ?? existing.category,
    a: input.a ?? existing.a,
    b: input.b ?? existing.b,
  };
  if (nextActive) {
    const check = validateWordInput(candidate, currentItems, id);
    if (!check.ok) throw new OnlineApiError(check.error, 400);
    candidate.category = check.value.category;
    candidate.a = check.value.a;
    candidate.b = check.value.b;
  } else {
    candidate.category = normalizeText(candidate.category);
    candidate.a = normalizeText(candidate.a);
    candidate.b = normalizeText(candidate.b);
  }
  const updated: ManagedWordPair = {
    ...existing,
    ...candidate,
    isActive: nextActive,
    packId: input.packId === undefined ? existing.packId : input.packId,
    updatedAt: new Date().toISOString(),
  };
  const items = currentItems.map((item) => (item.id === id ? updated : item));
  await saveLocalWords(items);
  return { updated, items, source: 'local' };
}

export async function deleteWordPair(
  id: string,
  currentSource: SyncSource,
  currentItems: ManagedWordPair[],
): Promise<{ result: DeleteWordResponse; items: ManagedWordPair[]; source: SyncSource }> {
  if (currentSource !== 'local') {
    const result = await adminRequest<DeleteWordResponse>('DELETE', `/api/admin/words/${encodeURIComponent(id)}`);
    const items = result.removedPermanently
      ? currentItems.filter((item) => item.id !== id)
      : currentItems.map((item) => (item.id === id && result.word ? result.word : item));
    await saveLocalWords(items);
    return { result, items, source: currentSource };
  }

  const existing = currentItems.find((item) => item.id === id);
  if (!existing) throw new OnlineApiError('Word pair not found.', 404);
  const removedPermanently = !existing.isBuiltin;
  const word: ManagedWordPair = removedPermanently
    ? { ...existing }
    : { ...existing, isActive: false, updatedAt: new Date().toISOString() };
  const items = removedPermanently
    ? currentItems.filter((item) => item.id !== id)
    : currentItems.map((item) => (item.id === id ? word : item));
  await saveLocalWords(items);
  return {
    result: { ok: true, removedPermanently, word, stats: computeWordStats(items) },
    items,
    source: 'local',
  };
}

export async function bulkAddWordPairs(
  inputs: CreateWordPairInput[],
  currentSource: SyncSource,
  currentItems: ManagedWordPair[],
): Promise<{ result: BulkWordPairsResponse; items: ManagedWordPair[]; source: SyncSource }> {
  if (currentSource !== 'local') {
    const result = await adminRequest<BulkWordPairsResponse>('POST', '/api/admin/words/bulk', { items: inputs });
    const items = [...result.added, ...currentItems];
    await saveLocalWords(items);
    return { result, items, source: currentSource };
  }

  const { items, added, errors } = applyLocalBulkAdd(currentItems, inputs);
  await saveLocalWords(items);
  return {
    result: {
      addedCount: added.length,
      skippedCount: errors.length,
      added,
      errors,
      stats: computeWordStats(items),
    },
    items,
    source: 'local',
  };
}

export async function resetWordDefaults(
  currentSource: SyncSource,
  currentItems: ManagedWordPair[],
): Promise<{ result: ResetDefaultsResponse; items: ManagedWordPair[]; source: SyncSource }> {
  if (currentSource !== 'local') {
    const result = await adminRequest<ResetDefaultsResponse>('POST', '/api/admin/words/reset-defaults');
    const refreshed = await loadAdminWords();
    return { result, items: refreshed.data.words, source: refreshed.source };
  }

  const seeded = seedLocalWords();
  const next = [...currentItems];
  let restoredCount = 0;
  for (const def of seeded) {
    const idx = next.findIndex((item) => item.id === def.id);
    if (idx === -1) {
      const check = validateWordInput(def, next);
      if (check.ok) {
        next.push(def);
        restoredCount++;
      }
    } else if (!next[idx].isActive || next[idx].a !== def.a || next[idx].b !== def.b || next[idx].category !== def.category) {
      const check = validateWordInput(def, next, def.id);
      if (check.ok) {
        next[idx] = { ...def, updatedAt: new Date().toISOString() };
        restoredCount++;
      }
    }
  }
  await saveLocalWords(next);
  return {
    result: { restoredCount, stats: computeWordStats(next) },
    items: next,
    source: 'local',
  };
}
