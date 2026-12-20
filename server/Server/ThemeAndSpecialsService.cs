// Manages Phase 2 customizable themes, festival special packs, scheduling windows,
// and runtime resolution for both the backoffice and active game clients.

using System.Security.Cryptography;
using System.Text;
using System.Text.RegularExpressions;
using MrWhite.GameCore;

namespace MrWhite.Server;

public class ThemeAndSpecialsService
{
    private static readonly Regex HexColorRegex = new Regex("^#[0-9a-fA-F]{6}$", RegexOptions.Compiled);
    private static readonly HashSet<string> ValidModes = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
    {
        "standard", "festival"
    };
    private static readonly HashSet<string> ValidParticles = new HashSet<string>(StringComparer.OrdinalIgnoreCase)
    {
        "none", "confetti", "lanterns", "snow", "hearts", "petals", "sparks"
    };

    private readonly object _lock = new object();
    private readonly List<ThemeDefinition> _themes = new List<ThemeDefinition>();
    private readonly List<SpecialPack> _specials = new List<SpecialPack>();
    private readonly WordCatalogService _wordCatalog;
    private readonly IPersistenceStore? _store;
    private DateTimeOffset _updatedAt = DateTimeOffset.UtcNow;

    public ThemeAndSpecialsService(WordCatalogService wordCatalog, IPersistenceStore? store = null)
    {
        _wordCatalog = wordCatalog;
        _store = store;
        SeedBuiltins(DateTimeOffset.UtcNow);
    }

    public bool PersistenceEnabled
    {
        get { return _store != null && _store.IsEnabled; }
    }

    public async Task HydrateFromStoreAsync(CancellationToken cancellationToken = default)
    {
        if (_store == null || !_store.IsEnabled)
        {
            return;
        }

        List<ThemeDefinition> storedThemes = await _store.LoadThemesAsync(cancellationToken);
        List<SpecialPack> storedSpecials = await _store.LoadSpecialPacksAsync(cancellationToken);

        if (storedThemes.Count == 0)
        {
            List<ThemeDefinition> seedThemes;
            lock (_lock)
            {
                seedThemes = _themes.Select(t => t.Clone()).ToList();
            }
            foreach (ThemeDefinition theme in seedThemes)
            {
                await _store.UpsertThemeAsync(theme, cancellationToken);
            }
        }

        if (storedSpecials.Count == 0)
        {
            List<SpecialPack> seedSpecials;
            lock (_lock)
            {
                seedSpecials = _specials.Select(s => s.Clone()).ToList();
            }
            foreach (SpecialPack pack in seedSpecials)
            {
                await _store.UpsertSpecialPackAsync(pack, cancellationToken);
            }
        }

        lock (_lock)
        {
            if (storedThemes.Count > 0)
            {
                Dictionary<string, ThemeDefinition> byId = _themes.ToDictionary(t => t.Id, StringComparer.OrdinalIgnoreCase);
                foreach (ThemeDefinition theme in storedThemes)
                {
                    if (!string.IsNullOrWhiteSpace(theme.Id))
                    {
                        byId[theme.Id] = theme.Clone();
                        if (theme.UpdatedAt > _updatedAt) _updatedAt = theme.UpdatedAt;
                    }
                }
                _themes.Clear();
                _themes.AddRange(byId.Values.OrderByDescending(t => t.IsActive).ThenByDescending(t => t.Priority).ThenBy(t => t.Name));
            }

            if (storedSpecials.Count > 0)
            {
                Dictionary<string, SpecialPack> byId = _specials.ToDictionary(s => s.Id, StringComparer.OrdinalIgnoreCase);
                foreach (SpecialPack pack in storedSpecials)
                {
                    if (!string.IsNullOrWhiteSpace(pack.Id))
                    {
                        byId[pack.Id] = pack.Clone();
                        if (pack.UpdatedAt > _updatedAt) _updatedAt = pack.UpdatedAt;
                    }
                }
                _specials.Clear();
                _specials.AddRange(byId.Values.OrderByDescending(s => s.IsFeatured).ThenBy(s => s.Title));
            }
        }
    }

    public AdminThemesResponse GetAdminThemes()
    {
        DateTimeOffset now = DateTimeOffset.UtcNow;
        lock (_lock)
        {
            ThemeDefinition active = ResolveActiveThemeLocked(now);
            return new AdminThemesResponse
            {
                PersistenceEnabled = PersistenceEnabled,
                ActiveThemeId = active.Id,
                Themes = _themes
                    .OrderByDescending(t => string.Equals(t.Id, active.Id, StringComparison.OrdinalIgnoreCase))
                    .ThenByDescending(t => t.IsActive)
                    .ThenByDescending(t => t.Priority)
                    .ThenBy(t => t.IsBuiltin ? 0 : 1)
                    .ThenBy(t => t.Name, StringComparer.OrdinalIgnoreCase)
                    .Select(t => t.Clone())
                    .ToList(),
            };
        }
    }

