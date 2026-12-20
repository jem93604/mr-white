export type ThemeMode = 'standard' | 'festival';

export type ParticleStyle =
  | 'none'
  | 'confetti'
  | 'lanterns'
  | 'snow'
  | 'hearts'
  | 'petals'
  | 'sparks';

export interface ThemeTokens {
  bg: string;
  bgDeep: string;
  panel: string;
  panel2: string;
  panel3: string;
  cream: string;
  mint: string;
  coral: string;
  yellow: string;
  violet: string;
  lavender: string;
  muted: string;
}

export interface ThemeDefinition {
  id: string;
  name: string;
  slug: string;
  description: string;
  mode: ThemeMode;
  tokens: ThemeTokens;
  particleStyle: ParticleStyle;
  bannerText: string;
  accentEmoji: string;
  isBuiltin: boolean;
  isActive: boolean;
  priority: number;
  startsAt?: string | null;
  endsAt?: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface SpecialPack {
  id: string;
  title: string;
  slug: string;
  category: string;
  badgeLabel: string;
  description: string;
  emoji: string;
  accentColor: string;
  themeId?: string | null;
  isBuiltin: boolean;
  isActive: boolean;
  isFeatured: boolean;
  startsAt?: string | null;
  endsAt?: string | null;
  createdAt: string;
  updatedAt: string;
  activeWordCount: number;
  totalWordCount: number;
  isCurrentlyLive: boolean;
}

export interface SaveThemeInput {
  name: string;
  description?: string;
  mode: ThemeMode;
  tokens: ThemeTokens;
  particleStyle: ParticleStyle;
  bannerText?: string;
  accentEmoji?: string;
  isActive?: boolean;
  priority?: number;
  startsAt?: string | null;
  endsAt?: string | null;
}

export interface SaveSpecialPackInput {
  title: string;
  category: string;
  badgeLabel?: string;
  description?: string;
  emoji?: string;
  accentColor?: string;
  themeId?: string | null;
  isActive?: boolean;
  isFeatured?: boolean;
  startsAt?: string | null;
  endsAt?: string | null;
}

export interface RuntimeConfigResponse {
  activeTheme: ThemeDefinition;
  activeSpecials: SpecialPack[];
  words: Array<{ category: string; a: string; b: string }>;
  categories: string[];
  allCategory: string;
  updatedAt: string;
}
