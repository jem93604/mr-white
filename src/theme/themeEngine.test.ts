import { describe, expect, it } from 'vitest';
import {
  BUILTIN_SPECIALS,
  BUILTIN_THEMES,
  contrastRatio,
  darkenHex,
  deriveSurfaceTokens,
  isWithinSchedule,
  resolveActiveTheme,
  wcagLabel,
} from './themeEngine';

describe('themeEngine', () => {
  it('ships Midnight Spy plus festival presets', () => {
    expect(BUILTIN_THEMES.length).toBeGreaterThanOrEqual(6);
    expect(BUILTIN_THEMES.some((t) => t.slug === 'midnight-spy' && t.isActive)).toBe(true);
    expect(BUILTIN_THEMES.some((t) => t.slug === 'onam-harvest' && t.mode === 'festival')).toBe(true);
    expect(BUILTIN_THEMES.some((t) => t.slug === 'diwali-lights')).toBe(true);
    expect(BUILTIN_SPECIALS.length).toBeGreaterThanOrEqual(4);
  });

  it('computes contrast ratios and WCAG badges accurately', () => {
    const high = contrastRatio('#ffffff', '#0b0919');
    expect(high).toBeGreaterThan(15);
    expect(wcagLabel(high)).toEqual({ grade: 'AAA', ok: true });

    const low = contrastRatio('#333333', '#3a3a3a');
    expect(wcagLabel(low)).toEqual({ grade: 'Low', ok: false });
  });

  it('derives harmonious surface tokens and darker edges', () => {
    const surfaces = deriveSurfaceTokens('#15122b');
    expect(surfaces.bgDeep).toMatch(/^#[0-9a-f]{6}$/);
    expect(surfaces.panel).toMatch(/^#[0-9a-f]{6}$/);
    expect(darkenHex('#ffc93c', 0.25)).toMatch(/^#[0-9a-f]{6}$/);
  });

  it('resolves active theme honoring priority and schedule windows', () => {
    const now = Date.parse('2026-09-01T12:00:00.000Z');
    expect(isWithinSchedule('2026-09-01T00:00:00.000Z', '2026-09-05T00:00:00.000Z', now)).toBe(true);
    expect(isWithinSchedule('2026-09-10T00:00:00.000Z', '2026-09-15T00:00:00.000Z', now)).toBe(false);

    const themes = BUILTIN_THEMES.map((t) => {
      if (t.slug === 'onam-harvest') {
        return {
          ...t,
          isActive: true,
          priority: 50,
          startsAt: '2026-08-30T00:00:00.000Z',
          endsAt: '2026-09-05T00:00:00.000Z',
        };
      }
      if (t.slug === 'diwali-lights') {
        return {
          ...t,
          isActive: true,
          priority: 100,
          startsAt: '2026-10-20T00:00:00.000Z',
          endsAt: '2026-10-30T00:00:00.000Z',
        };
      }
      return t;
    });

    expect(resolveActiveTheme(themes, now).slug).toBe('onam-harvest');
    expect(resolveActiveTheme(themes, Date.parse('2026-10-22T00:00:00.000Z')).slug).toBe('diwali-lights');
    expect(resolveActiveTheme(themes, Date.parse('2026-12-01T00:00:00.000Z')).slug).toBe('midnight-spy');
  });
});