    public ThemeDefinition GetActiveTheme(DateTimeOffset? now = null)
    {
        lock (_lock)
        {
            return ResolveActiveThemeLocked(now ?? DateTimeOffset.UtcNow).Clone();
        }
    }

    public async Task<ThemeDefinition> CreateThemeAsync(SaveThemeRequest request, CancellationToken cancellationToken = default)
    {
        ThemeDefinition created;
        DateTimeOffset now = DateTimeOffset.UtcNow;

        lock (_lock)
        {
            string name = ValidateRequiredText(request.Name, "Theme name", 50);
            string slug = BuildUniqueSlugLocked(name, _themes.Select(t => t.Slug), null);
            created = new ThemeDefinition
            {
                Id = Guid.NewGuid().ToString("D"),
                Name = name,
                Slug = slug,
                Description = (request.Description ?? string.Empty).Trim(),
                Mode = ValidateMode(request.Mode),
                Tokens = ValidateTokens(request.Tokens),
                ParticleStyle = ValidateParticle(request.ParticleStyle),
                BannerText = (request.BannerText ?? string.Empty).Trim(),
                AccentEmoji = (request.AccentEmoji ?? string.Empty).Trim(),
                IsBuiltin = false,
                IsActive = request.IsActive ?? false,
                Priority = request.Priority ?? 10,
                StartsAt = request.StartsAt,
                EndsAt = request.EndsAt,
                CreatedAt = now,
                UpdatedAt = now,
            };
            ValidateSchedule(created.StartsAt, created.EndsAt);
        }

        if (_store != null && _store.IsEnabled)
        {
            await _store.UpsertThemeAsync(created, cancellationToken);
        }

        lock (_lock)
        {
            _themes.Add(created);
            _updatedAt = now;
            return created.Clone();
        }
    }

    public async Task<ThemeDefinition> UpdateThemeAsync(string id, SaveThemeRequest request, CancellationToken cancellationToken = default)
    {
        ThemeDefinition updated;
        DateTimeOffset now = DateTimeOffset.UtcNow;

        lock (_lock)
        {
            ThemeDefinition? existing = _themes.FirstOrDefault(t => string.Equals(t.Id, id, StringComparison.OrdinalIgnoreCase));
            if (existing == null)
            {
                throw new GameException(404, "Theme not found.");
            }

            updated = existing.Clone();
            if (request.Name != null)
            {
                updated.Name = ValidateRequiredText(request.Name, "Theme name", 50);
            }
            if (request.Description != null) updated.Description = request.Description.Trim();
            if (request.Mode != null) updated.Mode = ValidateMode(request.Mode);
            if (request.Tokens != null) updated.Tokens = ValidateTokens(request.Tokens);
            if (request.ParticleStyle != null) updated.ParticleStyle = ValidateParticle(request.ParticleStyle);
            if (request.BannerText != null) updated.BannerText = request.BannerText.Trim();
            if (request.AccentEmoji != null) updated.AccentEmoji = request.AccentEmoji.Trim();
            if (request.IsActive.HasValue) updated.IsActive = request.IsActive.Value;
            if (request.Priority.HasValue) updated.Priority = request.Priority.Value;
            if (request.StartsAt.HasValue || request.EndsAt.HasValue)
            {
                updated.StartsAt = request.StartsAt;
                updated.EndsAt = request.EndsAt;
            }
            ValidateSchedule(updated.StartsAt, updated.EndsAt);
            updated.UpdatedAt = now;
        }

        if (_store != null && _store.IsEnabled)
        {
            await _store.UpsertThemeAsync(updated, cancellationToken);
        }

        lock (_lock)
        {
            int idx = _themes.FindIndex(t => string.Equals(t.Id, updated.Id, StringComparison.OrdinalIgnoreCase));
            if (idx >= 0) _themes[idx] = updated;
            _updatedAt = now;
            return updated.Clone();
        }
    }

