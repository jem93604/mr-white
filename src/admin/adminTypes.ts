export interface ManagedWordPair {
  id: string;
  category: string;
  a: string;
  b: string;
  isBuiltin: boolean;
  isActive: boolean;
  packId?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface CategoryCount {
  category: string;
  activeCount: number;
  inactiveCount: number;
  totalCount: number;
}

export interface WordCatalogStats {
  totalPairs: number;
  activePairs: number;
  inactivePairs: number;
  builtinPairs: number;
  customPairs: number;
  categoriesCount: number;
  categoryCounts: CategoryCount[];
}

export interface AdminWordsResponse {
  persistenceEnabled: boolean;
  words: ManagedWordPair[];
  categories: string[];
  stats: WordCatalogStats;
}

export interface PublicWordCatalogResponse {
  words: Array<{ category: string; a: string; b: string }>;
  categories: string[];
  allCategory: string;
  updatedAt: string;
}

export interface CreateWordPairInput {
  category: string;
  a: string;
  b: string;
  packId?: string | null;
}

export interface UpdateWordPairInput {
  category?: string;
  a?: string;
  b?: string;
  isActive?: boolean;
  packId?: string | null;
}

export interface BulkWordError {
  index: number;
  category: string;
  a: string;
  b: string;
  error: string;
}

export interface BulkWordPairsResponse {
  addedCount: number;
  skippedCount: number;
  added: ManagedWordPair[];
  errors: BulkWordError[];
  stats: WordCatalogStats;
}

export interface DeleteWordResponse {
  ok: boolean;
  removedPermanently: boolean;
  word: ManagedWordPair | null;
  stats: WordCatalogStats;
}

export interface ResetDefaultsResponse {
  restoredCount: number;
  stats: WordCatalogStats;
}

export type SyncSource = 'server-cloud' | 'server-memory' | 'local';

export type AdminTab = 'overview' | 'words' | 'themes' | 'specials' | 'import';

export type WordStatusFilter = 'all' | 'active' | 'inactive' | 'custom' | 'builtin';

export type WordSortField = 'updatedAt' | 'category' | 'a' | 'b';
