import { get, set } from '../storage';
import { apiRequest, OnlineApiError } from '../online/onlineApi';
import {
  BUILTIN_SPECIALS,
  BUILTIN_SPECIAL_SEED_WORDS,
  BUILTIN_THEMES,
  isWithinSchedule,
  resolveActiveTheme,
} from '../theme/themeEngine';
import type {
  RuntimeConfigResponse,
  SaveSpecialPackInput,
  SaveThemeInput,
  SpecialPack,
  ThemeDefinition,
} from '../theme/themeTypes';
import type { ManagedWordPair, SyncSource } from './adminTypes';
import { generateLocalId } from './wordCatalog';

const LOCAL_THEMES_KEY = 'mrwhite.admin.themes.v1';
const LOCAL_SPECIALS_KEY = 'mrwhite.admin.specials.v1';

async function deleteRequest(path: string): Promise<void> {
  const base = (import.meta.env.VITE_ONLINE_API_URL ?? '').trim().replace(/\/+$/, '');
  const response = await fetch(`${base}${path}`, { method: 'DELETE' });
  if (!response.ok) {
    const text = await response.text().catch(() => '');
    let msg = `Request failed (${response.status}).`;
    try {
      const parsed = JSON.parse(text) as { error?: unknown };
      if (typeof parsed.error === 'string' && parsed.error.trim()) msg = parsed.error;
    } catch {
      /* ignore */
    }
    throw new OnlineApiError(msg, response.status);
  }
}

export async function loadLocalThemes(): Promise<ThemeDefinition[]> {
  const saved = await get<ThemeDefinition[] | null>(LOCAL_THEMES_KEY, null);
  if (Array.isArray(saved) && saved.length > 0) return saved;
  return BUILTIN_THEMES.map((t) => ({ ...t, tokens: { ...t.tokens } }));
}

export async function saveLocalThemes(themes: ThemeDefinition[]): Promise<void> {
  await set(LOCAL_THEMES_KEY, themes);
}

export async function loadLocalSpecials(words?: ManagedWordPair[]): Promise<SpecialPack[]> {
  const saved = await get<SpecialPack[] | null>(LOCAL_SPECIALS_KEY, null);
  const list = Array.isArray(saved) && saved.length > 0
    ? saved
    : BUILTIN_SPECIALS.map((s) => ({ ...s }));
  return list.map((pack) => {
    const matching = words ? words.filter((w) => w.packId === pack.id) : [];
    const activeCount = words ? matching.filter((w) => w.isActive).length : pack.activeWordCount;
    const totalCount = words ? matching.length : pack.totalWordCount;
    return {
      ...pack,
      activeWordCount: activeCount,
      totalWordCount: totalCount,
      isCurrentlyLive: pack.isActive && isWithinSchedule(pack.startsAt, pack.endsAt),
    };
  });
}

export async function saveLocalSpecials(specials: SpecialPack[]): Promise<void> {
  await set(LOCAL_SPECIALS_KEY, specials);
}

/** Ensures built-in festival words exist in local-mode word lists so packs feel rich offline. */
export function mergeLocalSpecialSeedWords(words: ManagedWordPair[]): ManagedWordPair[] {
  const existingKeys = new Set(words.flatMap((w) => [w.a.toLowerCase(), w.b.toLowerCase()]));
  const additions: ManagedWordPair[] = [];
  const now = new Date().toISOString();

  for (const seed of BUILTIN_SPECIAL_SEED_WORDS) {
    if (existingKeys.has(seed.a.toLowerCase()) || existingKeys.has(seed.b.toLowerCase())) continue;
    existingKeys.add(seed.a.toLowerCase());
    existingKeys.add(seed.b.toLowerCase());
    additions.push({
      id: `seed-${seed.packId}-${seed.a.replace(/\s+/g, '-')}`,
      category: seed.category,
      a: seed.a,
      b: seed.b,
      isBuiltin: false,
      isActive: true,
      packId: seed.packId,
      createdAt: now,
      updatedAt: now,
    });
  }

  return additions.length > 0 ? [...words, ...additions] : words;
}

export async function loadRuntimeConfig(): Promise<RuntimeConfigResponse | null> {
  try {
    return await apiRequest<RuntimeConfigResponse>('GET', '/api/catalog/runtime');
  } catch {
    return null;
  }
}