    public async Task<ThemeDefinition> ActivateThemeAsync(string id, CancellationToken cancellationToken = default)
    {
        List<ThemeDefinition> changed = new List<ThemeDefinition>();
        ThemeDefinition target;
        DateTimeOffset now = DateTimeOffset.UtcNow;

        lock (_lock)
        {
            ThemeDefinition? existing = _themes.FirstOrDefault(t => string.Equals(t.Id, id, StringComparison.OrdinalIgnoreCase));
            if (existing == null)
            {
                throw new GameException(404, "Theme not found.");
            }

            foreach (ThemeDefinition item in _themes)
            {
                bool shouldBeActive = string.Equals(item.Id, existing.Id, StringComparison.OrdinalIgnoreCase);
                if (item.IsActive != shouldBeActive)
                {
                    ThemeDefinition copy = item.Clone();
                    copy.IsActive = shouldBeActive;
                    copy.UpdatedAt = now;
                    changed.Add(copy);
                }
            }

            target = changed.FirstOrDefault(t => string.Equals(t.Id, existing.Id, StringComparison.OrdinalIgnoreCase)) ?? existing.Clone();
        }

        if (_store != null && _store.IsEnabled)
        {
            foreach (ThemeDefinition item in changed)
            {
                await _store.UpsertThemeAsync(item, cancellationToken);
            }
        }

        lock (_lock)
        {
            foreach (ThemeDefinition item in changed)
            {
                int idx = _themes.FindIndex(t => string.Equals(t.Id, item.Id, StringComparison.OrdinalIgnoreCase));
                if (idx >= 0) _themes[idx] = item;
            }
            _updatedAt = now;
            return target.Clone();
        }
    }

    public async Task<ThemeDefinition> DuplicateThemeAsync(string id, CancellationToken cancellationToken = default)
    {
        ThemeDefinition source;
        lock (_lock)
        {
            ThemeDefinition? existing = _themes.FirstOrDefault(t => string.Equals(t.Id, id, StringComparison.OrdinalIgnoreCase));
            if (existing == null)
            {
                throw new GameException(404, "Theme not found.");
            }
            source = existing.Clone();
        }

        return await CreateThemeAsync(new SaveThemeRequest
        {
            Name = TrimToMax(source.Name + " Copy", 50),
            Description = source.Description,
            Mode = source.Mode,
            Tokens = source.Tokens,
            ParticleStyle = source.ParticleStyle,
            BannerText = source.BannerText,
            AccentEmoji = source.AccentEmoji,
            IsActive = false,
            Priority = source.Priority,
            StartsAt = source.StartsAt,
            EndsAt = source.EndsAt,
        }, cancellationToken);
    }

    public async Task DeleteThemeAsync(string id, CancellationToken cancellationToken = default)
    {
        ThemeDefinition target;
        lock (_lock)
        {
            ThemeDefinition? existing = _themes.FirstOrDefault(t => string.Equals(t.Id, id, StringComparison.OrdinalIgnoreCase));
            if (existing == null)
            {
                throw new GameException(404, "Theme not found.");
            }
            if (existing.IsBuiltin)
            {
                throw new GameException(400, "Built-in themes cannot be deleted. Duplicate one to customize it.");
            }
            target = existing.Clone();
        }

        if (_store != null && _store.IsEnabled)
        {
            await _store.DeleteThemeAsync(target.Id, cancellationToken);
        }

        lock (_lock)
        {
            _themes.RemoveAll(t => string.Equals(t.Id, target.Id, StringComparison.OrdinalIgnoreCase));
            if (target.IsActive)
            {
                ThemeDefinition? fallback = _themes.FirstOrDefault(t => t.Slug == "midnight-spy") ?? _themes.FirstOrDefault();
                if (fallback != null) fallback.IsActive = true;
            }
            _updatedAt = DateTimeOffset.UtcNow;
        }
    }

    // ---- Special Packs / Festivals -----------------------------------------

    public AdminSpecialsResponse GetAdminSpecials()
    {
        DateTimeOffset now = DateTimeOffset.UtcNow;
        lock (_lock)
        {
            return new AdminSpecialsResponse
            {
                PersistenceEnabled = PersistenceEnabled,
                Specials = _specials
                    .OrderByDescending(s => IsWithinWindow(s.StartsAt, s.EndsAt, now) && s.IsActive)
                    .ThenByDescending(s => s.IsFeatured)
                    .ThenBy(s => s.Title, StringComparer.OrdinalIgnoreCase)
                    .Select(s => ToView(s, now))
                    .ToList(),
            };
        }
    }

