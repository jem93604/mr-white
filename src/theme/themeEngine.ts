import type { ParticleStyle, SpecialPack, ThemeDefinition, ThemeTokens } from './themeTypes';

export const HEX_REGEX = /^#[0-9a-fA-F]{6}$/;

export const PARTICLE_OPTIONS: Array<{ value: ParticleStyle; label: string; emoji: string }> = [
  { value: 'none', label: 'None', emoji: '○' },
  { value: 'confetti', label: 'Confetti', emoji: '🎉' },
  { value: 'lanterns', label: 'Lanterns', emoji: '🪔' },
  { value: 'snow', label: 'Snowfall', emoji: '❄️' },
  { value: 'petals', label: 'Petals', emoji: '🌼' },
  { value: 'hearts', label: 'Hearts', emoji: '💖' },
  { value: 'sparks', label: 'Sparks', emoji: '✨' },
];

export const DEFAULT_THEME_TOKENS: ThemeTokens = {
  bg: '#15122b',
  bgDeep: '#0b0919',
  panel: '#221d44',
  panel2: '#2b2458',
  panel3: '#3a3175',
  cream: '#fff6e5',
  mint: '#3ddc97',
  coral: '#ff5c7a',
  yellow: '#ffc93c',
  violet: '#6c4cf1',
  lavender: '#b9aefa',
  muted: '#cdc6f2',
};

function parseRgb(hex: string): [number, number, number] {
  const clean = HEX_REGEX.test(hex) ? hex.slice(1) : '000000';
  return [
    parseInt(clean.slice(0, 2), 16),
    parseInt(clean.slice(2, 4), 16),
    parseInt(clean.slice(4, 6), 16),
  ];
}

function toHex(r: number, g: number, b: number): string {
  const clamp = (n: number) => Math.max(0, Math.min(255, Math.round(n)));
  return `#${[clamp(r), clamp(g), clamp(b)].map((c) => c.toString(16).padStart(2, '0')).join('')}`;
}

export function mixHex(hexA: string, hexB: string, ratio: number): string {
  const [r1, g1, b1] = parseRgb(hexA);
  const [r2, g2, b2] = parseRgb(hexB);
  const t = Math.max(0, Math.min(1, ratio));
  return toHex(r1 + (r2 - r1) * t, g1 + (g2 - g1) * t, b1 + (b2 - b1) * t);
}

export function darkenHex(hex: string, ratio: number): string {
  return mixHex(hex, '#000000', ratio);
}

export function lightenHex(hex: string, ratio: number): string {
  return mixHex(hex, '#ffffff', ratio);
}

export function deriveSurfaceTokens(baseBg: string): Pick<ThemeTokens, 'bgDeep' | 'panel' | 'panel2' | 'panel3'> {
  return {
    bgDeep: darkenHex(baseBg, 0.42),
    panel: lightenHex(baseBg, 0.08),
    panel2: lightenHex(baseBg, 0.14),
    panel3: lightenHex(baseBg, 0.22),
  };
}

function relativeLuminance(hex: string): number {
  const [r, g, b] = parseRgb(hex).map((c) => {
    const s = c / 255;
    return s <= 0.03928 ? s / 12.92 : Math.pow((s + 0.055) / 1.055, 2.4);
  });
  return 0.2126 * r + 0.7152 * g + 0.0722 * b;
}

export function contrastRatio(hexA: string, hexB: string): number {
  const l1 = relativeLuminance(hexA);
  const l2 = relativeLuminance(hexB);
  const bright = Math.max(l1, l2);
  const dark = Math.min(l1, l2);
  return (bright + 0.05) / (dark + 0.05);
}

export function wcagLabel(ratio: number): { grade: 'AAA' | 'AA' | 'Low'; ok: boolean } {
  if (ratio >= 7) return { grade: 'AAA', ok: true };
  if (ratio >= 4.5) return { grade: 'AA', ok: true };
  return { grade: 'Low', ok: false };
}

