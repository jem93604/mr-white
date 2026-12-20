import { CATEGORIES as BUILTIN_CATEGORIES, WORDS as BUILTIN_WORDS, type WordPair } from './words';

export interface ActiveCatalog {
  words: WordPair[];
  categories: string[];
}

export function categoriesFromWords(words: WordPair[]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const pair of words) {
    if (seen.has(pair.category)) continue;
    seen.add(pair.category);
    out.push(pair.category);
  }
  return out;
}

export function getBuiltinCatalog(): ActiveCatalog {
  return {
    words: BUILTIN_WORDS,
    categories: BUILTIN_CATEGORIES,
  };
}
