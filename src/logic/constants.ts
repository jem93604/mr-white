export const LIMITS = {
  minPlayers: 3,
  maxPlayers: 12,
  maxUndercover: 3,
  maxMrWhite: 2,
  minSpecial: 1,
  maxNameLength: 20,
} as const;

/** Default settings are a valid 6-player game: 4 Civilians, 1 Undercover, 1 Mr. White. */
export const DEFAULT_SETTINGS = {
  playerCount: 6,
  undercoverCount: 1,
  mrWhiteCount: 1,
  category: 'All',
  mrWhiteHints: false,
} as const;

export const ALL_CATEGORY = 'All';

/** 12 distinct bright avatar colors. A player's color is their roster index → stable. */
export const AVATAR_COLORS: readonly string[] = [
  '#FFC93C', // yellow
  '#3DDC97', // mint
  '#FF5C7A', // coral
  '#6C8CFF', // blue
  '#FF8A3D', // orange
  '#C77DFF', // purple
  '#2EE6E6', // cyan
  '#FF6FD8', // pink
  '#A8E63A', // lime
  '#FFB86B', // peach
  '#7C5CFF', // violet
  '#F4F1FF', // off-white
];

/** Ink color used for the letter on avatar colors (all 12 colors are bright). */
export const AVATAR_INK = '#15122B';
