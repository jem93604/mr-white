// Thread-safe dynamic word catalog used by both online rooms and the admin backoffice.
// Always starts seeded with MrWhite.GameCore.Words.All and optionally hydrates/syncs
// with Supabase when persistence is enabled.

using System.Security.Cryptography;
using System.Text;
using MrWhite.GameCore;

namespace MrWhite.Server;

public class WordCatalogService
{
    public const int MaxCategoryLength = 40;
    public const int MaxWordLength = 40;
    public const int MaxBulkItems = 500;

    private readonly object _lock = new object();
    private readonly List<ManagedWordPair> _items = new List<ManagedWordPair>();
    private readonly IPersistenceStore? _store;
    private DateTimeOffset _updatedAt = DateTimeOffset.UtcNow;

    public WordCatalogService(IPersistenceStore? store = null)
    {
        _store = store;
        SeedBuiltinsLocked(DateTimeOffset.UtcNow);
    }

    public bool PersistenceEnabled
    {
        get { return _store != null && _store.IsEnabled; }
    }

    public DateTimeOffset UpdatedAt
    {
        get
        {
            lock (_lock)
            {
                return _updatedAt;
            }
        }
    }

    // Loads rows from Supabase (when configured) and merges them on top of built-in defaults.
    // Built-in pairs not yet present in the database remain active so existing games work cleanly.
    public async Task HydrateFromStoreAsync(CancellationToken cancellationToken = default)
    {
        if (_store == null || !_store.IsEnabled)
        {
            return;
        }

        List<ManagedWordPair> stored = await _store.LoadWordCatalogAsync(cancellationToken);
        if (stored.Count == 0)
        {
            List<ManagedWordPair> snapshot;
            lock (_lock)
            {
                snapshot = _items.Select(x => x.Clone()).ToList();
            }
            if (snapshot.Count > 0)
            {
                await _store.UpsertWordPairsBulkAsync(snapshot, cancellationToken);
            }
            return;
        }

        lock (_lock)
        {
            Dictionary<string, ManagedWordPair> byId = new Dictionary<string, ManagedWordPair>(StringComparer.OrdinalIgnoreCase);
            foreach (ManagedWordPair existing in _items)
            {
                if (existing.IsBuiltin)
                {
                    byId[existing.Id] = existing;
                }
            }

            foreach (ManagedWordPair row in stored)
            {
                if (string.IsNullOrWhiteSpace(row.Id))
                {
                    continue;
                }
                byId[row.Id] = row.Clone();
                if (row.UpdatedAt > _updatedAt)
                {
                    _updatedAt = row.UpdatedAt;
                }
            }

            _items.Clear();
            _items.AddRange(byId.Values.OrderBy(x => x.IsBuiltin ? 0 : 1).ThenBy(x => x.Category, StringComparer.OrdinalIgnoreCase).ThenBy(x => x.CreatedAt));
        }
    }

    public List<WordPair> GetActiveGamePairs()
    {
        lock (_lock)
        {
            return _items
                .Where(item => item.IsActive)
                .Select(item => item.ToGamePair())
                .ToList();
        }
    }

    public List<string> GetActiveCategories()
    {
        lock (_lock)
        {
            return ComputeActiveCategoriesLocked();
        }
    }

    public PublicWordCatalogResponse GetPublicCatalog()
    {
        lock (_lock)
        {
            return new PublicWordCatalogResponse
            {
                Words = _items.Where(item => item.IsActive).Select(item => item.ToGamePair()).ToList(),
                Categories = ComputeActiveCategoriesLocked(),
                AllCategory = Limits.AllCategory,
                UpdatedAt = _updatedAt,
            };
        }
    }

