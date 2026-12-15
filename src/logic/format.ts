import { LIMITS } from './constants';

/** "16 Dec 2026, 4:32 PM" — short, readable, locale-aware. */
export function formatRoundDate(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return 'Unknown date';
  try {
    return new Intl.DateTimeFormat('en-GB', {
      day: 'numeric',
      month: 'short',
      year: 'numeric',
      hour: 'numeric',
      minute: '2-digit',
    }).format(date);
  } catch {
    return date.toISOString().slice(0, 16).replace('T', ' ');
  }
}

/** Clamp a player-count stepper value into the allowed range. */
export function clamp(value: number, min: number, max: number): number {
  return Math.min(max, Math.max(min, value));
}

export const PLAYER_COUNT_RANGE = { min: LIMITS.minPlayers, max: LIMITS.maxPlayers } as const;

/** Plural helper: plural(1,'point') → "1 point". */
export function plural(n: number, word: string): string {
  return `${n} ${word}${n === 1 ? '' : 's'}`;
}