export function isWithinSchedule(
  startsAt?: string | null,
  endsAt?: string | null,
  nowMs = Date.now(),
): boolean {
  if (startsAt) {
    const start = Date.parse(startsAt);
    if (!Number.isNaN(start) && nowMs < start) return false;
  }
  if (endsAt) {
    const end = Date.parse(endsAt);
    if (!Number.isNaN(end) && nowMs > end) return false;
  }
  return true;
}

export function resolveActiveTheme(themes: ThemeDefinition[], nowMs = Date.now()): ThemeDefinition {
  const live = themes
    .filter((t) => t.isActive && isWithinSchedule(t.startsAt, t.endsAt, nowMs))
    .sort((a, b) => b.priority - a.priority || Date.parse(b.updatedAt) - Date.parse(a.updatedAt));
  if (live.length > 0) return live[0];
  return themes.find((t) => t.slug === 'midnight-spy') ?? themes[0] ?? BUILTIN_THEMES[0];
}

export function applyThemeToDocument(theme: ThemeDefinition): void {
  if (typeof document === 'undefined') return;
  const root = document.documentElement;
  const t = theme.tokens;

  root.style.setProperty('--bg', t.bg);
  root.style.setProperty('--bg-deep', t.bgDeep);
  root.style.setProperty('--ink', t.bgDeep);
  root.style.setProperty('--shadow-ink', darkenHex(t.bgDeep, 0.35));
  root.style.setProperty('--panel', t.panel);
  root.style.setProperty('--panel-2', t.panel2);
  root.style.setProperty('--panel-3', t.panel3);
  root.style.setProperty('--cream', t.cream);
  root.style.setProperty('--mint', t.mint);
  root.style.setProperty('--coral', t.coral);
  root.style.setProperty('--yellow', t.yellow);
  root.style.setProperty('--yellow-edge', darkenHex(t.yellow, 0.28));
  root.style.setProperty('--mint-edge', darkenHex(t.mint, 0.3));
  root.style.setProperty('--coral-edge', darkenHex(t.coral, 0.3));
  root.style.setProperty('--violet', t.violet);
  root.style.setProperty('--lavender', t.lavender);
  root.style.setProperty('--muted', t.muted);
  root.dataset.themeSlug = theme.slug;
  root.dataset.themeMode = theme.mode;
}

const SEED_TIME = '2026-01-01T00:00:00.000Z';