    public async Task<SpecialPackView> CreateSpecialPackAsync(SaveSpecialPackRequest request, CancellationToken cancellationToken = default)
    {
        SpecialPack created;
        DateTimeOffset now = DateTimeOffset.UtcNow;

        lock (_lock)
        {
            string title = ValidateRequiredText(request.Title, "Pack title", 50);
            string category = ValidateRequiredText(request.Category ?? title, "Category", WordCatalogService.MaxCategoryLength);
            if (string.Equals(category, Limits.AllCategory, StringComparison.OrdinalIgnoreCase))
            {
                throw new GameException(400, $"\"{Limits.AllCategory}\" is reserved.");
            }
            string accent = ValidateHex(request.AccentColor ?? "#ffc93c", "Accent color");
            ValidateSchedule(request.StartsAt, request.EndsAt);

            created = new SpecialPack
            {
                Id = Guid.NewGuid().ToString("D"),
                Title = title,
                Slug = BuildUniqueSlugLocked(title, _specials.Select(s => s.Slug), null),
                Category = category,
                BadgeLabel = TrimToMax((request.BadgeLabel ?? "Special").Trim(), 24),
                Description = (request.Description ?? string.Empty).Trim(),
                Emoji = TrimToMax((request.Emoji ?? string.Empty).Trim(), 8),
                AccentColor = accent,
                ThemeId = string.IsNullOrWhiteSpace(request.ThemeId) ? null : request.ThemeId.Trim(),
                IsBuiltin = false,
                IsActive = request.IsActive ?? true,
                IsFeatured = request.IsFeatured ?? false,
                StartsAt = request.StartsAt,
                EndsAt = request.EndsAt,
                CreatedAt = now,
                UpdatedAt = now,
            };
        }

        if (_store != null && _store.IsEnabled)
        {
            await _store.UpsertSpecialPackAsync(created, cancellationToken);
        }

        lock (_lock)
        {
            _specials.Add(created);
            _updatedAt = now;
            return ToView(created, now);
        }
    }

    public async Task<SpecialPackView> UpdateSpecialPackAsync(string id, SaveSpecialPackRequest request, CancellationToken cancellationToken = default)
    {
        SpecialPack updated;
        DateTimeOffset now = DateTimeOffset.UtcNow;

        lock (_lock)
        {
            SpecialPack? existing = _specials.FirstOrDefault(s => string.Equals(s.Id, id, StringComparison.OrdinalIgnoreCase));
            if (existing == null)
            {
                throw new GameException(404, "Special pack not found.");
            }
            updated = existing.Clone();
            if (request.Title != null) updated.Title = ValidateRequiredText(request.Title, "Pack title", 50);
            if (request.Category != null) updated.Category = ValidateRequiredText(request.Category, "Category", WordCatalogService.MaxCategoryLength);
            if (request.BadgeLabel != null) updated.BadgeLabel = TrimToMax(request.BadgeLabel.Trim(), 24);
            if (request.Description != null) updated.Description = request.Description.Trim();
            if (request.Emoji != null) updated.Emoji = TrimToMax(request.Emoji.Trim(), 8);
            if (request.AccentColor != null) updated.AccentColor = ValidateHex(request.AccentColor, "Accent color");
            if (request.ThemeId != null) updated.ThemeId = string.IsNullOrWhiteSpace(request.ThemeId) ? null : request.ThemeId.Trim();
            if (request.IsActive.HasValue) updated.IsActive = request.IsActive.Value;
            if (request.IsFeatured.HasValue) updated.IsFeatured = request.IsFeatured.Value;
            if (request.StartsAt.HasValue || request.EndsAt.HasValue)
            {
                updated.StartsAt = request.StartsAt;
                updated.EndsAt = request.EndsAt;
            }
            ValidateSchedule(updated.StartsAt, updated.EndsAt);
            updated.UpdatedAt = now;
        }

        if (_store != null && _store.IsEnabled)
        {
            await _store.UpsertSpecialPackAsync(updated, cancellationToken);
        }

        lock (_lock)
        {
            int idx = _specials.FindIndex(s => string.Equals(s.Id, updated.Id, StringComparison.OrdinalIgnoreCase));
            if (idx >= 0) _specials[idx] = updated;
            _updatedAt = now;
            return ToView(updated, now);
        }
    }

    public async Task<SpecialPackView> ToggleSpecialPackAsync(string id, CancellationToken cancellationToken = default)
    {
        bool nextActive;
        lock (_lock)
        {
            SpecialPack? existing = _specials.FirstOrDefault(s => string.Equals(s.Id, id, StringComparison.OrdinalIgnoreCase));
            if (existing == null)
            {
                throw new GameException(404, "Special pack not found.");
            }
            nextActive = !existing.IsActive;
        }
        return await UpdateSpecialPackAsync(id, new SaveSpecialPackRequest { IsActive = nextActive }, cancellationToken);
    }