    public AdminWordsResponse QueryAdminWords(string? search = null, string? category = null, bool includeInactive = true, string? packId = null)
    {
        string needle = (search ?? string.Empty).Trim().ToLowerInvariant();
        string categoryFilter = (category ?? string.Empty).Trim();
        string packFilter = (packId ?? string.Empty).Trim();

        lock (_lock)
        {
            IEnumerable<ManagedWordPair> query = _items;
            if (!includeInactive)
            {
                query = query.Where(item => item.IsActive);
            }
            if (categoryFilter.Length > 0 && !string.Equals(categoryFilter, Limits.AllCategory, StringComparison.OrdinalIgnoreCase))
            {
                query = query.Where(item => string.Equals(item.Category, categoryFilter, StringComparison.OrdinalIgnoreCase));
            }
            if (packFilter.Length > 0)
            {
                query = query.Where(item => string.Equals(item.PackId ?? string.Empty, packFilter, StringComparison.OrdinalIgnoreCase));
            }
            if (needle.Length > 0)
            {
                query = query.Where(item =>
                    item.A.ToLowerInvariant().Contains(needle) ||
                    item.B.ToLowerInvariant().Contains(needle) ||
                    item.Category.ToLowerInvariant().Contains(needle));
            }

            List<ManagedWordPair> words = query
                .OrderByDescending(item => item.IsActive)
                .ThenBy(item => item.IsBuiltin ? 1 : 0)
                .ThenByDescending(item => item.UpdatedAt)
                .Select(item => item.Clone())
                .ToList();

            return new AdminWordsResponse
            {
                PersistenceEnabled = PersistenceEnabled,
                Words = words,
                Categories = ComputeAllCategoriesLocked(),
                Stats = ComputeStatsLocked(),
            };
        }
    }

    public WordCatalogStats GetStats()
    {
        lock (_lock)
        {
            return ComputeStatsLocked();
        }
    }

    public ManagedWordPair? SeedInMemorySpecialPair(string category, string a, string b, string packId)
    {
        lock (_lock)
        {
            HashSet<string> used = BuildActiveWordSetLocked(excludeId: null);
            if (used.Contains(NormalizeKey(a)) || used.Contains(NormalizeKey(b)))
            {
                return null;
            }
            DateTimeOffset now = DateTimeOffset.UtcNow;
            ManagedWordPair item = new ManagedWordPair
            {
                Id = DeterministicBuiltinId(new WordPair { Category = category, A = a, B = b }),
                Category = NormalizeText(category),
                A = NormalizeText(a),
                B = NormalizeText(b),
                IsBuiltin = false,
                IsActive = true,
                PackId = NormalizeOptionalId(packId),
                CreatedAt = now,
                UpdatedAt = now,
            };
            _items.Add(item);
            return item;
        }
    }

    public async Task<ManagedWordPair> AddWordAsync(CreateWordPairRequest request, CancellationToken cancellationToken = default)
    {
        (string category, string a, string b) = ValidateFields(request.Category, request.A, request.B);
        string? packId = NormalizeOptionalId(request.PackId);

        ManagedWordPair created;
        lock (_lock)
        {
            EnsureNoDuplicateWordsLocked(a, b, excludeId: null);
            DateTimeOffset now = DateTimeOffset.UtcNow;
            created = new ManagedWordPair
            {
                Id = Guid.NewGuid().ToString("D"),
                Category = category,
                A = a,
                B = b,
                IsBuiltin = false,
                IsActive = true,
                PackId = packId,
                CreatedAt = now,
                UpdatedAt = now,
            };
        }

        if (_store != null && _store.IsEnabled)
        {
            await _store.UpsertWordPairAsync(created, cancellationToken);
        }

        lock (_lock)
        {
            _items.Add(created);
            _updatedAt = created.UpdatedAt;
            return created.Clone();
        }
    }

