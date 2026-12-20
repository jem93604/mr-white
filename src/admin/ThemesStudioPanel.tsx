import { useMemo, useState, type FormEvent } from 'react';
import {
  DEFAULT_THEME_TOKENS,
  HEX_REGEX,
  PARTICLE_OPTIONS,
  contrastRatio,
  darkenHex,
  deriveSurfaceTokens,
  isWithinSchedule,
  wcagLabel,
} from '../theme/themeEngine';
import type { ParticleStyle, SaveThemeInput, ThemeDefinition, ThemeMode, ThemeTokens } from '../theme/themeTypes';

interface ThemesStudioPanelProps {
  themes: ThemeDefinition[];
  activeThemeId: string | null;
  busy: boolean;
  onSave: (input: SaveThemeInput, existingId: string | null) => Promise<void>;
  onActivate: (id: string) => Promise<void>;
  onDuplicate: (id: string) => Promise<void>;
  onDelete: (id: string) => Promise<void>;
}

const COLOR_FIELDS: Array<{ key: keyof ThemeTokens; label: string }> = [
  { key: 'bg', label: 'Canvas BG' },
  { key: 'panel', label: 'Card Panel' },
  { key: 'cream', label: 'Main Text' },
  { key: 'yellow', label: 'Primary CTA' },
  { key: 'mint', label: 'Mint Accent' },
  { key: 'coral', label: 'Coral / Danger' },
  { key: 'violet', label: 'Highlight' },
  { key: 'lavender', label: 'Muted Accent' },
];