export const BUILTIN_THEMES: ThemeDefinition[] = [
  {
    id: 'builtin-theme-midnight-spy',
    slug: 'midnight-spy',
    name: 'Midnight Spy',
    description: 'The classic Mr. White dark indigo palette with mint and coral accents.',
    mode: 'standard',
    particleStyle: 'none',
    bannerText: '',
    accentEmoji: '',
    isBuiltin: true,
    isActive: true,
    priority: 0,
    tokens: { ...DEFAULT_THEME_TOKENS },
    createdAt: SEED_TIME,
    updatedAt: SEED_TIME,
  },
  {
    id: 'builtin-theme-onam-harvest',
    slug: 'onam-harvest',
    name: 'Onam Harvest Gold',
    description: 'Kasavu gold, deep palm emerald, and marigold petals for Kerala harvest nights.',
    mode: 'festival',
    particleStyle: 'petals',
    bannerText: 'Happy Onam — Festival Pack Live!',
    accentEmoji: '🌼',
    isBuiltin: true,
    isActive: false,
    priority: 20,
    tokens: {
      bg: '#0e241d',
      bgDeep: '#071611',
      panel: '#17372d',
      panel2: '#20493c',
      panel3: '#2a5d4d',
      cream: '#fff8e7',
      mint: '#4be0a2',
      coral: '#ff6b6b',
      yellow: '#ffd147',
      violet: '#e8a317',
      lavender: '#f6dc93',
      muted: '#cfe7dc',
    },
    createdAt: SEED_TIME,
    updatedAt: SEED_TIME,
  },
  {
    id: 'builtin-theme-diwali-lights',
    slug: 'diwali-lights',
    name: 'Diwali Festival of Lights',
    description: 'Royal plum night lit by warm amber diyas and magenta sparkles.',
    mode: 'festival',
    particleStyle: 'lanterns',
    bannerText: 'Festival of Lights — Special Edition',
    accentEmoji: '🪔',
    isBuiltin: true,
    isActive: false,
    priority: 20,
    tokens: {
      bg: '#1b0e2e',
      bgDeep: '#0f071c',
      panel: '#2a1647',
      panel2: '#371d5c',
      panel3: '#482678',
      cream: '#fff4df',
      mint: '#4fd1c5',
      coral: '#ff4d8d',
      yellow: '#ffc436',
      violet: '#ff8c2b',
      lavender: '#f7c6ff',
      muted: '#e2ccef',
    },
    createdAt: SEED_TIME,
    updatedAt: SEED_TIME,
  },
  {
    id: 'builtin-theme-winter-frost',
    slug: 'winter-frost',
    name: 'Winter Frost',
    description: 'Crisp midnight pine, frosty mint, berry red, and drifting snowfall.',
    mode: 'festival',
    particleStyle: 'snow',
    bannerText: 'Winter Special — Cozy Party Mode',
    accentEmoji: '❄️',
    isBuiltin: true,
    isActive: false,
    priority: 20,
    tokens: {
      bg: '#0d1d26',
      bgDeep: '#071117',
      panel: '#162d3a',
      panel2: '#1e3c4d',
      panel3: '#285066',
      cream: '#f2faff',
      mint: '#5ce6c8',
      coral: '#ff5d6e',
      yellow: '#ffd866',
      violet: '#59a9ff',
      lavender: '#b8e0ff',
      muted: '#cde4f2',
    },
    createdAt: SEED_TIME,
    updatedAt: SEED_TIME,
  },
  {
    id: 'builtin-theme-spooky-night',
    slug: 'spooky-night',
    name: 'Spooky Night',
    description: 'Obsidian twilight, pumpkin glow, eerie lime, and ghostly violet sparks.',
    mode: 'festival',
    particleStyle: 'sparks',
    bannerText: 'Spooky Night — Trick or Clue!',
    accentEmoji: '🎃',
    isBuiltin: true,
    isActive: false,
    priority: 20,
    tokens: {
      bg: '#150e20',
      bgDeep: '#0b0712',
      panel: '#231734',
      panel2: '#2f1f45',
      panel3: '#3d2959',
      cream: '#fff2df',
      mint: '#7ef29a',
      coral: '#ff6b35',
      yellow: '#ff9f2e',
      violet: '#9f6bff',
      lavender: '#d5bdff',
      muted: '#dacfed',
    },
    createdAt: SEED_TIME,
    updatedAt: SEED_TIME,
  },
  {
    id: 'builtin-theme-party-neon',
    slug: 'party-neon',
    name: 'Party Neon Rose',
    description: 'Velvet rose twilight with champagne gold and floating confetti.',
    mode: 'festival',
    particleStyle: 'confetti',
    bannerText: 'Party Night Edition',
    accentEmoji: '🎉',
    isBuiltin: true,
    isActive: false,
    priority: 15,
    tokens: {
      bg: '#1f0e25',
      bgDeep: '#120717',
      panel: '#301639',
      panel2: '#3f1d4b',
      panel3: '#512660',
      cream: '#fff4f7',
      mint: '#43e8b5',
      coral: '#ff5c9e',
      yellow: '#ffd166',
      violet: '#c75cff',
      lavender: '#ffc2dc',
      muted: '#ebd0e0',
    },
    createdAt: SEED_TIME,
    updatedAt: SEED_TIME,
  },
];