    public async Task<BulkWordPairsResponse> AddBulkAsync(BulkWordPairsRequest request, CancellationToken cancellationToken = default)
    {
        if (request.Items == null || request.Items.Count == 0)
        {
            throw new GameException(400, "Provide at least one word pair to import.");
        }
        if (request.Items.Count > MaxBulkItems)
        {
            throw new GameException(400, $"You can import at most {MaxBulkItems} pairs at a time.");
        }

        List<ManagedWordPair> toInsert = new List<ManagedWordPair>();
        List<BulkWordError> errors = new List<BulkWordError>();
        DateTimeOffset now = DateTimeOffset.UtcNow;

        lock (_lock)
        {
            HashSet<string> usedWords = BuildActiveWordSetLocked(excludeId: null);

            for (int i = 0; i < request.Items.Count; i++)
            {
                CreateWordPairRequest item = request.Items[i];
                try
                {
                    (string category, string a, string b) = ValidateFields(item.Category, item.A, item.B);
                    string normA = NormalizeKey(a);
                    string normB = NormalizeKey(b);
                    if (usedWords.Contains(normA))
                    {
                        throw new GameException(409, $"Word \"{a}\" already exists in the active catalog.");
                    }
                    if (usedWords.Contains(normB))
                    {
                        throw new GameException(409, $"Word \"{b}\" already exists in the active catalog.");
                    }

                    usedWords.Add(normA);
                    usedWords.Add(normB);

                    toInsert.Add(new ManagedWordPair
                    {
                        Id = Guid.NewGuid().ToString("D"),
                        Category = category,
                        A = a,
                        B = b,
                        IsBuiltin = false,
                        IsActive = true,
                        PackId = NormalizeOptionalId(item.PackId),
                        CreatedAt = now,
                        UpdatedAt = now,
                    });
                }
                catch (GameException ex)
                {
                    errors.Add(new BulkWordError
                    {
                        Index = i,
                        Category = (item.Category ?? string.Empty).Trim(),
                        A = (item.A ?? string.Empty).Trim(),
                        B = (item.B ?? string.Empty).Trim(),
                        Error = ex.Message,
                    });
                }
            }
        }

        if (toInsert.Count > 0 && _store != null && _store.IsEnabled)
        {
            await _store.UpsertWordPairsBulkAsync(toInsert, cancellationToken);
        }

        lock (_lock)
        {
            if (toInsert.Count > 0)
            {
                _items.AddRange(toInsert);
                _updatedAt = now;
            }

            return new BulkWordPairsResponse
            {
                AddedCount = toInsert.Count,
                SkippedCount = errors.Count,
                Added = toInsert.Select(item => item.Clone()).ToList(),
                Errors = errors,
                Stats = ComputeStatsLocked(),
            };
        }
    }

    public async Task<ManagedWordPair> UpdateWordAsync(string id, UpdateWordPairRequest request, CancellationToken cancellationToken = default)
    {
        ManagedWordPair updated;
        lock (_lock)
        {
            ManagedWordPair? existing = FindByIdLocked(id);
            if (existing == null)
            {
                throw new GameException(404, "Word pair not found.");
            }

            string nextCategory = request.Category ?? existing.Category;
            string nextA = request.A ?? existing.A;
            string nextB = request.B ?? existing.B;
            bool nextActive = request.IsActive ?? existing.IsActive;
            string? nextPackId = request.PackId == null ? existing.PackId : NormalizeOptionalId(request.PackId);

            (string category, string a, string b) = ValidateFields(nextCategory, nextA, nextB);
            if (nextActive)
            {
                EnsureNoDuplicateWordsLocked(a, b, excludeId: existing.Id);
            }

            updated = existing.Clone();
            updated.Category = category;
            updated.A = a;
            updated.B = b;
            updated.IsActive = nextActive;
            updated.PackId = nextPackId;
            updated.UpdatedAt = DateTimeOffset.UtcNow;
        }

        if (_store != null && _store.IsEnabled)
        {
            await _store.UpsertWordPairAsync(updated, cancellationToken);
        }

        lock (_lock)
        {
            int index = _items.FindIndex(item => string.Equals(item.Id, updated.Id, StringComparison.OrdinalIgnoreCase));
            if (index >= 0)
            {
                _items[index] = updated;
            }
            _updatedAt = updated.UpdatedAt;
            return updated.Clone();
        }
    }

