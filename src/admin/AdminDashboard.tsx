import { useCallback, useEffect, useMemo, useRef, useState, type FormEvent } from 'react';
import { logo } from '../assets';
import { ALL_CATEGORY } from '../logic/constants';
import {
  addWordPair,
  bulkAddWordPairs,
  deleteWordPair,
  loadAdminWords,
  resetWordDefaults,
  updateWordPair,
} from './adminApi';
import {
  activateTheme,
  deleteSpecialPack,
  deleteTheme,
  duplicateTheme,
  loadAdminSpecials,
  loadAdminThemes,
  mergeLocalSpecialSeedWords,
  saveSpecialPack,
  saveTheme,
  toggleSpecialPack,
} from './themeApi';
import { SpecialsPanel } from './SpecialsPanel';
import { ThemesStudioPanel } from './ThemesStudioPanel';
import { applyThemeToDocument, resolveActiveTheme } from '../theme/themeEngine';
import type { SaveSpecialPackInput, SaveThemeInput, SpecialPack, ThemeDefinition } from '../theme/themeTypes';
import type {
  AdminTab,
  ManagedWordPair,
  SyncSource,
  WordSortField,
  WordStatusFilter,
} from './adminTypes';
import {
  MAX_CATEGORY_LENGTH,
  MAX_WORD_LENGTH,
  computeWordStats,
  exportWordsAsCsv,
  exportWordsAsJson,
  extractCategories,
  filterAndSortWords,
  parseBulkInput,
  validateWordInput,
} from './wordCatalog';
import './admin.css';

interface AdminDashboardProps {
  onExit: () => void;
  onCatalogChanged?: (words: Array<{ category: string; a: string; b: string }>) => void;
  onThemeChanged?: (theme: ThemeDefinition) => void;
  onSpecialsChanged?: (specials: SpecialPack[]) => void;
}

interface ToastState {
  id: number;
  kind: 'ok' | 'error' | 'info';
  message: string;
  undoLabel?: string;
  onUndo?: () => void;
}

interface WordModalState {
  mode: 'create' | 'edit';
  item?: ManagedWordPair;
}

const SYNC_META: Record<SyncSource, { label: string; detail: string; tone: 'mint' | 'yellow' | 'lavender' }> = {
  'server-cloud': {
    label: 'Cloud synced',
    detail: 'Connected to server + Supabase',
    tone: 'mint',
  },
  'server-memory': {
    label: 'Server live',
    detail: 'Synced in server memory (set Supabase env to persist)',
    tone: 'yellow',
  },
  local: {
    label: 'Local mode',
    detail: 'Server offline — changes save on this device',
    tone: 'lavender',
  },
};

function downloadFile(filename: string, content: string, mime: string) {
  const blob = new Blob([content], { type: mime });
  const url = URL.createObjectURL(blob);
  const a = document.createElement('a');
  a.href = url;
  a.download = filename;
  document.body.appendChild(a);
  a.click();
  a.remove();
  URL.revokeObjectURL(url);
}

function formatDateShort(iso: string): string {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return '—';
  return new Intl.DateTimeFormat(undefined, { month: 'short', day: 'numeric' }).format(ms);
}