export const BUILTIN_SPECIALS: SpecialPack[] = [
  {
    id: 'builtin-special-onam',
    slug: 'onam-special',
    title: 'Onam Special',
    category: 'Onam Special',
    badgeLabel: 'Festival',
    description: 'Traditional Kerala harvest clues for festive rounds.',
    emoji: '🌼',
    accentColor: '#ffd147',
    themeId: 'builtin-theme-onam-harvest',
    isBuiltin: true,
    isActive: true,
    isFeatured: true,
    createdAt: SEED_TIME,
    updatedAt: SEED_TIME,
    activeWordCount: 4,
    totalWordCount: 4,
    isCurrentlyLive: true,
  },
  {
    id: 'builtin-special-diwali',
    slug: 'diwali-lights',
    title: 'Diwali Lights',
    category: 'Diwali Lights',
    badgeLabel: 'Festival',
    description: 'Sparkling festival words, sweets, and celebration clues.',
    emoji: '🪔',
    accentColor: '#ff8c2b',
    themeId: 'builtin-theme-diwali-lights',
    isBuiltin: true,
    isActive: true,
    isFeatured: false,
    createdAt: SEED_TIME,
    updatedAt: SEED_TIME,
    activeWordCount: 4,
    totalWordCount: 4,
    isCurrentlyLive: true,
  },
  {
    id: 'builtin-special-winter',
    slug: 'winter-holiday',
    title: 'Winter Holiday',
    category: 'Winter Holiday',
    badgeLabel: 'Seasonal',
    description: 'Cozy snowy evenings, hot cocoa, and holiday fun.',
    emoji: '❄️',
    accentColor: '#5ce6c8',
    themeId: 'builtin-theme-winter-frost',
    isBuiltin: true,
    isActive: true,
    isFeatured: false,
    createdAt: SEED_TIME,
    updatedAt: SEED_TIME,
    activeWordCount: 4,
    totalWordCount: 4,
    isCurrentlyLive: true,
  },
  {
    id: 'builtin-special-spooky',
    slug: 'spooky-season',
    title: 'Spooky Season',
    category: 'Spooky Season',
    badgeLabel: 'Limited',
    description: 'Trick-or-treat word pairs for late-night mystery rounds.',
    emoji: '🎃',
    accentColor: '#ff9f2e',
    themeId: 'builtin-theme-spooky-night',
    isBuiltin: true,
    isActive: true,
    isFeatured: false,
    createdAt: SEED_TIME,
    updatedAt: SEED_TIME,
    activeWordCount: 4,
    totalWordCount: 4,
    isCurrentlyLive: true,
  },
];

export const BUILTIN_SPECIAL_SEED_WORDS: Array<{ packId: string; category: string; a: string; b: string }> = [
  { packId: 'builtin-special-onam', category: 'Onam Special', a: 'pookkalam', b: 'rangoli' },
  { packId: 'builtin-special-onam', category: 'Onam Special', a: 'vallam kali', b: 'tug of war' },
  { packId: 'builtin-special-onam', category: 'Onam Special', a: 'maveli', b: 'santa' },
  { packId: 'builtin-special-onam', category: 'Onam Special', a: 'kasavu', b: 'silk' },
  { packId: 'builtin-special-diwali', category: 'Diwali Lights', a: 'diya', b: 'lantern' },
  { packId: 'builtin-special-diwali', category: 'Diwali Lights', a: 'sparkler', b: 'rocket' },
  { packId: 'builtin-special-diwali', category: 'Diwali Lights', a: 'ladoo', b: 'jalebi' },
  { packId: 'builtin-special-diwali', category: 'Diwali Lights', a: 'mithai', b: 'halwa' },
  { packId: 'builtin-special-winter', category: 'Winter Holiday', a: 'snowman', b: 'reindeer' },
  { packId: 'builtin-special-winter', category: 'Winter Holiday', a: 'chimney', b: 'fireplace' },
  { packId: 'builtin-special-winter', category: 'Winter Holiday', a: 'scarf', b: 'mitten' },
  { packId: 'builtin-special-winter', category: 'Winter Holiday', a: 'sleigh', b: 'carriage' },
  { packId: 'builtin-special-spooky', category: 'Spooky Season', a: 'pumpkin', b: 'turnip' },
  { packId: 'builtin-special-spooky', category: 'Spooky Season', a: 'witch', b: 'wizard' },
  { packId: 'builtin-special-spooky', category: 'Spooky Season', a: 'cauldron', b: 'potion' },
  { packId: 'builtin-special-spooky', category: 'Spooky Season', a: 'mummy', b: 'zombie' },
];