    public async Task<DeleteWordResponse> DeleteWordAsync(string id, bool hardDelete = false, CancellationToken cancellationToken = default)
    {
        ManagedWordPair target;
        bool removePermanently;

        lock (_lock)
        {
            ManagedWordPair? existing = FindByIdLocked(id);
            if (existing == null)
            {
                throw new GameException(404, "Word pair not found.");
            }

            target = existing.Clone();
            removePermanently = hardDelete || !existing.IsBuiltin;

            if (!removePermanently)
            {
                target.IsActive = false;
                target.UpdatedAt = DateTimeOffset.UtcNow;
            }
        }

        if (_store != null && _store.IsEnabled)
        {
            if (removePermanently && !target.IsBuiltin)
            {
                await _store.DeleteWordPairAsync(target.Id, cancellationToken);
            }
            else
            {
                target.IsActive = false;
                target.UpdatedAt = DateTimeOffset.UtcNow;
                await _store.UpsertWordPairAsync(target, cancellationToken);
                removePermanently = !target.IsBuiltin;
            }
        }

        lock (_lock)
        {
            int index = _items.FindIndex(item => string.Equals(item.Id, target.Id, StringComparison.OrdinalIgnoreCase));
            if (index >= 0)
            {
                if (removePermanently && !target.IsBuiltin)
                {
                    _items.RemoveAt(index);
                }
                else
                {
                    _items[index] = target;
                }
            }
            _updatedAt = DateTimeOffset.UtcNow;

            return new DeleteWordResponse
            {
                Ok = true,
                RemovedPermanently = removePermanently && !target.IsBuiltin,
                Word = target.Clone(),
                Stats = ComputeStatsLocked(),
            };
        }
    }

    public async Task<ResetDefaultsResponse> ResetDefaultsAsync(CancellationToken cancellationToken = default)
    {
        List<ManagedWordPair> toRestore = new List<ManagedWordPair>();
        DateTimeOffset now = DateTimeOffset.UtcNow;

        lock (_lock)
        {
            HashSet<string> activeWords = BuildActiveWordSetLocked(excludeId: null);
            foreach (WordPair pair in Words.All)
            {
                string id = DeterministicBuiltinId(pair);
                ManagedWordPair? existing = FindByIdLocked(id);
                if (existing == null)
                {
                    if (activeWords.Contains(NormalizeKey(pair.A)) || activeWords.Contains(NormalizeKey(pair.B)))
                    {
                        continue;
                    }
                    ManagedWordPair created = new ManagedWordPair
                    {
                        Id = id,
                        Category = pair.Category,
                        A = pair.A,
                        B = pair.B,
                        IsBuiltin = true,
                        IsActive = true,
                        CreatedAt = now,
                        UpdatedAt = now,
                    };
                    toRestore.Add(created);
                    activeWords.Add(NormalizeKey(pair.A));
                    activeWords.Add(NormalizeKey(pair.B));
                }
                else if (!existing.IsActive ||
                    !string.Equals(existing.Category, pair.Category, StringComparison.Ordinal) ||
                    !string.Equals(existing.A, pair.A, StringComparison.Ordinal) ||
                    !string.Equals(existing.B, pair.B, StringComparison.Ordinal))
                {
                    HashSet<string> otherWords = BuildActiveWordSetLocked(excludeId: existing.Id);
                    if (otherWords.Contains(NormalizeKey(pair.A)) || otherWords.Contains(NormalizeKey(pair.B)))
                    {
                        continue;
                    }
                    ManagedWordPair restored = existing.Clone();
                    restored.Category = pair.Category;
                    restored.A = pair.A;
                    restored.B = pair.B;
                    restored.IsActive = true;
                    restored.UpdatedAt = now;
                    toRestore.Add(restored);
                }
            }
        }

        if (toRestore.Count > 0 && _store != null && _store.IsEnabled)
        {
            await _store.UpsertWordPairsBulkAsync(toRestore, cancellationToken);
        }

        lock (_lock)
        {
            foreach (ManagedWordPair item in toRestore)
            {
                int idx = _items.FindIndex(x => string.Equals(x.Id, item.Id, StringComparison.OrdinalIgnoreCase));
                if (idx >= 0)
                {
                    _items[idx] = item;
                }
                else
                {
                    _items.Add(item);
                }
            }
            if (toRestore.Count > 0)
            {
                _updatedAt = now;
            }
            return new ResetDefaultsResponse
            {
                RestoredCount = toRestore.Count,
                Stats = ComputeStatsLocked(),
            };
        }
    }