function toDatetimeLocal(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function ThemesStudioPanel({
  themes,
  activeThemeId,
  busy,
  onSave,
  onActivate,
  onDuplicate,
  onDelete,
}: ThemesStudioPanelProps) {
  const [editingId, setEditingId] = useState<string | null | 'new'>(null);
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [mode, setMode] = useState<ThemeMode>('festival');
  const [particleStyle, setParticleStyle] = useState<ParticleStyle>('none');
  const [bannerText, setBannerText] = useState('');
  const [accentEmoji, setAccentEmoji] = useState('✨');
  const [priority, setPriority] = useState(15);
  const [startsAt, setStartsAt] = useState('');
  const [endsAt, setEndsAt] = useState('');
  const [tokens, setTokens] = useState<ThemeTokens>({ ...DEFAULT_THEME_TOKENS });
  const [formError, setFormError] = useState<string | null>(null);

  const openNew = () => {
    setEditingId('new');
    setName('');
    setDescription('');
    setMode('festival');
    setParticleStyle('confetti');
    setBannerText('Limited Festival Edition!');
    setAccentEmoji('🎉');
    setPriority(15);
    setStartsAt('');
    setEndsAt('');
    setTokens({ ...DEFAULT_THEME_TOKENS });
    setFormError(null);
  };

  const openEdit = (theme: ThemeDefinition) => {
    setEditingId(theme.id);
    setName(theme.name);
    setDescription(theme.description);
    setMode(theme.mode);
    setParticleStyle(theme.particleStyle);
    setBannerText(theme.bannerText);
    setAccentEmoji(theme.accentEmoji);
    setPriority(theme.priority);
    setStartsAt(toDatetimeLocal(theme.startsAt));
    setEndsAt(toDatetimeLocal(theme.endsAt));
    setTokens({ ...theme.tokens });
    setFormError(null);
  };

  const updateToken = (key: keyof ThemeTokens, val: string) => {
    setTokens((prev) => ({ ...prev, [key]: val }));
  };

  const autoDeriveSurfaces = () => {
    if (!HEX_REGEX.test(tokens.bg)) return;
    const derived = deriveSurfaceTokens(tokens.bg);
    setTokens((prev) => ({ ...prev, ...derived }));
  };

  const audits = useMemo(() => {
    const safe = (c: string, fb: string) => (HEX_REGEX.test(c) ? c : fb);
    const textOnPanel = contrastRatio(safe(tokens.cream, '#ffffff'), safe(tokens.panel, '#221d44'));
    const inkOnCta = contrastRatio(safe(tokens.bgDeep, '#0b0919'), safe(tokens.yellow, '#ffc93c'));
    const mintOnPanel = contrastRatio(safe(tokens.mint, '#3ddc97'), safe(tokens.panel, '#221d44'));
    return [
      { label: 'Text / Panel', ratio: textOnPanel, ...wcagLabel(textOnPanel) },
      { label: 'Ink / CTA', ratio: inkOnCta, ...wcagLabel(inkOnCta) },
      { label: 'Mint / Panel', ratio: mintOnPanel, ...wcagLabel(mintOnPanel) },
    ];
  }, [tokens]);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    if (!name.trim()) {
      setFormError('Give your theme a name.');
      return;
    }
    for (const [k, v] of Object.entries(tokens)) {
      if (!HEX_REGEX.test(v)) {
        setFormError(`"${k}" must be a valid 6-digit hex color like #ff5c7a.`);
        return;
      }
    }
    if (startsAt && endsAt && Date.parse(endsAt) <= Date.parse(startsAt)) {
      setFormError('End date must be after start date.');
      return;
    }
    setFormError(null);
    try {
      await onSave(
        {
          name: name.trim(),
          description: description.trim(),
          mode,
          tokens,
          particleStyle,
          bannerText: bannerText.trim(),
          accentEmoji: accentEmoji.trim(),
          priority,
          startsAt: startsAt ? new Date(startsAt).toISOString() : null,
          endsAt: endsAt ? new Date(endsAt).toISOString() : null,
        },
        editingId === 'new' ? null : editingId,
      );
      setEditingId(null);
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not save theme.');
    }
  };

  if (editingId !== null) {
    return (
      <div className="adm-designer-layout">
        <form onSubmit={(e) => void handleSubmit(e)} className="adm-panel adm-stack-sm">
          <div className="adm-panel__head">
            <h2>{editingId === 'new' ? 'Design New Theme' : 'Edit Theme'}</h2>
            <button type="button" className="adm-btn adm-btn--sm adm-btn--ghost" onClick={() => setEditingId(null)}>
              ‹ Back to gallery
            </button>
          </div>

          <div className="adm-form-pair">
            <label className="adm-field">
              <span className="adm-field__label">Theme name</span>
              <input
                type="text"
                maxLength={50}
                value={name}
                onChange={(e) => setName(e.target.value)}
                placeholder="e.g. Onam Harvest Gold"
                required
                data-testid="theme-name-input"
              />
            </label>
            <label className="adm-field">
              <span className="adm-field__label">Mode</span>
              <select value={mode} onChange={(e) => setMode(e.target.value as ThemeMode)}>
                <option value="standard">Standard</option>
                <option value="festival">Festival / Event</option>
              </select>
            </label>
          </div>

          <label className="adm-field">
            <span className="adm-field__label">Description</span>
            <input
              type="text"
              maxLength={120}
              value={description}
              onChange={(e) => setDescription(e.target.value)}
              placeholder="Short note describing the mood or event"
            />
          </label>

          <div className="adm-form-pair">
            <label className="adm-field">
              <span className="adm-field__label">Festival banner text</span>
              <input
                type="text"
                maxLength={60}
                value={bannerText}
                onChange={(e) => setBannerText(e.target.value)}
                placeholder="Optional ribbon on Title screen"
              />
            </label>
            <label className="adm-field">
              <span className="adm-field__label">Accent emoji</span>
              <input
                type="text"
                maxLength={8}
                value={accentEmoji}
                onChange={(e) => setAccentEmoji(e.target.value)}
                placeholder="🌼"
              />
            </label>
          </div>

          <div className="adm-designer-head">
            <h3>Color Palette</h3>
            <button type="button" className="adm-link-btn" onClick={autoDeriveSurfaces}>
              Auto-generate surfaces from BG
            </button>
          </div>

          <div className="adm-color-grid">
            {COLOR_FIELDS.map((field) => {
              const value = tokens[field.key];
              const validHex = HEX_REGEX.test(value);
              return (
                <label key={field.key} className="adm-color-field">
                  <span className="adm-color-field__label">{field.label}</span>
                  <div className="adm-color-field__inputs">
                    <input
                      type="color"
                      value={validHex ? value : '#000000'}
                      onChange={(e) => updateToken(field.key, e.target.value)}
                      aria-label={`${field.label} picker`}
                    />
                    <input
                      type="text"
                      value={value}
                      onChange={(e) => updateToken(field.key, e.target.value)}
                      maxLength={7}
                      aria-label={`${field.label} hex`}
                    />
                  </div>
                </label>
              );
            })}
          </div>

          <div className="adm-audit-row" aria-label="WCAG Contrast checks">
            {audits.map((a) => (
              <span key={a.label} className={`adm-audit-pill ${a.ok ? 'is-ok' : 'is-warn'}`}>
                {a.label}: <strong>{a.ratio.toFixed(1)}:1 {a.grade}</strong>
              </span>
            ))}
          </div>

          <div>
            <h3 style={{ marginBottom: 8 }}>Ambient Particles</h3>
            <div className="adm-chip-scroll">
              {PARTICLE_OPTIONS.map((opt) => (
                <button
                  key={opt.value}
                  type="button"
                  className={`adm-chip ${particleStyle === opt.value ? 'is-selected' : ''}`}
                  onClick={() => setParticleStyle(opt.value)}
                >
                  {opt.emoji} {opt.label}
                </button>
              ))}
            </div>
          </div>

          <div className="adm-form-pair">
            <label className="adm-field">
              <span className="adm-field__label">Schedule start (optional)</span>
              <input type="datetime-local" value={startsAt} onChange={(e) => setStartsAt(e.target.value)} />
            </label>
            <label className="adm-field">
              <span className="adm-field__label">Schedule end (optional)</span>
              <input type="datetime-local" value={endsAt} onChange={(e) => setEndsAt(e.target.value)} />
            </label>
          </div>

          {formError && <p className="adm-form-error" role="alert">{formError}</p>}

          <div className="adm-modal__actions">
            <button type="button" className="adm-btn adm-btn--ghost" onClick={() => setEditingId(null)}>
              Cancel
            </button>
            <button type="submit" className="adm-btn adm-btn--primary" disabled={busy} data-testid="theme-save-btn">
              {busy ? 'Saving…' : 'Save theme'}
            </button>
          </div>
        </form>

        {/* Live Game Mockup Preview */}
        <aside className="adm-preview-phone-wrap" aria-label="Live theme preview">
          <div
            className="adm-preview-phone"
            style={{
              background: tokens.bg,
              borderColor: tokens.bgDeep,
              color: tokens.cream,
            }}
          >
            <div className="adm-preview-phone__top">
              <span className="adm-preview-dot" style={{ background: tokens.coral }} />
              <span className="adm-preview-dot" style={{ background: tokens.yellow }} />
              <span className="adm-preview-dot" style={{ background: tokens.mint }} />
              <small style={{ color: tokens.lavender }}>{name || 'Untitled Theme'}</small>
            </div>

            {bannerText && (
              <div
                className="adm-preview-banner"
                style={{
                  background: tokens.panel2,
                  borderColor: tokens.yellow,
                  color: tokens.cream,
                }}
              >
                {accentEmoji} {bannerText}
              </div>
            )}

            <div className="adm-preview-logo" style={{ color: tokens.cream }}>
              MR. WHITE<span style={{ color: tokens.yellow }}>?</span>
            </div>

            <div
              className="adm-preview-card"
              style={{
                background: tokens.panel,
                borderColor: tokens.bgDeep,
                boxShadow: `0 4px 0 ${darkenHex(tokens.bgDeep, 0.35)}`,
              }}
            >
              <span className="adm-preview-kicker" style={{ color: tokens.lavender }}>
                Secret word
              </span>
              <strong style={{ color: tokens.cream }}>pookkalam</strong>
              <div className="adm-preview-chips">
                <span style={{ background: tokens.mint, color: tokens.bgDeep }}>Civilian</span>
                <span style={{ background: tokens.coral, color: tokens.bgDeep }}>Undercover</span>
              </div>
            </div>

            <div
              className="adm-preview-cta"
              style={{
                background: tokens.yellow,
                color: tokens.bgDeep,
                borderColor: tokens.bgDeep,
                boxShadow: `0 4px 0 ${darkenHex(tokens.yellow, 0.28)}`,
              }}
            >
              Play Round
            </div>

            <p className="adm-preview-foot" style={{ color: tokens.muted }}>
              Particles: {particleStyle} · Mode: {mode}
            </p>
          </div>
        </aside>
      </div>
    );
  }

  return (
    <div className="adm-stack">
      <div className="adm-section-bar">
        <p className="adm-hint">
          Pick a theme to re-skin the entire game live, or design custom festival palettes with real-time contrast checks.
        </p>
        <button type="button" className="adm-btn adm-btn--primary" onClick={openNew} data-testid="new-theme-btn">
          + New Theme
        </button>
      </div>

      <div className="adm-theme-grid">
        {themes.map((theme) => {
          const isCurrent = theme.id === activeThemeId;
          const inWindow = isWithinSchedule(theme.startsAt, theme.endsAt);
          return (
            <article key={theme.id} className={`adm-theme-card ${isCurrent ? 'is-live' : ''}`}>
              <div
                className="adm-theme-swatch"
                style={{
                  background: `linear-gradient(135deg, ${theme.tokens.bg} 0%, ${theme.tokens.panel2} 100%)`,
                }}
              >
                <div className="adm-theme-swatch__dots">
                  <span style={{ background: theme.tokens.yellow }} />
                  <span style={{ background: theme.tokens.mint }} />
                  <span style={{ background: theme.tokens.coral }} />
                  <span style={{ background: theme.tokens.violet }} />
                </div>
                <div className="adm-theme-swatch__badges">
                  {theme.accentEmoji && <span className="adm-emoji-pill">{theme.accentEmoji}</span>}
                  {isCurrent && <span className="adm-badge adm-badge--mint">Live</span>}
                  {!isCurrent && theme.mode === 'festival' && <span className="adm-badge adm-badge--lavender">Festival</span>}
                  {!inWindow && <span className="adm-badge adm-badge--coral">Scheduled</span>}
                </div>
              </div>

              <div className="adm-theme-card__body">
                <h3>{theme.name}</h3>
                <p>{theme.description || 'Custom color theme for Mr. White.'}</p>
                {theme.bannerText && (
                  <small className="adm-theme-banner-note">
                    Banner: “{theme.bannerText}”
                  </small>
                )}
              </div>

              <div className="adm-theme-card__actions">
                <button
                  type="button"
                  className={`adm-mini-btn ${isCurrent ? 'adm-mini-btn--active' : 'adm-mini-btn--primary'}`}
                  disabled={busy || isCurrent}
                  onClick={() => void onActivate(theme.id)}
                  data-testid={`activate-theme-${theme.slug}`}
                >
                  {isCurrent ? 'Active' : 'Activate'}
                </button>
                <button type="button" className="adm-mini-btn" onClick={() => openEdit(theme)}>
                  Design
                </button>
                <button type="button" className="adm-mini-btn" onClick={() => void onDuplicate(theme.id)}>
                  Clone
                </button>
                {!theme.isBuiltin && (
                  <button
                    type="button"
                    className="adm-mini-btn adm-mini-btn--danger"
                    onClick={() => void onDelete(theme.id)}
                  >
                    Delete
                  </button>
                )}
              </div>
            </article>
          );
        })}
      </div>
    </div>
  );
}