    public async Task DeleteSpecialPackAsync(string id, CancellationToken cancellationToken = default)
    {
        SpecialPack target;
        lock (_lock)
        {
            SpecialPack? existing = _specials.FirstOrDefault(s => string.Equals(s.Id, id, StringComparison.OrdinalIgnoreCase));
            if (existing == null)
            {
                throw new GameException(404, "Special pack not found.");
            }
            target = existing.Clone();
        }

        if (_store != null && _store.IsEnabled)
        {
            await _store.DeleteSpecialPackAsync(target.Id, cancellationToken);
        }

        lock (_lock)
        {
            _specials.RemoveAll(s => string.Equals(s.Id, target.Id, StringComparison.OrdinalIgnoreCase));
            _updatedAt = DateTimeOffset.UtcNow;
        }
    }

    public async Task<ManagedWordPair> AddWordToSpecialAsync(string packId, AddSpecialWordRequest request, CancellationToken cancellationToken = default)
    {
        SpecialPack pack;
        lock (_lock)
        {
            SpecialPack? existing = _specials.FirstOrDefault(s => string.Equals(s.Id, packId, StringComparison.OrdinalIgnoreCase));
            if (existing == null)
            {
                throw new GameException(404, "Special pack not found.");
            }
            pack = existing.Clone();
        }

        return await _wordCatalog.AddWordAsync(new CreateWordPairRequest
        {
            Category = pack.Category,
            A = request.A,
            B = request.B,
            PackId = pack.Id,
        }, cancellationToken);
    }

    public RuntimeConfigResponse GetRuntimeConfig(DateTimeOffset? now = null)
    {
        DateTimeOffset current = now ?? DateTimeOffset.UtcNow;
        PublicWordCatalogResponse wordsCatalog = _wordCatalog.GetPublicCatalog();

        lock (_lock)
        {
            ThemeDefinition activeTheme = ResolveActiveThemeLocked(current).Clone();
            List<SpecialPackView> activeSpecials = _specials
                .Where(s => s.IsActive && IsWithinWindow(s.StartsAt, s.EndsAt, current))
                .OrderByDescending(s => s.IsFeatured)
                .ThenBy(s => s.Title, StringComparer.OrdinalIgnoreCase)
                .Select(s => ToView(s, current))
                .ToList();

            DateTimeOffset updated = wordsCatalog.UpdatedAt > _updatedAt ? wordsCatalog.UpdatedAt : _updatedAt;
            return new RuntimeConfigResponse
            {
                ActiveTheme = activeTheme,
                ActiveSpecials = activeSpecials,
                Words = wordsCatalog.Words,
                Categories = wordsCatalog.Categories,
                AllCategory = Limits.AllCategory,
                UpdatedAt = updated,
            };
        }
    }

    // ---- Built-in seeding --------------------------------------------------