    public List<ManagedWordPair> GetActiveByPack(string packId)
    {
        lock (_lock)
        {
            return _items
                .Where(item => item.IsActive && string.Equals(item.PackId, packId, StringComparison.OrdinalIgnoreCase))
                .Select(item => item.Clone())
                .ToList();
        }
    }

    public int CountByPack(string packId, bool activeOnly = true)
    {
        lock (_lock)
        {
            return _items.Count(item =>
                (!activeOnly || item.IsActive) &&
                string.Equals(item.PackId, packId, StringComparison.OrdinalIgnoreCase));
        }
    }

    // ---- Validation & helpers ----------------------------------------------

    public static string DeterministicBuiltinId(WordPair pair)
    {
        string seed = $"mrwhite:builtin:{pair.Category.Trim().ToLowerInvariant()}::{pair.A.Trim().ToLowerInvariant()}::{pair.B.Trim().ToLowerInvariant()}";
        byte[] hash = SHA256.HashData(Encoding.UTF8.GetBytes(seed));
        byte[] guidBytes = new byte[16];
        Array.Copy(hash, guidBytes, 16);
        // Stamp RFC 4122 version 5 / variant bits so it's a canonical UUID string.
        guidBytes[6] = (byte)((guidBytes[6] & 0x0F) | 0x50);
        guidBytes[8] = (byte)((guidBytes[8] & 0x3F) | 0x80);
        return new Guid(guidBytes).ToString("D");
    }

    private static (string Category, string A, string B) ValidateFields(string? rawCategory, string? rawA, string? rawB)
    {
        string category = NormalizeText(rawCategory);
        string a = NormalizeText(rawA);
        string b = NormalizeText(rawB);

        if (category.Length == 0 || category.Length > MaxCategoryLength)
        {
            throw new GameException(400, $"Category must be 1-{MaxCategoryLength} characters.");
        }
        if (string.Equals(category, Limits.AllCategory, StringComparison.OrdinalIgnoreCase))
        {
            throw new GameException(400, $"\"{Limits.AllCategory}\" is reserved. Pick a specific category name.");
        }
        if (a.Length == 0 || a.Length > MaxWordLength)
        {
            throw new GameException(400, $"Word A must be 1-{MaxWordLength} characters.");
        }
        if (b.Length == 0 || b.Length > MaxWordLength)
        {
            throw new GameException(400, $"Word B must be 1-{MaxWordLength} characters.");
        }
        if (string.Equals(NormalizeKey(a), NormalizeKey(b), StringComparison.Ordinal))
        {
            throw new GameException(400, "Word A and Word B must be different.");
        }

        return (category, a, b);
    }

    private void SeedBuiltinsLocked(DateTimeOffset timestamp)
    {
        _items.Clear();
        foreach (WordPair pair in Words.All)
        {
            _items.Add(new ManagedWordPair
            {
                Id = DeterministicBuiltinId(pair),
                Category = pair.Category,
                A = pair.A,
                B = pair.B,
                IsBuiltin = true,
                IsActive = true,
                CreatedAt = timestamp,
                UpdatedAt = timestamp,
            });
        }
        _updatedAt = timestamp;
    }