export async function loadAdminThemes(source: SyncSource): Promise<ThemeDefinition[]> {
  if (source !== 'local') {
    try {
      const res = await apiRequest<{ themes: ThemeDefinition[] }>('GET', '/api/admin/themes');
      await saveLocalThemes(res.themes);
      return res.themes;
    } catch {
      /* fallback to local */
    }
  }
  return loadLocalThemes();
}

export async function saveTheme(
  input: SaveThemeInput,
  existingId: string | null,
  source: SyncSource,
  current: ThemeDefinition[],
): Promise<ThemeDefinition[]> {
  if (source !== 'local') {
    const saved = existingId
      ? await apiRequest<ThemeDefinition>('PUT', `/api/admin/themes/${encodeURIComponent(existingId)}`, { body: input })
      : await apiRequest<ThemeDefinition>('POST', '/api/admin/themes', { body: input });
    const next = existingId
      ? current.map((t) => (t.id === existingId ? saved : t))
      : [...current, saved];
    await saveLocalThemes(next);
    return next;
  }

  const now = new Date().toISOString();
  const slug = input.name.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'custom-theme';
  let next: ThemeDefinition[];
  if (existingId) {
    next = current.map((t) =>
      t.id === existingId
        ? { ...t, ...input, tokens: { ...input.tokens }, updatedAt: now }
        : t,
    );
  } else {
    const created: ThemeDefinition = {
      id: generateLocalId(),
      slug: `${slug}-${Date.now().toString(36).slice(-4)}`,
      name: input.name.trim(),
      description: input.description?.trim() ?? '',
      mode: input.mode,
      tokens: { ...input.tokens },
      particleStyle: input.particleStyle,
      bannerText: input.bannerText?.trim() ?? '',
      accentEmoji: input.accentEmoji?.trim() ?? '',
      isBuiltin: false,
      isActive: Boolean(input.isActive),
      priority: input.priority ?? 10,
      startsAt: input.startsAt ?? null,
      endsAt: input.endsAt ?? null,
      createdAt: now,
      updatedAt: now,
    };
    next = [...current, created];
  }
  await saveLocalThemes(next);
  return next;
}

export async function activateTheme(
  id: string,
  source: SyncSource,
  current: ThemeDefinition[],
): Promise<{ themes: ThemeDefinition[]; active: ThemeDefinition }> {
  if (source !== 'local') {
    await apiRequest<ThemeDefinition>('POST', `/api/admin/themes/${encodeURIComponent(id)}/activate`);
    const next = current.map((t) => ({ ...t, isActive: t.id === id }));
    await saveLocalThemes(next);
    return { themes: next, active: resolveActiveTheme(next) };
  }
  const now = new Date().toISOString();
  const next = current.map((t) => ({ ...t, isActive: t.id === id, updatedAt: t.id === id ? now : t.updatedAt }));
  await saveLocalThemes(next);
  return { themes: next, active: resolveActiveTheme(next) };
}

export async function duplicateTheme(
  id: string,
  source: SyncSource,
  current: ThemeDefinition[],
): Promise<ThemeDefinition[]> {
  if (source !== 'local') {
    const copy = await apiRequest<ThemeDefinition>('POST', `/api/admin/themes/${encodeURIComponent(id)}/duplicate`);
    const next = [...current, copy];
    await saveLocalThemes(next);
    return next;
  }
  const src = current.find((t) => t.id === id);
  if (!src) throw new OnlineApiError('Theme not found.', 404);
  const now = new Date().toISOString();
  const copy: ThemeDefinition = {
    ...src,
    id: generateLocalId(),
    name: `${src.name} Copy`.slice(0, 50),
    slug: `${src.slug}-copy-${Date.now().toString(36).slice(-4)}`,
    isBuiltin: false,
    isActive: false,
    tokens: { ...src.tokens },
    createdAt: now,
    updatedAt: now,
  };
  const next = [...current, copy];
  await saveLocalThemes(next);
  return next;
}