    private void SeedBuiltins(DateTimeOffset now)
    {
        ThemeDefinition midnight = MakeBuiltinTheme(
            slug: "midnight-spy",
            name: "Midnight Spy",
            description: "The classic Mr. White dark indigo palette with mint and coral accents.",
            mode: "standard",
            particle: "none",
            banner: string.Empty,
            emoji: "",
            isActive: true,
            priority: 0,
            tokens: new ThemeTokens
            {
                Bg = "#15122b",
                BgDeep = "#0b0919",
                Panel = "#221d44",
                Panel2 = "#2b2458",
                Panel3 = "#3a3175",
                Cream = "#fff6e5",
                Mint = "#3ddc97",
                Coral = "#ff5c7a",
                Yellow = "#ffc93c",
                Violet = "#6c4cf1",
                Lavender = "#b9aefa",
                Muted = "#cdc6f2",
            },
            now: now);

        ThemeDefinition onam = MakeBuiltinTheme(
            slug: "onam-harvest",
            name: "Onam Harvest Gold",
            description: "Kasavu gold, deep palm emerald, and marigold petals for Kerala harvest nights.",
            mode: "festival",
            particle: "petals",
            banner: "Happy Onam — Festival Pack Live!",
            emoji: "🌼",
            isActive: false,
            priority: 20,
            tokens: new ThemeTokens
            {
                Bg = "#0e241d",
                BgDeep = "#071611",
                Panel = "#17372d",
                Panel2 = "#20493c",
                Panel3 = "#2a5d4d",
                Cream = "#fff8e7",
                Mint = "#4be0a2",
                Coral = "#ff6b6b",
                Yellow = "#ffd147",
                Violet = "#e8a317",
                Lavender = "#f6dc93",
                Muted = "#cfe7dc",
            },
            now: now);

        ThemeDefinition diwali = MakeBuiltinTheme(
            slug: "diwali-lights",
            name: "Diwali Festival of Lights",
            description: "Royal plum night lit by warm amber diyas and magenta sparkles.",
            mode: "festival",
            particle: "lanterns",
            banner: "Festival of Lights — Special Edition",
            emoji: "🪔",
            isActive: false,
            priority: 20,
            tokens: new ThemeTokens
            {
                Bg = "#1b0e2e",
                BgDeep = "#0f071c",
                Panel = "#2a1647",
                Panel2 = "#371d5c",
                Panel3 = "#482678",
                Cream = "#fff4df",
                Mint = "#4fd1c5",
                Coral = "#ff4d8d",
                Yellow = "#ffc436",
                Violet = "#ff8c2b",
                Lavender = "#f7c6ff",
                Muted = "#e2ccef",
            },
            now: now);

        ThemeDefinition winter = MakeBuiltinTheme(
            slug: "winter-frost",
            name: "Winter Frost",
            description: "Crisp midnight pine, frosty mint, berry red, and drifting snowfall.",
            mode: "festival",
            particle: "snow",
            banner: "Winter Special — Cozy Party Mode",
            emoji: "❄️",
            isActive: false,
            priority: 20,
            tokens: new ThemeTokens
            {
                Bg = "#0d1d26",
                BgDeep = "#071117",
                Panel = "#162d3a",
                Panel2 = "#1e3c4d",
                Panel3 = "#285066",
                Cream = "#f2faff",
                Mint = "#5ce6c8",
                Coral = "#ff5d6e",
                Yellow = "#ffd866",
                Violet = "#59a9ff",
                Lavender = "#b8e0ff",
                Muted = "#cde4f2",
            },
            now: now);

        ThemeDefinition spooky = MakeBuiltinTheme(
            slug: "spooky-night",
            name: "Spooky Night",
            description: "Obsidian twilight, pumpkin glow, eerie lime, and ghostly violet sparks.",
            mode: "festival",
            particle: "sparks",
            banner: "Spooky Night — Trick or Clue!",
            emoji: "🎃",
            isActive: false,
            priority: 20,
            tokens: new ThemeTokens
            {
                Bg = "#150e20",
                BgDeep = "#0b0712",
                Panel = "#231734",
                Panel2 = "#2f1f45",
                Panel3 = "#3d2959",
                Cream = "#fff2df",
                Mint = "#7ef29a",
                Coral = "#ff6b35",
                Yellow = "#ff9f2e",
                Violet = "#9f6bff",
                Lavender = "#d5bdff",
                Muted = "#dacfed",
            },
            now: now);

        ThemeDefinition party = MakeBuiltinTheme(
            slug: "party-neon",
            name: "Party Neon Rose",
            description: "Velvet rose twilight with champagne gold and floating confetti.",
            mode: "festival",
            particle: "confetti",
            banner: "Party Night Edition",
            emoji: "🎉",
            isActive: false,
            priority: 15,
            tokens: new ThemeTokens
            {
                Bg = "#1f0e25",
                BgDeep = "#120717",
                Panel = "#301639",
                Panel2 = "#3f1d4b",
                Panel3 = "#512660",
                Cream = "#fff4f7",
                Mint = "#43e8b5",
                Coral = "#ff5c9e",
                Yellow = "#ffd166",
                Violet = "#c75cff",
                Lavender = "#ffc2dc",
                Muted = "#ebd0e0",
            },
            now: now);

        _themes.AddRange(new[] { midnight, onam, diwali, winter, spooky, party });

        SpecialPack onamPack = MakeBuiltinSpecial("onam-special", "Onam Special", "Onam Special", "Festival", "Traditional Kerala harvest clues for festive rounds.", "🌼", "#ffd147", onam.Id, true, now);
        SpecialPack diwaliPack = MakeBuiltinSpecial("diwali-lights", "Diwali Lights", "Diwali Lights", "Festival", "Sparkling festival words, sweets, and celebration clues.", "🪔", "#ff8c2b", diwali.Id, false, now);
        SpecialPack winterPack = MakeBuiltinSpecial("winter-holiday", "Winter Holiday", "Winter Holiday", "Seasonal", "Cozy snowy evenings, hot cocoa, and holiday fun.", "❄️", "#5ce6c8", winter.Id, false, now);
        SpecialPack spookyPack = MakeBuiltinSpecial("spooky-season", "Spooky Season", "Spooky Season", "Limited", "Trick-or-treat word pairs for late-night mystery rounds.", "🎃", "#ff9f2e", spooky.Id, false, now);

        _specials.AddRange(new[] { onamPack, diwaliPack, winterPack, spookyPack });

        // Seed curated festival word pairs without colliding with existing words.
        SeedSpecialWords(onamPack, new[]
        {
            ("pookkalam", "rangoli"),
            ("vallam kali", "tug of war"),
            ("maveli", "santa"),
            ("kasavu", "silk"),
        });
        SeedSpecialWords(diwaliPack, new[]
        {
            ("diya", "lantern"),
            ("sparkler", "rocket"),
            ("ladoo", "jalebi"),
            ("mithai", "halwa"),
        });
        SeedSpecialWords(winterPack, new[]
        {
            ("snowman", "reindeer"),
            ("chimney", "fireplace"),
            ("scarf", "mitten"),
            ("sleigh", "carriage"),
        });
        SeedSpecialWords(spookyPack, new[]
        {
            ("pumpkin", "turnip"),
            ("witch", "wizard"),
            ("cauldron", "potion"),
            ("mummy", "zombie"),
        });
    }