    private ManagedWordPair? FindByIdLocked(string id)
    {
        if (string.IsNullOrWhiteSpace(id))
        {
            return null;
        }
        return _items.FirstOrDefault(item => string.Equals(item.Id, id.Trim(), StringComparison.OrdinalIgnoreCase));
    }

    private HashSet<string> BuildActiveWordSetLocked(string? excludeId)
    {
        HashSet<string> set = new HashSet<string>(StringComparer.Ordinal);
        foreach (ManagedWordPair item in _items)
        {
            if (!item.IsActive)
            {
                continue;
            }
            if (excludeId != null && string.Equals(item.Id, excludeId, StringComparison.OrdinalIgnoreCase))
            {
                continue;
            }
            set.Add(NormalizeKey(item.A));
            set.Add(NormalizeKey(item.B));
        }
        return set;
    }

    private void EnsureNoDuplicateWordsLocked(string a, string b, string? excludeId)
    {
        HashSet<string> used = BuildActiveWordSetLocked(excludeId);
        if (used.Contains(NormalizeKey(a)))
        {
            throw new GameException(409, $"Word \"{a}\" already exists in an active pair.");
        }
        if (used.Contains(NormalizeKey(b)))
        {
            throw new GameException(409, $"Word \"{b}\" already exists in an active pair.");
        }
    }

    private List<string> ComputeActiveCategoriesLocked()
    {
        List<string> categories = new List<string>();
        HashSet<string> seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (ManagedWordPair item in _items)
        {
            if (!item.IsActive)
            {
                continue;
            }
            if (seen.Add(item.Category))
            {
                categories.Add(item.Category);
            }
        }
        return categories;
    }

    private List<string> ComputeAllCategoriesLocked()
    {
        List<string> categories = new List<string>();
        HashSet<string> seen = new HashSet<string>(StringComparer.OrdinalIgnoreCase);
        foreach (ManagedWordPair item in _items)
        {
            if (seen.Add(item.Category))
            {
                categories.Add(item.Category);
            }
        }
        return categories;
    }

    private WordCatalogStats ComputeStatsLocked()
    {
        Dictionary<string, CategoryCountView> counts = new Dictionary<string, CategoryCountView>(StringComparer.OrdinalIgnoreCase);
        int active = 0;
        int inactive = 0;
        int builtin = 0;
        int custom = 0;

        foreach (ManagedWordPair item in _items)
        {
            if (item.IsActive) active++;
            else inactive++;

            if (item.IsBuiltin) builtin++;
            else custom++;

            if (!counts.TryGetValue(item.Category, out CategoryCountView? bucket))
            {
                bucket = new CategoryCountView { Category = item.Category };
                counts[item.Category] = bucket;
            }
            bucket.TotalCount++;
            if (item.IsActive) bucket.ActiveCount++;
            else bucket.InactiveCount++;
        }

        return new WordCatalogStats
        {
            TotalPairs = _items.Count,
            ActivePairs = active,
            InactivePairs = inactive,
            BuiltinPairs = builtin,
            CustomPairs = custom,
            CategoriesCount = counts.Values.Count(c => c.ActiveCount > 0),
            CategoryCounts = counts.Values.OrderByDescending(c => c.ActiveCount).ThenBy(c => c.Category, StringComparer.OrdinalIgnoreCase).ToList(),
        };
    }

    private static string NormalizeText(string? value)
    {
        if (string.IsNullOrWhiteSpace(value))
        {
            return string.Empty;
        }
        string[] parts = value.Trim().Split((char[]?)null, StringSplitOptions.RemoveEmptyEntries);
        return string.Join(' ', parts);
    }

    private static string NormalizeKey(string value)
    {
        return NormalizeText(value).ToLowerInvariant();
    }

    private static string? NormalizeOptionalId(string? value)
    {
        string trimmed = (value ?? string.Empty).Trim();
        return trimmed.Length == 0 ? null : trimmed;
    }
}
