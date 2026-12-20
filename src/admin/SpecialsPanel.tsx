import { useState, type FormEvent } from 'react';
import type { SaveSpecialPackInput, SpecialPack, ThemeDefinition } from '../theme/themeTypes';
import type { ManagedWordPair } from './adminTypes';

interface SpecialsPanelProps {
  specials: SpecialPack[];
  themes: ThemeDefinition[];
  words: ManagedWordPair[];
  busy: boolean;
  onSavePack: (input: SaveSpecialPackInput, existingId: string | null) => Promise<void>;
  onTogglePack: (id: string) => Promise<void>;
  onDeletePack: (id: string) => Promise<void>;
  onAddWordToPack: (pack: SpecialPack, a: string, b: string) => Promise<void>;
  onDeleteWord: (word: ManagedWordPair) => Promise<void>;
}

function toDatetimeLocal(iso?: string | null): string {
  if (!iso) return '';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '';
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}T${pad(d.getHours())}:${pad(d.getMinutes())}`;
}

export function SpecialsPanel({
  specials,
  themes,
  words,
  busy,
  onSavePack,
  onTogglePack,
  onDeletePack,
  onAddWordToPack,
  onDeleteWord,
}: SpecialsPanelProps) {
  const [editingPack, setEditingPack] = useState<SpecialPack | 'new' | null>(null);
  const [managingPackId, setManagingPackId] = useState<string | null>(null);

  // Pack form
  const [title, setTitle] = useState('');
  const [category, setCategory] = useState('');
  const [badgeLabel, setBadgeLabel] = useState('Festival');
  const [description, setDescription] = useState('');
  const [emoji, setEmoji] = useState('🎉');
  const [accentColor, setAccentColor] = useState('#ffc93c');
  const [themeId, setThemeId] = useState('');
  const [isFeatured, setIsFeatured] = useState(true);
  const [startsAt, setStartsAt] = useState('');
  const [endsAt, setEndsAt] = useState('');
  const [packError, setPackError] = useState<string | null>(null);

  // Quick word add inside pack
  const [wordA, setWordA] = useState('');
  const [wordB, setWordB] = useState('');
  const [wordError, setWordError] = useState<string | null>(null);

  const openCreate = () => {
    setEditingPack('new');
    setTitle('');
    setCategory('');
    setBadgeLabel('Festival');
    setDescription('');
    setEmoji('🎉');
    setAccentColor('#ffc93c');
    setThemeId('');
    setIsFeatured(true);
    setStartsAt('');
    setEndsAt('');
    setPackError(null);
  };

  const openEdit = (pack: SpecialPack) => {
    setEditingPack(pack);
    setTitle(pack.title);
    setCategory(pack.category);
    setBadgeLabel(pack.badgeLabel);
    setDescription(pack.description);
    setEmoji(pack.emoji);
    setAccentColor(pack.accentColor);
    setThemeId(pack.themeId ?? '');
    setIsFeatured(pack.isFeatured);
    setStartsAt(toDatetimeLocal(pack.startsAt));
    setEndsAt(toDatetimeLocal(pack.endsAt));
    setPackError(null);
  };

  const handleSubmitPack = async (e: FormEvent) => {
    e.preventDefault();
    if (!title.trim()) {
      setPackError('Enter a pack title.');
      return;
    }
    setPackError(null);
    try {
      await onSavePack(
        {
          title: title.trim(),
          category: (category || title).trim(),
          badgeLabel: badgeLabel.trim() || 'Special',
          description: description.trim(),
          emoji: emoji.trim(),
          accentColor,
          themeId: themeId || null,
          isActive: editingPack === 'new' ? true : editingPack?.isActive,
          isFeatured,
          startsAt: startsAt ? new Date(startsAt).toISOString() : null,
          endsAt: endsAt ? new Date(endsAt).toISOString() : null,
        },
        editingPack === 'new' ? null : editingPack?.id ?? null,
      );
      setEditingPack(null);
    } catch (err) {
      setPackError(err instanceof Error ? err.message : 'Could not save pack.');
    }
  };

  const managingPack = managingPackId ? specials.find((s) => s.id === managingPackId) ?? null : null;
  const packWords = managingPack
    ? words.filter((w) => w.packId === managingPack.id || w.category.toLowerCase() === managingPack.category.toLowerCase())
    : [];

  const handleQuickAddWord = async (e: FormEvent) => {
    e.preventDefault();
    if (!managingPack) return;
    setWordError(null);
    try {
      await onAddWordToPack(managingPack, wordA, wordB);
      setWordA('');
      setWordB('');
    } catch (err) {
      setWordError(err instanceof Error ? err.message : 'Could not add word pair.');
    }
  };

  return (
    <div className="adm-stack">
      <div className="adm-section-bar">
        <p className="adm-hint">
          Create festival, holiday, or party-night word packs. Active specials show up as featured categories in the game lobby.
        </p>
        <button type="button" className="adm-btn adm-btn--primary" onClick={openCreate} data-testid="new-special-btn">
          + New Special Pack
        </button>
      </div>

      <div className="adm-special-grid">
        {specials.map((pack) => {
          const linkedTheme = pack.themeId ? themes.find((t) => t.id === pack.themeId) : null;
          const wordCount = words.filter(
            (w) => w.isActive && (w.packId === pack.id || w.category.toLowerCase() === pack.category.toLowerCase()),
          ).length;

          return (
            <article key={pack.id} className={`adm-special-card ${!pack.isActive ? 'is-inactive' : ''}`}>
              <div className="adm-special-card__stripe" style={{ background: pack.accentColor }} />
              <div className="adm-special-card__head">
                <span className="adm-special-emoji" aria-hidden="true">{pack.emoji || '✨'}</span>
                <div className="adm-special-titles">
                  <h3>{pack.title}</h3>
                  <span>{wordCount} active pair{wordCount === 1 ? '' : 's'} · {pack.badgeLabel}</span>
                </div>
                <span className={`adm-badge ${pack.isCurrentlyLive ? 'adm-badge--mint' : pack.isActive ? 'adm-badge--lavender' : 'adm-badge--coral'}`}>
                  {pack.isCurrentlyLive ? 'Live' : pack.isActive ? 'Scheduled' : 'Off'}
                </span>
              </div>

              <p className="adm-special-desc">{pack.description || 'Special event word collection.'}</p>

              <div className="adm-special-meta">
                {pack.isFeatured && <span className="adm-tag">Featured in Lobby</span>}
                {linkedTheme && <span className="adm-tag">Theme: {linkedTheme.name}</span>}
              </div>

              <div className="adm-special-card__actions">
                <button
                  type="button"
                  className="adm-mini-btn adm-mini-btn--primary"
                  onClick={() => {
                    setManagingPackId(pack.id);
                    setWordError(null);
                  }}
                >
                  Words ({wordCount})
                </button>
                <button type="button" className="adm-mini-btn" onClick={() => openEdit(pack)}>
                  Edit
                </button>
                <button type="button" className="adm-mini-btn" disabled={busy} onClick={() => void onTogglePack(pack.id)}>
                  {pack.isActive ? 'Pause' : 'Enable'}
                </button>
                {!pack.isBuiltin && (
                  <button
                    type="button"
                    className="adm-mini-btn adm-mini-btn--danger"
                    onClick={() => void onDeletePack(pack.id)}
                  >
                    Delete
                  </button>
                )}
              </div>
            </article>
          );
        })}
      </div>

      {/* Create / Edit Pack Modal */}
      {editingPack && (
        <div
          className="adm-modal-backdrop"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) setEditingPack(null);
          }}
        >
          <div className="adm-modal" role="dialog" aria-modal="true" aria-labelledby="adm-special-modal-title">
            <div className="adm-modal__head">
              <h2 id="adm-special-modal-title">{editingPack === 'new' ? 'New Festival / Special Pack' : 'Edit Special Pack'}</h2>
              <button type="button" className="adm-icon-btn" onClick={() => setEditingPack(null)} aria-label="Close">×</button>
            </div>
            <form onSubmit={(e) => void handleSubmitPack(e)} className="adm-form">
              <div className="adm-form-pair">
                <label className="adm-field">
                  <span className="adm-field__label">Pack title</span>
                  <input type="text" maxLength={50} value={title} onChange={(e) => setTitle(e.target.value)} placeholder="e.g. Eid Celebration" required />
                </label>
                <label className="adm-field">
                  <span className="adm-field__label">Lobby category</span>
                  <input type="text" maxLength={40} value={category} onChange={(e) => setCategory(e.target.value)} placeholder="e.g. Eid Special" />
                </label>
              </div>
              <div className="adm-form-pair">
                <label className="adm-field">
                  <span className="adm-field__label">Badge label</span>
                  <input type="text" maxLength={24} value={badgeLabel} onChange={(e) => setBadgeLabel(e.target.value)} placeholder="Festival" />
                </label>
                <label className="adm-field">
                  <span className="adm-field__label">Emoji &amp; color</span>
                  <div className="adm-color-field__inputs">
                    <input type="text" maxLength={8} value={emoji} onChange={(e) => setEmoji(e.target.value)} style={{ width: 64, textAlign: 'center' }} />
                    <input type="color" value={accentColor} onChange={(e) => setAccentColor(e.target.value)} />
                  </div>
                </label>
              </div>
              <label className="adm-field">
                <span className="adm-field__label">Description</span>
                <input type="text" maxLength={120} value={description} onChange={(e) => setDescription(e.target.value)} placeholder="Short tagline for players" />
              </label>
              <label className="adm-field">
                <span className="adm-field__label">Linked theme (optional)</span>
                <select value={themeId} onChange={(e) => setThemeId(e.target.value)}>
                  <option value="">None</option>
                  {themes.map((t) => (
                    <option key={t.id} value={t.id}>{t.accentEmoji} {t.name}</option>
                  ))}
                </select>
              </label>
              <div className="adm-form-pair">
                <label className="adm-field">
                  <span className="adm-field__label">Starts at (optional)</span>
                  <input type="datetime-local" value={startsAt} onChange={(e) => setStartsAt(e.target.value)} />
                </label>
                <label className="adm-field">
                  <span className="adm-field__label">Ends at (optional)</span>
                  <input type="datetime-local" value={endsAt} onChange={(e) => setEndsAt(e.target.value)} />
                </label>
              </div>
              <label className="adm-toggle">
                <input type="checkbox" checked={isFeatured} onChange={(e) => setIsFeatured(e.target.checked)} />
                <span>Feature this pack at the top of the Lobby</span>
              </label>
              {packError && <p className="adm-form-error" role="alert">{packError}</p>}
              <div className="adm-modal__actions">
                <button type="button" className="adm-btn adm-btn--ghost" onClick={() => setEditingPack(null)}>Cancel</button>
                <button type="submit" className="adm-btn adm-btn--primary" disabled={busy}>
                  {busy ? 'Saving…' : 'Save pack'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Pack Words Manager Modal */}
      {managingPack && (
        <div
          className="adm-modal-backdrop"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) setManagingPackId(null);
          }}
        >
          <div className="adm-modal adm-modal--wide" role="dialog" aria-modal="true" aria-labelledby="adm-pack-words-title">
            <div className="adm-modal__head">
              <h2 id="adm-pack-words-title">{managingPack.emoji} {managingPack.title} Words</h2>
              <button type="button" className="adm-icon-btn" onClick={() => setManagingPackId(null)} aria-label="Close">×</button>
            </div>

            <form onSubmit={(e) => void handleQuickAddWord(e)} className="adm-pack-add-row">
              <input
                type="text"
                value={wordA}
                onChange={(e) => setWordA(e.target.value)}
                placeholder="Word A"
                required
                data-testid="pack-word-a"
              />
              <input
                type="text"
                value={wordB}
                onChange={(e) => setWordB(e.target.value)}
                placeholder="Word B"
                required
                data-testid="pack-word-b"
              />
              <button type="submit" className="adm-btn adm-btn--primary" disabled={busy} data-testid="pack-word-add-btn">
                + Add
              </button>
            </form>
            {wordError && <p className="adm-form-error" role="alert">{wordError}</p>}

            <ul className="adm-preview-list">
              {packWords.length === 0 ? (
                <li className="adm-preview-row"><span>No words in this pack yet — add your first pair above!</span></li>
              ) : (
                packWords.map((w) => (
                  <li key={w.id} className="adm-preview-row">
                    <div>
                      <strong>{w.a} / {w.b}</strong>
                      <span>{w.isActive ? 'Active' : 'Hidden'}</span>
                    </div>
                    <button
                      type="button"
                      className="adm-mini-btn adm-mini-btn--danger"
                      onClick={() => void onDeleteWord(w)}
                    >
                      Remove
                    </button>
                  </li>
                ))
              )}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}