    private void SeedSpecialWords(SpecialPack pack, (string A, string B)[] pairs)
    {
        foreach ((string a, string b) in pairs)
        {
            _wordCatalog.SeedInMemorySpecialPair(pack.Category, a, b, pack.Id);
        }
    }

    private ThemeDefinition ResolveActiveThemeLocked(DateTimeOffset now)
    {
        ThemeDefinition? scheduled = _themes
            .Where(t => t.IsActive && IsWithinWindow(t.StartsAt, t.EndsAt, now))
            .OrderByDescending(t => t.Priority)
            .ThenByDescending(t => t.UpdatedAt)
            .FirstOrDefault();

        if (scheduled != null)
        {
            return scheduled;
        }

        return _themes.FirstOrDefault(t => t.Slug == "midnight-spy") ?? _themes[0];
    }

    private SpecialPackView ToView(SpecialPack pack, DateTimeOffset now)
    {
        return new SpecialPackView
        {
            Id = pack.Id,
            Title = pack.Title,
            Slug = pack.Slug,
            Category = pack.Category,
            BadgeLabel = pack.BadgeLabel,
            Description = pack.Description,
            Emoji = pack.Emoji,
            AccentColor = pack.AccentColor,
            ThemeId = pack.ThemeId,
            IsBuiltin = pack.IsBuiltin,
            IsActive = pack.IsActive,
            IsFeatured = pack.IsFeatured,
            StartsAt = pack.StartsAt,
            EndsAt = pack.EndsAt,
            CreatedAt = pack.CreatedAt,
            UpdatedAt = pack.UpdatedAt,
            ActiveWordCount = _wordCatalog.CountByPack(pack.Id, activeOnly: true),
            TotalWordCount = _wordCatalog.CountByPack(pack.Id, activeOnly: false),
            IsCurrentlyLive = pack.IsActive && IsWithinWindow(pack.StartsAt, pack.EndsAt, now),
        };
    }

    private static ThemeDefinition MakeBuiltinTheme(
        string slug,
        string name,
        string description,
        string mode,
        string particle,
        string banner,
        string emoji,
        bool isActive,
        int priority,
        ThemeTokens tokens,
        DateTimeOffset now)
    {
        return new ThemeDefinition
        {
            Id = DeterministicId("theme:" + slug),
            Slug = slug,
            Name = name,
            Description = description,
            Mode = mode,
            ParticleStyle = particle,
            BannerText = banner,
            AccentEmoji = emoji,
            IsBuiltin = true,
            IsActive = isActive,
            Priority = priority,
            Tokens = tokens,
            CreatedAt = now,
            UpdatedAt = now,
        };
    }

    private static SpecialPack MakeBuiltinSpecial(
        string slug,
        string title,
        string category,
        string badgeLabel,
        string description,
        string emoji,
        string accentColor,
        string themeId,
        bool isFeatured,
        DateTimeOffset now)
    {
        return new SpecialPack
        {
            Id = DeterministicId("special:" + slug),
            Slug = slug,
            Title = title,
            Category = category,
            BadgeLabel = badgeLabel,
            Description = description,
            Emoji = emoji,
            AccentColor = accentColor,
            ThemeId = themeId,
            IsBuiltin = true,
            IsActive = true,
            IsFeatured = isFeatured,
            CreatedAt = now,
            UpdatedAt = now,
        };
    }