export function AdminDashboard({
  onExit,
  onCatalogChanged,
  onThemeChanged,
  onSpecialsChanged,
}: AdminDashboardProps) {
  const [tab, setTab] = useState<AdminTab>('words');
  const [words, setWords] = useState<ManagedWordPair[]>([]);
  const [themes, setThemes] = useState<ThemeDefinition[]>([]);
  const [specials, setSpecials] = useState<SpecialPack[]>([]);
  const [activeThemeId, setActiveThemeId] = useState<string | null>(null);
  const [source, setSource] = useState<SyncSource>('local');
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  // Filters
  const [search, setSearch] = useState('');
  const [categoryFilter, setCategoryFilter] = useState<string>(ALL_CATEGORY);
  const [statusFilter, setStatusFilter] = useState<WordStatusFilter>('all');
  const [sortBy, setSortBy] = useState<WordSortField>('updatedAt');
  const [sortDir, setSortDir] = useState<'asc' | 'desc'>('desc');

  // Modals & forms
  const [modal, setModal] = useState<WordModalState | null>(null);
  const [formCategory, setFormCategory] = useState('');
  const [formA, setFormA] = useState('');
  const [formB, setFormB] = useState('');
  const [formActive, setFormActive] = useState(true);
  const [formError, setFormError] = useState<string | null>(null);

  // Bulk import
  const [bulkText, setBulkText] = useState('');
  const [bulkBusy, setBulkBusy] = useState(false);
  const fileInputRef = useRef<HTMLInputElement | null>(null);

  // Reset confirmation
  const [confirmReset, setConfirmReset] = useState(false);

  // Toast
  const [toast, setToast] = useState<ToastState | null>(null);
  const toastTimer = useRef<number | undefined>(undefined);
  const firstInputRef = useRef<HTMLInputElement | null>(null);

  const showToast = useCallback((next: Omit<ToastState, 'id'>) => {
    window.clearTimeout(toastTimer.current);
    setToast({ ...next, id: Date.now() });
    toastTimer.current = window.setTimeout(() => setToast(null), next.onUndo ? 6000 : 3200);
  }, []);

  useEffect(() => () => window.clearTimeout(toastTimer.current), []);

  const notifyParent = useCallback(
    (items: ManagedWordPair[]) => {
      if (!onCatalogChanged) return;
      const active = items.filter((w) => w.isActive).map((w) => ({ category: w.category, a: w.a, b: w.b }));
      if (active.length > 0) onCatalogChanged(active);
    },
    [onCatalogChanged],
  );

  const refresh = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const loaded = await loadAdminWords();
      const hydratedWords =
        loaded.source === 'local' ? mergeLocalSpecialSeedWords(loaded.data.words) : loaded.data.words;
      setWords(hydratedWords);
      setSource(loaded.source);
      notifyParent(hydratedWords);

      const [loadedThemes, loadedSpecials] = await Promise.all([
        loadAdminThemes(loaded.source),
        loadAdminSpecials(loaded.source, hydratedWords),
      ]);
      const resolved = resolveActiveTheme(loadedThemes);
      setThemes(loadedThemes);
      setActiveThemeId(resolved.id);
      setSpecials(loadedSpecials);
      onThemeChanged?.(resolved);
      onSpecialsChanged?.(loadedSpecials.filter((s) => s.isCurrentlyLive));
    } catch (err) {
      setLoadError(err instanceof Error ? err.message : 'Could not load word catalog.');
    } finally {
      setLoading(false);
    }
  }, [notifyParent, onThemeChanged, onSpecialsChanged]);

  useEffect(() => {
    void refresh();
  }, [refresh]);

  useEffect(() => {
    if (modal && firstInputRef.current) {
      firstInputRef.current.focus();
    }
  }, [modal]);

  useEffect(() => {
    if (!modal && !confirmReset) return;
    const onKey = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        setModal(null);
        setConfirmReset(false);
      }
    };
    window.addEventListener('keydown', onKey);
    return () => window.removeEventListener('keydown', onKey);
  }, [modal, confirmReset]);

  const stats = useMemo(() => computeWordStats(words), [words]);
  const categories = useMemo(() => extractCategories(words), [words]);

  const visibleWords = useMemo(
    () =>
      filterAndSortWords(words, {
        search,
        category: categoryFilter,
        status: statusFilter,
        sortBy,
        sortDir,
      }),
    [words, search, categoryFilter, statusFilter, sortBy, sortDir],
  );

  const bulkPreview = useMemo(() => parseBulkInput(bulkText, words), [bulkText, words]);
  const validBulkRows = useMemo(() => bulkPreview.filter((r) => !r.error), [bulkPreview]);
  const errorBulkRows = useMemo(() => bulkPreview.filter((r) => Boolean(r.error)), [bulkPreview]);

  const openCreateModal = (presetCategory?: string) => {
    setFormCategory(presetCategory && presetCategory !== ALL_CATEGORY ? presetCategory : '');
    setFormA('');
    setFormB('');
    setFormActive(true);
    setFormError(null);
    setModal({ mode: 'create' });
  };

  const openEditModal = (item: ManagedWordPair) => {
    setFormCategory(item.category);
    setFormA(item.a);
    setFormB(item.b);
    setFormActive(item.isActive);
    setFormError(null);
    setModal({ mode: 'edit', item });
  };

  const handleSubmitWord = async (e: FormEvent) => {
    e.preventDefault();
    if (!modal || busy) return;

    const excludeId = modal.mode === 'edit' ? modal.item?.id : undefined;
    const check = validateWordInput(
      { category: formCategory, a: formA, b: formB },
      formActive ? words : [],
      excludeId,
    );
    if (formActive && !check.ok) {
      setFormError(check.error);
      return;
    }

    setBusy(true);
    setFormError(null);
    try {
      if (modal.mode === 'create') {
        const res = await addWordPair({ category: formCategory, a: formA, b: formB }, source, words);
        setWords(res.items);
        setSource(res.source);
        notifyParent(res.items);
        setModal(null);
        showToast({ kind: 'ok', message: `Added "${res.created.a} / ${res.created.b}" to ${res.created.category}` });
      } else if (modal.item) {
        const res = await updateWordPair(
          modal.item.id,
          { category: formCategory, a: formA, b: formB, isActive: formActive },
          source,
          words,
        );
        setWords(res.items);
        setSource(res.source);
        notifyParent(res.items);
        setModal(null);
        showToast({ kind: 'ok', message: `Updated "${res.updated.a} / ${res.updated.b}"` });
      }
    } catch (err) {
      setFormError(err instanceof Error ? err.message : 'Could not save word pair.');
    } finally {
      setBusy(false);
    }
  };

  const handleToggleActive = async (item: ManagedWordPair) => {
    if (busy) return;
    setBusy(true);
    try {
      const nextActive = !item.isActive;
      const res = await updateWordPair(item.id, { isActive: nextActive }, source, words);
      setWords(res.items);
      notifyParent(res.items);
      showToast({
        kind: 'info',
        message: nextActive ? `Restored "${item.a} / ${item.b}"` : `Hidden "${item.a} / ${item.b}" from play`,
        undoLabel: 'Undo',
        onUndo: () => {
          void updateWordPair(item.id, { isActive: item.isActive }, source, res.items)
            .then((restored) => {
              setWords(restored.items);
              notifyParent(restored.items);
            })
            .catch(() => {});
        },
      });
    } catch (err) {
      showToast({ kind: 'error', message: err instanceof Error ? err.message : 'Could not update word status.' });
    } finally {
      setBusy(false);
    }
  };

  const handleDelete = async (item: ManagedWordPair) => {
    if (busy) return;
    setBusy(true);
    try {
      const res = await deleteWordPair(item.id, source, words);
      setWords(res.items);
      notifyParent(res.items);
      showToast({
        kind: 'info',
        message: res.result.removedPermanently
          ? `Deleted "${item.a} / ${item.b}"`
          : `Removed "${item.a} / ${item.b}" (can be restored)`,
        undoLabel: 'Undo',
        onUndo: () => {
          if (res.result.removedPermanently) {
            void addWordPair({ category: item.category, a: item.a, b: item.b }, source, res.items)
              .then((restored) => {
                setWords(restored.items);
                notifyParent(restored.items);
                showToast({ kind: 'ok', message: `Restored "${item.a} / ${item.b}"` });
              })
              .catch(() => {});
          } else {
            void updateWordPair(item.id, { isActive: true }, source, res.items)
              .then((restored) => {
                setWords(restored.items);
                notifyParent(restored.items);
                showToast({ kind: 'ok', message: `Restored "${item.a} / ${item.b}"` });
              })
              .catch(() => {});
          }
        },
      });
    } catch (err) {
      showToast({ kind: 'error', message: err instanceof Error ? err.message : 'Could not remove word pair.' });
    } finally {
      setBusy(false);
    }
  };

  const handleBulkImport = async () => {
    if (bulkBusy || validBulkRows.length === 0) return;
    setBulkBusy(true);
    try {
      const res = await bulkAddWordPairs(
        validBulkRows.map((r) => ({ category: r.category, a: r.a, b: r.b })),
        source,
        words,
      );
      setWords(res.items);
      setSource(res.source);
      notifyParent(res.items);
      setBulkText('');
      showToast({
        kind: 'ok',
        message: `Imported ${res.result.addedCount} word pair${res.result.addedCount === 1 ? '' : 's'}${res.result.skippedCount > 0 ? ` (${res.result.skippedCount} skipped)` : ''}`,
      });
      setTab('words');
    } catch (err) {
      showToast({ kind: 'error', message: err instanceof Error ? err.message : 'Bulk import failed.' });
    } finally {
      setBulkBusy(false);
    }
  };

  const handleResetDefaults = async () => {
    if (busy) return;
    setBusy(true);
    setConfirmReset(false);
    try {
      const res = await resetWordDefaults(source, words);
      setWords(res.items);
      setSource(res.source);
      notifyParent(res.items);
      showToast({
        kind: 'ok',
        message:
          res.result.restoredCount > 0
            ? `Restored ${res.result.restoredCount} built-in word pair${res.result.restoredCount === 1 ? '' : 's'}`
            : 'All built-in word pairs are already active',
      });
    } catch (err) {
      showToast({ kind: 'error', message: err instanceof Error ? err.message : 'Could not restore defaults.' });
    } finally {
      setBusy(false);
    }
  };

  const handleSaveTheme = async (input: SaveThemeInput, existingId: string | null) => {
    setBusy(true);
    try {
      const next = await saveTheme(input, existingId, source, themes);
      setThemes(next);
      const resolved = resolveActiveTheme(next);
      setActiveThemeId(resolved.id);
      applyThemeToDocument(resolved);
      onThemeChanged?.(resolved);
      showToast({ kind: 'ok', message: existingId ? `Updated "${input.name}"` : `Created theme "${input.name}"` });
    } finally {
      setBusy(false);
    }
  };

  const handleActivateTheme = async (id: string) => {
    setBusy(true);
    try {
      const res = await activateTheme(id, source, themes);
      setThemes(res.themes);
      setActiveThemeId(res.active.id);
      applyThemeToDocument(res.active);
      onThemeChanged?.(res.active);
      showToast({ kind: 'ok', message: `Theme "${res.active.name}" is now live!` });
    } catch (err) {
      showToast({ kind: 'error', message: err instanceof Error ? err.message : 'Could not activate theme.' });
    } finally {
      setBusy(false);
    }
  };

  const handleDuplicateTheme = async (id: string) => {
    setBusy(true);
    try {
      const next = await duplicateTheme(id, source, themes);
      setThemes(next);
      showToast({ kind: 'ok', message: 'Theme duplicated' });
    } catch (err) {
      showToast({ kind: 'error', message: err instanceof Error ? err.message : 'Could not clone theme.' });
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteTheme = async (id: string) => {
    setBusy(true);
    try {
      const next = await deleteTheme(id, source, themes);
      setThemes(next);
      const resolved = resolveActiveTheme(next);
      setActiveThemeId(resolved.id);
      applyThemeToDocument(resolved);
      onThemeChanged?.(resolved);
      showToast({ kind: 'info', message: 'Theme deleted' });
    } catch (err) {
      showToast({ kind: 'error', message: err instanceof Error ? err.message : 'Could not delete theme.' });
    } finally {
      setBusy(false);
    }
  };

  const handleSaveSpecialPack = async (input: SaveSpecialPackInput, existingId: string | null) => {
    setBusy(true);
    try {
      const next = await saveSpecialPack(input, existingId, source, specials);
      setSpecials(next);
      onSpecialsChanged?.(next.filter((s) => s.isCurrentlyLive));
      showToast({ kind: 'ok', message: existingId ? `Updated "${input.title}"` : `Created "${input.title}" pack` });
    } finally {
      setBusy(false);
    }
  };

  const handleToggleSpecialPack = async (id: string) => {
    setBusy(true);
    try {
      const next = await toggleSpecialPack(id, source, specials);
      setSpecials(next);
      onSpecialsChanged?.(next.filter((s) => s.isCurrentlyLive));
      showToast({ kind: 'info', message: 'Special pack status updated' });
    } catch (err) {
      showToast({ kind: 'error', message: err instanceof Error ? err.message : 'Could not toggle special pack.' });
    } finally {
      setBusy(false);
    }
  };

  const handleDeleteSpecialPack = async (id: string) => {
    setBusy(true);
    try {
      const next = await deleteSpecialPack(id, source, specials);
      setSpecials(next);
      onSpecialsChanged?.(next.filter((s) => s.isCurrentlyLive));
      showToast({ kind: 'info', message: 'Special pack removed' });
    } catch (err) {
      showToast({ kind: 'error', message: err instanceof Error ? err.message : 'Could not delete special pack.' });
    } finally {
      setBusy(false);
    }
  };

  const handleAddWordToPack = async (pack: SpecialPack, a: string, b: string) => {
    setBusy(true);
    try {
      const res = await addWordPair({ category: pack.category, a, b, packId: pack.id }, source, words);
      setWords(res.items);
      setSource(res.source);
      notifyParent(res.items);
      showToast({ kind: 'ok', message: `Added "${res.created.a} / ${res.created.b}" to ${pack.title}` });
    } finally {
      setBusy(false);
    }
  };

  const handleSort = (field: WordSortField) => {
    if (sortBy === field) {
      setSortDir((prev) => (prev === 'asc' ? 'desc' : 'asc'));
    } else {
      setSortBy(field);
      setSortDir(field === 'updatedAt' ? 'desc' : 'asc');
    }
  };

  const handleFileUpload = (file: File | undefined) => {
    if (!file) return;
    const reader = new FileReader();
    reader.onload = () => {
      if (typeof reader.result === 'string') {
        setBulkText(reader.result);
      }
    };
    reader.readAsText(file);
  };

  const clearFilters = () => {
    setSearch('');
    setCategoryFilter(ALL_CATEGORY);
    setStatusFilter('all');
  };

  const hasActiveFilters = search.trim().length > 0 || categoryFilter !== ALL_CATEGORY || statusFilter !== 'all';
  const syncInfo = SYNC_META[source];
  const maxCategoryCount = Math.max(1, ...stats.categoryCounts.map((c) => c.totalCount));

  return (
    <div className="adm-shell">
      {/* Desktop sidebar */}
      <aside className="adm-sidebar" aria-label="Backoffice navigation">
        <div className="adm-brand">
          <img src={logo} alt="Mr. White" className="adm-brand__logo" draggable={false} />
          <div className="adm-brand__meta">
            <span className="adm-brand__title">Backoffice</span>
            <span className="adm-brand__sub">Studio · Phase 2</span>
          </div>
        </div>

        <nav className="adm-nav">
          <button
            type="button"
            className={`adm-nav__item ${tab === 'overview' ? 'is-active' : ''}`}
            onClick={() => setTab('overview')}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M4 13h6V4H4v9Zm0 7h6v-5H4v5Zm10 0h6V11h-6v9Zm0-16v5h6V4h-6Z" />
            </svg>
            <span>Overview</span>
          </button>
          <button
            type="button"
            className={`adm-nav__item ${tab === 'words' ? 'is-active' : ''}`}
            onClick={() => setTab('words')}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M4 6h16v2H4V6Zm0 5h16v2H4v-2Zm0 5h10v2H4v-2Z" />
            </svg>
            <span>Word Bank</span>
            <span className="adm-nav__count">{stats.activePairs}</span>
          </button>
          <button
            type="button"
            className={`adm-nav__item ${tab === 'import' ? 'is-active' : ''}`}
            onClick={() => setTab('import')}
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M12 3v10.17l3.59-3.58L17 11l-5 5-5-5 1.41-1.41L11 13.17V3h1ZM5 19h14v2H5v-2Z" />
            </svg>
            <span>Import &amp; Export</span>
          </button>

          <div className="adm-nav__divider">Creative Studio</div>
          <button
            type="button"
            className={`adm-nav__item ${tab === 'themes' ? 'is-active' : ''}`}
            onClick={() => setTab('themes')}
            data-testid="nav-themes-btn"
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M12 3a9 9 0 0 0 0 18c1.1 0 2-.9 2-2 0-.5-.2-1-.5-1.3-.3-.3-.5-.8-.5-1.2 0-1.1.9-2 2-2h2.2c2.1 0 3.8-1.7 3.8-3.8C21 6.5 17 3 12 3Zm-5.5 9A1.5 1.5 0 1 1 8 10.5 1.5 1.5 0 0 1 6.5 12Zm3-4A1.5 1.5 0 1 1 11 6.5 1.5 1.5 0 0 1 9.5 8Zm5 0A1.5 1.5 0 1 1 16 6.5 1.5 1.5 0 0 1 14.5 8Zm3 4A1.5 1.5 0 1 1 19 10.5 1.5 1.5 0 0 1 17.5 12Z" />
            </svg>
            <span>Themes Studio</span>
            <span className="adm-nav__count">{themes.length}</span>
          </button>
          <button
            type="button"
            className={`adm-nav__item ${tab === 'specials' ? 'is-active' : ''}`}
            onClick={() => setTab('specials')}
            data-testid="nav-specials-btn"
          >
            <svg viewBox="0 0 24 24" aria-hidden="true">
              <path d="M12 2l2.4 6.6L21 11l-6.6 2.4L12 20l-2.4-6.6L3 11l6.6-2.4L12 2Z" />
            </svg>
            <span>Festivals</span>
            <span className="adm-nav__count">{specials.filter((s) => s.isCurrentlyLive).length}</span>
          </button>
        </nav>

        <div className="adm-sidebar__foot">
          <div className={`adm-sync-card adm-sync-card--${syncInfo.tone}`}>
            <span className="adm-sync-dot" aria-hidden="true" />
            <div>
              <strong>{syncInfo.label}</strong>
              <p>{syncInfo.detail}</p>
            </div>
          </div>
          <button type="button" className="adm-btn adm-btn--ghost adm-btn--full" onClick={onExit}>
            ‹ Back to Game
          </button>
        </div>
      </aside>

      {/* Main workspace */}
      <div className="adm-main">
        <header className="adm-topbar">
          <div className="adm-topbar__left">
            <button
              type="button"
              className="adm-icon-btn adm-mobile-only"
              onClick={onExit}
              aria-label="Back to game"
            >
              ‹
            </button>
            <div>
              <h1 className="adm-topbar__title">
                {tab === 'overview' && 'Catalog Overview'}
                {tab === 'words' && 'Word Bank'}
                {tab === 'themes' && 'Themes Studio'}
                {tab === 'specials' && 'Festivals & Specials'}
                {tab === 'import' && 'Import & Export'}
              </h1>
              <p className="adm-topbar__sub">
                <span className={`adm-inline-dot adm-inline-dot--${syncInfo.tone}`} aria-hidden="true" />
                {syncInfo.label} · {stats.activePairs} active pairs
              </p>
            </div>
          </div>

          <div className="adm-topbar__right">
            <button
              type="button"
              className="adm-btn adm-btn--ghost adm-desktop-only"
              onClick={() => void refresh()}
              disabled={loading}
              aria-label="Refresh catalog"
            >
              {loading ? 'Syncing…' : 'Refresh'}
            </button>
            <button
              type="button"
              className="adm-btn adm-btn--primary"
              onClick={() => openCreateModal(categoryFilter)}
              data-testid="admin-add-word-btn"
            >
              + Add Word
            </button>
          </div>
        </header>

        <main className="adm-content">
          {loadError && (
            <div className="adm-banner adm-banner--error" role="alert">
              <span>{loadError}</span>
              <button type="button" className="adm-btn adm-btn--sm adm-btn--ghost" onClick={() => void refresh()}>
                Retry
              </button>
            </div>
          )}

          {/* Overview Tab */}
          {tab === 'overview' && (
            <div className="adm-stack">
              <section className="adm-kpi-grid" aria-label="Catalog metrics">
                <article className="adm-kpi adm-kpi--mint">
                  <span className="adm-kpi__label">Active pairs</span>
                  <strong className="adm-kpi__value">{stats.activePairs}</strong>
                  <span className="adm-kpi__meta">Playable in game right now</span>
                </article>
                <article className="adm-kpi adm-kpi--yellow">
                  <span className="adm-kpi__label">Categories</span>
                  <strong className="adm-kpi__value">{stats.categoriesCount}</strong>
                  <span className="adm-kpi__meta">Distinct active topic packs</span>
                </article>
                <article className="adm-kpi adm-kpi--lavender">
                  <span className="adm-kpi__label">Custom added</span>
                  <strong className="adm-kpi__value">{stats.customPairs}</strong>
                  <span className="adm-kpi__meta">Added via backoffice</span>
                </article>
                <article className="adm-kpi adm-kpi--coral">
                  <span className="adm-kpi__label">Hidden / removed</span>
                  <strong className="adm-kpi__value">{stats.inactivePairs}</strong>
                  <span className="adm-kpi__meta">Excluded from new deals</span>
                </article>
              </section>

              <div className="adm-overview-grid">
                <section className="adm-panel">
                  <div className="adm-panel__head">
                    <h2>Category breakdown</h2>
                    <button type="button" className="adm-link-btn" onClick={() => setTab('words')}>
                      View all ›
                    </button>
                  </div>
                  <ul className="adm-bars">
                    {stats.categoryCounts.map((cat) => (
                      <li key={cat.category} className="adm-bar-row">
                        <button
                          type="button"
                          className="adm-bar-row__btn"
                          onClick={() => {
                            setCategoryFilter(cat.category);
                            setStatusFilter('all');
                            setTab('words');
                          }}
                        >
                          <div className="adm-bar-row__labels">
                            <span className="adm-bar-row__name">{cat.category}</span>
                            <span className="adm-bar-row__count">
                              {cat.activeCount} active
                              {cat.inactiveCount > 0 ? ` · ${cat.inactiveCount} hidden` : ''}
                            </span>
                          </div>
                          <div className="adm-bar-track">
                            <div
                              className="adm-bar-fill"
                              style={{ width: `${Math.max(4, (cat.activeCount / maxCategoryCount) * 100)}%` }}
                            />
                          </div>
                        </button>
                      </li>
                    ))}
                  </ul>
                </section>

                <section className="adm-panel adm-stack-sm">
                  <div className="adm-panel__head">
                    <h2>Quick actions</h2>
                  </div>
                  <button
                    type="button"
                    className="adm-action-tile"
                    onClick={() => openCreateModal()}
                  >
                    <strong>+ Add a word pair</strong>
                    <span>Create Civilian &amp; Undercover words in any category.</span>
                  </button>
                  <button
                    type="button"
                    className="adm-action-tile"
                    onClick={() => setTab('import')}
                  >
                    <strong>Bulk import CSV or JSON</strong>
                    <span>Paste dozens of pairs with live duplicate checking.</span>
                  </button>
                  <button
                    type="button"
                    className="adm-action-tile"
                    onClick={() => downloadFile('mr-white-words.json', exportWordsAsJson(words), 'application/json')}
                  >
                    <strong>Download JSON backup</strong>
                    <span>Export {words.length} pairs for safe keeping or sharing.</span>
                  </button>
                  <button
                    type="button"
                    className="adm-action-tile adm-action-tile--warn"
                    onClick={() => setConfirmReset(true)}
                  >
                    <strong>Restore built-in defaults</strong>
                    <span>Bring back any hidden or edited default words.</span>
                  </button>
                </section>
              </div>
            </div>
          )}

          {/* Word Bank Tab */}
          {tab === 'words' && (
            <div className="adm-stack">
              <section className="adm-controls" aria-label="Filter word pairs">
                <div className="adm-search-row">
                  <div className="adm-search">
                    <svg viewBox="0 0 24 24" aria-hidden="true">
                      <path d="M10.5 3a7.5 7.5 0 0 1 5.93 12.1l4.23 4.24-1.42 1.42-4.24-4.23A7.5 7.5 0 1 1 10.5 3Zm0 2a5.5 5.5 0 1 0 0 11 5.5 5.5 0 0 0 0-11Z" />
                    </svg>
                    <input
                      type="search"
                      value={search}
                      onChange={(e) => setSearch(e.target.value)}
                      placeholder="Search word A, word B, or category…"
                      aria-label="Search words"
                      data-testid="admin-search-input"
                    />
                    {search && (
                      <button
                        type="button"
                        className="adm-search__clear"
                        onClick={() => setSearch('')}
                        aria-label="Clear search"
                      >
                        ×
                      </button>
                    )}
                  </div>

                  <select
                    className="adm-select"
                    value={statusFilter}
                    onChange={(e) => setStatusFilter(e.target.value as WordStatusFilter)}
                    aria-label="Filter by status"
                  >
                    <option value="all">All status ({stats.totalPairs})</option>
                    <option value="active">Active ({stats.activePairs})</option>
                    <option value="inactive">Hidden ({stats.inactivePairs})</option>
                    <option value="custom">Custom ({stats.customPairs})</option>
                    <option value="builtin">Built-in ({stats.builtinPairs})</option>
                  </select>
                </div>

                <div className="adm-chip-scroll" role="group" aria-label="Category filter">
                  {[ALL_CATEGORY, ...categories].map((cat) => {
                    const selected = categoryFilter === cat;
                    return (
                      <button
                        key={cat}
                        type="button"
                        className={`adm-chip ${selected ? 'is-selected' : ''}`}
                        aria-pressed={selected}
                        onClick={() => setCategoryFilter(cat)}
                      >
                        {cat}
                      </button>
                    );
                  })}
                </div>
              </section>

              <div className="adm-results-meta">
                <span>
                  Showing <strong>{visibleWords.length}</strong> of {words.length} pairs
                </span>
                {hasActiveFilters && (
                  <button type="button" className="adm-link-btn" onClick={clearFilters}>
                    Clear filters
                  </button>
                )}
              </div>

              {loading && words.length === 0 ? (
                <div className="adm-empty">
                  <p>Loading word catalog…</p>
                </div>
              ) : visibleWords.length === 0 ? (
                <div className="adm-empty">
                  <h3>No word pairs match</h3>
                  <p>Try broadening your search, or add a brand new pair right now.</p>
                  <div className="adm-empty__actions">
                    {hasActiveFilters && (
                      <button type="button" className="adm-btn adm-btn--ghost" onClick={clearFilters}>
                        Clear filters
                      </button>
                    )}
                    <button type="button" className="adm-btn adm-btn--primary" onClick={() => openCreateModal(categoryFilter)}>
                      + Add Word Pair
                    </button>
                  </div>
                </div>
              ) : (
                <>
                  {/* Desktop Table */}
                  <div className="adm-table-wrap adm-desktop-only">
                    <table className="adm-table">
                      <thead>
                        <tr>
                          <th>
                            <button type="button" className="adm-sort-btn" onClick={() => handleSort('a')}>
                              Word A {sortBy === 'a' ? (sortDir === 'asc' ? '↑' : '↓') : ''}
                            </button>
                          </th>
                          <th>
                            <button type="button" className="adm-sort-btn" onClick={() => handleSort('b')}>
                              Word B {sortBy === 'b' ? (sortDir === 'asc' ? '↑' : '↓') : ''}
                            </button>
                          </th>
                          <th>
                            <button type="button" className="adm-sort-btn" onClick={() => handleSort('category')}>
                              Category {sortBy === 'category' ? (sortDir === 'asc' ? '↑' : '↓') : ''}
                            </button>
                          </th>
                          <th>Source</th>
                          <th>Status</th>
                          <th>
                            <button type="button" className="adm-sort-btn" onClick={() => handleSort('updatedAt')}>
                              Updated {sortBy === 'updatedAt' ? (sortDir === 'asc' ? '↑' : '↓') : ''}
                            </button>
                          </th>
                          <th className="adm-th-actions">Actions</th>
                        </tr>
                      </thead>
                      <tbody>
                        {visibleWords.map((item) => (
                          <tr key={item.id} className={!item.isActive ? 'is-inactive' : undefined}>
                            <td className="adm-word-cell">{item.a}</td>
                            <td className="adm-word-cell">{item.b}</td>
                            <td>
                              <span className="adm-tag">{item.category}</span>
                            </td>
                            <td>
                              <span className={`adm-badge ${item.isBuiltin ? 'adm-badge--muted' : 'adm-badge--lavender'}`}>
                                {item.isBuiltin ? 'Built-in' : 'Custom'}
                              </span>
                            </td>
                            <td>
                              <span className={`adm-badge ${item.isActive ? 'adm-badge--mint' : 'adm-badge--coral'}`}>
                                {item.isActive ? 'Active' : 'Hidden'}
                              </span>
                            </td>
                            <td className="adm-date-cell">{formatDateShort(item.updatedAt)}</td>
                            <td>
                              <div className="adm-row-actions">
                                <button
                                  type="button"
                                  className="adm-mini-btn"
                                  onClick={() => openEditModal(item)}
                                  aria-label={`Edit ${item.a} and ${item.b}`}
                                >
                                  Edit
                                </button>
                                <button
                                  type="button"
                                  className="adm-mini-btn"
                                  onClick={() => void handleToggleActive(item)}
                                  aria-label={item.isActive ? `Hide ${item.a} and ${item.b}` : `Restore ${item.a} and ${item.b}`}
                                >
                                  {item.isActive ? 'Hide' : 'Restore'}
                                </button>
                                <button
                                  type="button"
                                  className="adm-mini-btn adm-mini-btn--danger"
                                  onClick={() => void handleDelete(item)}
                                  aria-label={`Remove ${item.a} and ${item.b}`}
                                >
                                  {item.isBuiltin ? 'Remove' : 'Delete'}
                                </button>
                              </div>
                            </td>
                          </tr>
                        ))}
                      </tbody>
                    </table>
                  </div>

                  {/* Mobile Card List */}
                  <ul className="adm-card-list adm-mobile-only" aria-label="Word pairs">
                    {visibleWords.map((item) => (
                      <li key={item.id} className={`adm-word-card ${!item.isActive ? 'is-inactive' : ''}`}>
                        <div className="adm-word-card__top">
                          <span className="adm-tag">{item.category}</span>
                          <div className="adm-word-card__badges">
                            {!item.isBuiltin && <span className="adm-badge adm-badge--lavender">Custom</span>}
                            <span className={`adm-badge ${item.isActive ? 'adm-badge--mint' : 'adm-badge--coral'}`}>
                              {item.isActive ? 'Active' : 'Hidden'}
                            </span>
                          </div>
                        </div>
                        <div className="adm-word-card__pair">
                          <span>{item.a}</span>
                          <span className="adm-word-card__vs" aria-hidden="true">vs</span>
                          <span>{item.b}</span>
                        </div>
                        <div className="adm-word-card__actions">
                          <button type="button" className="adm-mini-btn" onClick={() => openEditModal(item)}>
                            Edit
                          </button>
                          <button type="button" className="adm-mini-btn" onClick={() => void handleToggleActive(item)}>
                            {item.isActive ? 'Hide' : 'Restore'}
                          </button>
                          <button
                            type="button"
                            className="adm-mini-btn adm-mini-btn--danger"
                            onClick={() => void handleDelete(item)}
                          >
                            {item.isBuiltin ? 'Remove' : 'Delete'}
                          </button>
                        </div>
                      </li>
                    ))}
                  </ul>
                </>
              )}
            </div>
          )}

          {/* Bulk Import / Export Tab */}
          {tab === 'import' && (
            <div className="adm-import-grid">
              <section className="adm-panel adm-stack-sm">
                <div className="adm-panel__head">
                  <h2>Bulk import words</h2>
                  <button
                    type="button"
                    className="adm-btn adm-btn--sm adm-btn--ghost"
                    onClick={() => fileInputRef.current?.click()}
                  >
                    Upload file
                  </button>
                  <input
                    ref={fileInputRef}
                    type="file"
                    accept=".csv,.txt,.json"
                    hidden
                    onChange={(e) => {
                      handleFileUpload(e.target.files?.[0]);
                      e.target.value = '';
                    }}
                  />
                </div>
                <p className="adm-hint">
                  Paste CSV lines (<code>category, word A, word B</code>), pipe-separated rows, or a JSON array.
                  Duplicates and invalid rows are flagged before you import.
                </p>
                <textarea
                  className="adm-textarea"
                  rows={8}
                  value={bulkText}
                  onChange={(e) => setBulkText(e.target.value)}
                  placeholder={`Space, comet, asteroid\nSpace, galaxy, nebula\nMovies, director, producer`}
                  aria-label="Bulk word pairs input"
                  data-testid="admin-bulk-textarea"
                />

                {bulkPreview.length > 0 && (
                  <div className="adm-preview-summary">
                    <span className="adm-badge adm-badge--mint">{validBulkRows.length} ready to add</span>
                    {errorBulkRows.length > 0 && (
                      <span className="adm-badge adm-badge--coral">{errorBulkRows.length} skipped</span>
                    )}
                  </div>
                )}

                <div className="adm-inline-actions">
                  <button
                    type="button"
                    className="adm-btn adm-btn--primary"
                    disabled={bulkBusy || validBulkRows.length === 0}
                    onClick={() => void handleBulkImport()}
                    data-testid="admin-bulk-submit-btn"
                  >
                    {bulkBusy ? 'Importing…' : `Import ${validBulkRows.length} pair${validBulkRows.length === 1 ? '' : 's'}`}
                  </button>
                  {bulkText && (
                    <button type="button" className="adm-btn adm-btn--ghost" onClick={() => setBulkText('')}>
                      Clear
                    </button>
                  )}
                </div>

                {bulkPreview.length > 0 && (
                  <ul className="adm-preview-list" aria-label="Import preview">
                    {bulkPreview.slice(0, 40).map((row) => (
                      <li key={row.index} className={`adm-preview-row ${row.error ? 'is-error' : 'is-valid'}`}>
                        <div>
                          <strong>
                            {row.a || '—'} / {row.b || '—'}
                          </strong>
                          <span>{row.category || 'No category'}</span>
                        </div>
                        {row.error ? <em className="adm-preview-err">{row.error}</em> : <em className="adm-preview-ok">Valid</em>}
                      </li>
                    ))}
                  </ul>
                )}
              </section>

              <section className="adm-panel adm-stack-sm">
                <h2>Export &amp; maintenance</h2>
                <p className="adm-hint">
                  Download your current word catalog ({words.length} pairs, {stats.activePairs} active) to back up or share between devices.
                </p>
                <div className="adm-export-buttons">
                  <button
                    type="button"
                    className="adm-btn adm-btn--secondary adm-btn--full"
                    onClick={() => downloadFile('mr-white-words.csv', exportWordsAsCsv(words), 'text/csv;charset=utf-8')}
                  >
                    Export CSV spreadsheet
                  </button>
                  <button
                    type="button"
                    className="adm-btn adm-btn--secondary adm-btn--full"
                    onClick={() => downloadFile('mr-white-words.json', exportWordsAsJson(words), 'application/json')}
                  >
                    Export JSON backup
                  </button>
                </div>

                <hr className="adm-divider" />

                <h3>Restore built-in defaults</h3>
                <p className="adm-hint">
                  Re-activates any hidden default words and restores edited built-in pairs. Your custom words remain untouched.
                </p>
                <button
                  type="button"
                  className="adm-btn adm-btn--danger-outline adm-btn--full"
                  onClick={() => setConfirmReset(true)}
                >
                  Restore built-in words
                </button>
              </section>
            </div>
          )}

          {/* Themes Studio Tab */}
          {tab === 'themes' && (
            <ThemesStudioPanel
              themes={themes}
              activeThemeId={activeThemeId}
              busy={busy}
              onSave={handleSaveTheme}
              onActivate={handleActivateTheme}
              onDuplicate={handleDuplicateTheme}
              onDelete={handleDeleteTheme}
            />
          )}

          {/* Festivals & Special Word Packs Tab */}
          {tab === 'specials' && (
            <SpecialsPanel
              specials={specials}
              themes={themes}
              words={words}
              busy={busy}
              onSavePack={handleSaveSpecialPack}
              onTogglePack={handleToggleSpecialPack}
              onDeletePack={handleDeleteSpecialPack}
              onAddWordToPack={handleAddWordToPack}
              onDeleteWord={handleDelete}
            />
          )}
        </main>
      </div>

      {/* Mobile bottom navigation */}
      <nav className="adm-bottom-nav adm-bottom-nav--5 adm-mobile-only" aria-label="Mobile navigation">
        <button
          type="button"
          className={`adm-bottom-nav__item ${tab === 'overview' ? 'is-active' : ''}`}
          onClick={() => setTab('overview')}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M4 13h6V4H4v9Zm0 7h6v-5H4v5Zm10 0h6V11h-6v9Zm0-16v5h6V4h-6Z" />
          </svg>
          <span>Stats</span>
        </button>
        <button
          type="button"
          className={`adm-bottom-nav__item ${tab === 'words' ? 'is-active' : ''}`}
          onClick={() => setTab('words')}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M4 6h16v2H4V6Zm0 5h16v2H4v-2Zm0 5h10v2H4v-2Z" />
          </svg>
          <span>Words</span>
        </button>
        <button
          type="button"
          className={`adm-bottom-nav__item ${tab === 'themes' ? 'is-active' : ''}`}
          onClick={() => setTab('themes')}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M12 3a9 9 0 0 0 0 18c1.1 0 2-.9 2-2 0-.5-.2-1-.5-1.3-.3-.3-.5-.8-.5-1.2 0-1.1.9-2 2-2h2.2c2.1 0 3.8-1.7 3.8-3.8C21 6.5 17 3 12 3Z" />
          </svg>
          <span>Themes</span>
        </button>
        <button
          type="button"
          className={`adm-bottom-nav__item ${tab === 'specials' ? 'is-active' : ''}`}
          onClick={() => setTab('specials')}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M12 2l2.4 6.6L21 11l-6.6 2.4L12 20l-2.4-6.6L3 11l6.6-2.4L12 2Z" />
          </svg>
          <span>Specials</span>
        </button>
        <button
          type="button"
          className={`adm-bottom-nav__item ${tab === 'import' ? 'is-active' : ''}`}
          onClick={() => setTab('import')}
        >
          <svg viewBox="0 0 24 24" aria-hidden="true">
            <path d="M12 3v10.17l3.59-3.58L17 11l-5 5-5-5 1.41-1.41L11 13.17V3h1ZM5 19h14v2H5v-2Z" />
          </svg>
          <span>Import</span>
        </button>
      </nav>

      {/* Add / Edit Word Modal */}
      {modal && (
        <div
          className="adm-modal-backdrop"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) setModal(null);
          }}
        >
          <div className="adm-modal" role="dialog" aria-modal="true" aria-labelledby="adm-word-modal-title">
            <div className="adm-modal__head">
              <h2 id="adm-word-modal-title">{modal.mode === 'create' ? 'Add word pair' : 'Edit word pair'}</h2>
              <button type="button" className="adm-icon-btn" onClick={() => setModal(null)} aria-label="Close">
                ×
              </button>
            </div>
            <form onSubmit={(e) => void handleSubmitWord(e)} className="adm-form">
              <label className="adm-field">
                <span className="adm-field__label">
                  Category <small>{formCategory.length}/{MAX_CATEGORY_LENGTH}</small>
                </span>
                <input
                  ref={firstInputRef}
                  type="text"
                  list="adm-categories-list"
                  maxLength={MAX_CATEGORY_LENGTH}
                  value={formCategory}
                  onChange={(e) => {
                    setFormCategory(e.target.value);
                    setFormError(null);
                  }}
                  placeholder="e.g. Food, Space, Festivals"
                  required
                  data-testid="admin-input-category"
                />
                <datalist id="adm-categories-list">
                  {categories.map((cat) => (
                    <option key={cat} value={cat} />
                  ))}
                </datalist>
              </label>

              <div className="adm-form-pair">
                <label className="adm-field">
                  <span className="adm-field__label">
                    Word A <small>{formA.length}/{MAX_WORD_LENGTH}</small>
                  </span>
                  <input
                    type="text"
                    maxLength={MAX_WORD_LENGTH}
                    value={formA}
                    onChange={(e) => {
                      setFormA(e.target.value);
                      setFormError(null);
                    }}
                    placeholder="e.g. coffee"
                    required
                    data-testid="admin-input-word-a"
                  />
                </label>

                <label className="adm-field">
                  <span className="adm-field__label">
                    Word B <small>{formB.length}/{MAX_WORD_LENGTH}</small>
                  </span>
                  <input
                    type="text"
                    maxLength={MAX_WORD_LENGTH}
                    value={formB}
                    onChange={(e) => {
                      setFormB(e.target.value);
                      setFormError(null);
                    }}
                    placeholder="e.g. tea"
                    required
                    data-testid="admin-input-word-b"
                  />
                </label>
              </div>

              {modal.mode === 'edit' && (
                <label className="adm-toggle">
                  <input
                    type="checkbox"
                    checked={formActive}
                    onChange={(e) => {
                      setFormActive(e.target.checked);
                      setFormError(null);
                    }}
                  />
                  <span>Active (available to deal in new games)</span>
                </label>
              )}

              {formError && (
                <p className="adm-form-error" role="alert">
                  {formError}
                </p>
              )}

              <div className="adm-modal__actions">
                <button type="button" className="adm-btn adm-btn--ghost" onClick={() => setModal(null)}>
                  Cancel
                </button>
                <button type="submit" className="adm-btn adm-btn--primary" disabled={busy} data-testid="admin-save-word-btn">
                  {busy ? 'Saving…' : modal.mode === 'create' ? 'Add pair' : 'Save changes'}
                </button>
              </div>
            </form>
          </div>
        </div>
      )}

      {/* Reset defaults confirmation modal */}
      {confirmReset && (
        <div
          className="adm-modal-backdrop"
          role="presentation"
          onClick={(e) => {
            if (e.target === e.currentTarget) setConfirmReset(false);
          }}
        >
          <div className="adm-modal adm-modal--sm" role="dialog" aria-modal="true" aria-labelledby="adm-reset-title">
            <h2 id="adm-reset-title">Restore built-in words?</h2>
            <p className="adm-hint">
              This will re-enable any hidden default word pairs and reset edited built-in pairs. Custom words you added will stay safe.
            </p>
            <div className="adm-modal__actions">
              <button type="button" className="adm-btn adm-btn--ghost" onClick={() => setConfirmReset(false)}>
                Cancel
              </button>
              <button type="button" className="adm-btn adm-btn--primary" disabled={busy} onClick={() => void handleResetDefaults()}>
                Restore defaults
              </button>
            </div>
          </div>
        </div>
      )}

      {/* Toast notification with optional Undo */}
      {toast && (
        <div className={`adm-toast adm-toast--${toast.kind}`} role="status" aria-live="polite">
          <span>{toast.message}</span>
          {toast.onUndo && toast.undoLabel && (
            <button
              type="button"
              className="adm-toast__undo"
              onClick={() => {
                const fn = toast.onUndo;
                setToast(null);
                fn?.();
              }}
            >
              {toast.undoLabel}
            </button>
          )}
        </div>
      )}
    </div>
  );
}