export async function deleteTheme(
  id: string,
  source: SyncSource,
  current: ThemeDefinition[],
): Promise<ThemeDefinition[]> {
  if (source !== 'local') {
    await deleteRequest(`/api/admin/themes/${encodeURIComponent(id)}`);
  }
  const next = current.filter((t) => t.id !== id);
  if (!next.some((t) => t.isActive)) {
    const fallback = next.find((t) => t.slug === 'midnight-spy') ?? next[0];
    if (fallback) fallback.isActive = true;
  }
  await saveLocalThemes(next);
  return next;
}

// ---- Specials --------------------------------------------------------------

export async function loadAdminSpecials(source: SyncSource, words?: ManagedWordPair[]): Promise<SpecialPack[]> {
  if (source !== 'local') {
    try {
      const res = await apiRequest<{ specials: SpecialPack[] }>('GET', '/api/admin/specials');
      await saveLocalSpecials(res.specials);
      return res.specials;
    } catch {
      /* fallback */
    }
  }
  return loadLocalSpecials(words);
}

export async function saveSpecialPack(
  input: SaveSpecialPackInput,
  existingId: string | null,
  source: SyncSource,
  current: SpecialPack[],
): Promise<SpecialPack[]> {
  if (source !== 'local') {
    const saved = existingId
      ? await apiRequest<SpecialPack>('PUT', `/api/admin/specials/${encodeURIComponent(existingId)}`, { body: input })
      : await apiRequest<SpecialPack>('POST', '/api/admin/specials', { body: input });
    const next = existingId
      ? current.map((s) => (s.id === existingId ? saved : s))
      : [...current, saved];
    await saveLocalSpecials(next);
    return next;
  }

  const now = new Date().toISOString();
  const slug = input.title.toLowerCase().replace(/[^a-z0-9]+/g, '-').replace(/^-|-$/g, '') || 'special-pack';
  let next: SpecialPack[];
  if (existingId) {
    next = current.map((s) =>
      s.id === existingId
        ? {
            ...s,
            ...input,
            isCurrentlyLive: (input.isActive ?? s.isActive) && isWithinSchedule(input.startsAt ?? s.startsAt, input.endsAt ?? s.endsAt),
            updatedAt: now,
          }
        : s,
    );
  } else {
    const created: SpecialPack = {
      id: generateLocalId(),
      slug: `${slug}-${Date.now().toString(36).slice(-4)}`,
      title: input.title.trim(),
      category: input.category.trim(),
      badgeLabel: input.badgeLabel?.trim() || 'Special',
      description: input.description?.trim() ?? '',
      emoji: input.emoji?.trim() ?? '✨',
      accentColor: input.accentColor ?? '#ffc93c',
      themeId: input.themeId ?? null,
      isBuiltin: false,
      isActive: input.isActive ?? true,
      isFeatured: input.isFeatured ?? false,
      startsAt: input.startsAt ?? null,
      endsAt: input.endsAt ?? null,
      createdAt: now,
      updatedAt: now,
      activeWordCount: 0,
      totalWordCount: 0,
      isCurrentlyLive: (input.isActive ?? true) && isWithinSchedule(input.startsAt, input.endsAt),
    };
    next = [...current, created];
  }
  await saveLocalSpecials(next);
  return next;
}

export async function toggleSpecialPack(
  id: string,
  source: SyncSource,
  current: SpecialPack[],
): Promise<SpecialPack[]> {
  if (source !== 'local') {
    const updated = await apiRequest<SpecialPack>('POST', `/api/admin/specials/${encodeURIComponent(id)}/toggle`);
    const next = current.map((s) => (s.id === id ? updated : s));
    await saveLocalSpecials(next);
    return next;
  }
  const next = current.map((s) =>
    s.id === id
      ? {
          ...s,
          isActive: !s.isActive,
          isCurrentlyLive: !s.isActive && isWithinSchedule(s.startsAt, s.endsAt),
          updatedAt: new Date().toISOString(),
        }
      : s,
  );
  await saveLocalSpecials(next);
  return next;
}

export async function deleteSpecialPack(
  id: string,
  source: SyncSource,
  current: SpecialPack[],
): Promise<SpecialPack[]> {
  if (source !== 'local') {
    await deleteRequest(`/api/admin/specials/${encodeURIComponent(id)}`);
  }
  const next = current.filter((s) => s.id !== id);
  await saveLocalSpecials(next);
  return next;
}