    private static bool IsWithinWindow(DateTimeOffset? startsAt, DateTimeOffset? endsAt, DateTimeOffset now)
    {
        if (startsAt.HasValue && now < startsAt.Value) return false;
        if (endsAt.HasValue && now > endsAt.Value) return false;
        return true;
    }

    private static void ValidateSchedule(DateTimeOffset? startsAt, DateTimeOffset? endsAt)
    {
        if (startsAt.HasValue && endsAt.HasValue && endsAt.Value <= startsAt.Value)
        {
            throw new GameException(400, "End date must be after start date.");
        }
    }

    private static string ValidateRequiredText(string? raw, string field, int maxLen)
    {
        string trimmed = (raw ?? string.Empty).Trim();
        if (trimmed.Length == 0 || trimmed.Length > maxLen)
        {
            throw new GameException(400, $"{field} must be 1-{maxLen} characters.");
        }
        return trimmed;
    }

    private static string ValidateMode(string? raw)
    {
        string mode = (raw ?? "standard").Trim().ToLowerInvariant();
        if (!ValidModes.Contains(mode))
        {
            throw new GameException(400, "Theme mode must be 'standard' or 'festival'.");
        }
        return mode;
    }

    private static string ValidateParticle(string? raw)
    {
        string particle = (raw ?? "none").Trim().ToLowerInvariant();
        if (!ValidParticles.Contains(particle))
        {
            throw new GameException(400, "Invalid particle style.");
        }
        return particle;
    }

    private static string ValidateHex(string? raw, string field)
    {
        string value = (raw ?? string.Empty).Trim();
        if (!HexColorRegex.IsMatch(value))
        {
            throw new GameException(400, $"{field} must be a 6-digit hex color like #ff5c7a.");
        }
        return value.ToLowerInvariant();
    }

    private static ThemeTokens ValidateTokens(ThemeTokens? raw)
    {
        if (raw == null)
        {
            return new ThemeTokens();
        }
        return new ThemeTokens
        {
            Bg = ValidateHex(raw.Bg, "Background color"),
            BgDeep = ValidateHex(raw.BgDeep, "Deep background color"),
            Panel = ValidateHex(raw.Panel, "Panel color"),
            Panel2 = ValidateHex(raw.Panel2, "Secondary panel color"),
            Panel3 = ValidateHex(raw.Panel3, "Tertiary panel color"),
            Cream = ValidateHex(raw.Cream, "Text color"),
            Mint = ValidateHex(raw.Mint, "Mint / accent color"),
            Coral = ValidateHex(raw.Coral, "Coral / danger color"),
            Yellow = ValidateHex(raw.Yellow, "Primary yellow color"),
            Violet = ValidateHex(raw.Violet, "Violet highlight color"),
            Lavender = ValidateHex(raw.Lavender, "Lavender accent color"),
            Muted = ValidateHex(raw.Muted, "Muted text color"),
        };
    }

    private static string BuildUniqueSlugLocked(string name, IEnumerable<string> existingSlugs, string? current)
    {
        string baseSlug = Regex.Replace(name.ToLowerInvariant(), @"[^a-z0-9]+", "-").Trim('-');
        if (baseSlug.Length == 0) baseSlug = "custom";
        if (baseSlug.Length > 48) baseSlug = baseSlug.Substring(0, 48).Trim('-');
        HashSet<string> used = new HashSet<string>(existingSlugs, StringComparer.OrdinalIgnoreCase);
        if (!used.Contains(baseSlug) || string.Equals(baseSlug, current, StringComparison.OrdinalIgnoreCase))
        {
            return baseSlug;
        }
        int i = 2;
        while (used.Contains($"{baseSlug}-{i}")) i++;
        return $"{baseSlug}-{i}";
    }

    private static string DeterministicId(string key)
    {
        byte[] hash = SHA256.HashData(Encoding.UTF8.GetBytes("mrwhite:" + key));
        byte[] bytes = new byte[16];
        Array.Copy(hash, bytes, 16);
        bytes[6] = (byte)((bytes[6] & 0x0F) | 0x50);
        bytes[8] = (byte)((bytes[8] & 0x3F) | 0x80);
        return new Guid(bytes).ToString("D");
    }

    private static string TrimToMax(string value, int maxLen)
    {
        return value.Length <= maxLen ? value : value.Substring(0, maxLen).Trim();
    }
}
