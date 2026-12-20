// DTOs for Phase 2 themes, festival special packs, and runtime configuration.

using MrWhite.GameCore;

namespace MrWhite.Server;

public class ThemeTokens
{
    public string Bg { get; set; } = "#15122b";
    public string BgDeep { get; set; } = "#0b0919";
    public string Panel { get; set; } = "#221d44";
    public string Panel2 { get; set; } = "#2b2458";
    public string Panel3 { get; set; } = "#3a3175";
    public string Cream { get; set; } = "#fff6e5";
    public string Mint { get; set; } = "#3ddc97";
    public string Coral { get; set; } = "#ff5c7a";
    public string Yellow { get; set; } = "#ffc93c";
    public string Violet { get; set; } = "#6c4cf1";
    public string Lavender { get; set; } = "#b9aefa";
    public string Muted { get; set; } = "#cdc6f2";

    public ThemeTokens Clone()
    {
        return new ThemeTokens
        {
            Bg = Bg,
            BgDeep = BgDeep,
            Panel = Panel,
            Panel2 = Panel2,
            Panel3 = Panel3,
            Cream = Cream,
            Mint = Mint,
            Coral = Coral,
            Yellow = Yellow,
            Violet = Violet,
            Lavender = Lavender,
            Muted = Muted,
        };
    }
}

public class ThemeDefinition
{
    public string Id { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public string Slug { get; set; } = string.Empty;
    public string Description { get; set; } = string.Empty;
    public string Mode { get; set; } = "standard"; // standard | festival
    public ThemeTokens Tokens { get; set; } = new ThemeTokens();
    public string ParticleStyle { get; set; } = "none"; // none | confetti | lanterns | snow | hearts | petals | sparks
    public string BannerText { get; set; } = string.Empty;
    public string AccentEmoji { get; set; } = string.Empty;
    public bool IsBuiltin { get; set; }
    public bool IsActive { get; set; }
    public int Priority { get; set; }
    public DateTimeOffset? StartsAt { get; set; }
    public DateTimeOffset? EndsAt { get; set; }
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
    public DateTimeOffset UpdatedAt { get; set; } = DateTimeOffset.UtcNow;

    public ThemeDefinition Clone()
    {
        return new ThemeDefinition
        {
            Id = Id,
            Name = Name,
            Slug = Slug,
            Description = Description,
            Mode = Mode,
            Tokens = Tokens.Clone(),
            ParticleStyle = ParticleStyle,
            BannerText = BannerText,
            AccentEmoji = AccentEmoji,
            IsBuiltin = IsBuiltin,
            IsActive = IsActive,
            Priority = Priority,
            StartsAt = StartsAt,
            EndsAt = EndsAt,
            CreatedAt = CreatedAt,
            UpdatedAt = UpdatedAt,
        };
    }
}

public class SaveThemeRequest
{
    public string? Name { get; set; }
    public string? Description { get; set; }
    public string? Mode { get; set; }
    public ThemeTokens? Tokens { get; set; }
    public string? ParticleStyle { get; set; }
    public string? BannerText { get; set; }
    public string? AccentEmoji { get; set; }
    public bool? IsActive { get; set; }
    public int? Priority { get; set; }
    public DateTimeOffset? StartsAt { get; set; }
    public DateTimeOffset? EndsAt { get; set; }
}

public class SpecialPack
{
    public string Id { get; set; } = string.Empty;
    public string Title { get; set; } = string.Empty;
    public string Slug { get; set; } = string.Empty;
    public string Category { get; set; } = string.Empty;
    public string BadgeLabel { get; set; } = "Special";
    public string Description { get; set; } = string.Empty;
    public string Emoji { get; set; } = string.Empty;
    public string AccentColor { get; set; } = "#ffc93c";
    public string? ThemeId { get; set; }
    public bool IsBuiltin { get; set; }
    public bool IsActive { get; set; } = true;
    public bool IsFeatured { get; set; }
    public DateTimeOffset? StartsAt { get; set; }
    public DateTimeOffset? EndsAt { get; set; }
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
    public DateTimeOffset UpdatedAt { get; set; } = DateTimeOffset.UtcNow;

    public SpecialPack Clone()
    {
        return new SpecialPack
        {
            Id = Id,
            Title = Title,
            Slug = Slug,
            Category = Category,
            BadgeLabel = BadgeLabel,
            Description = Description,
            Emoji = Emoji,
            AccentColor = AccentColor,
            ThemeId = ThemeId,
            IsBuiltin = IsBuiltin,
            IsActive = IsActive,
            IsFeatured = IsFeatured,
            StartsAt = StartsAt,
            EndsAt = EndsAt,
            CreatedAt = CreatedAt,
            UpdatedAt = UpdatedAt,
        };
    }
}

public class SpecialPackView : SpecialPack
{
    public int ActiveWordCount { get; set; }
    public int TotalWordCount { get; set; }
    public bool IsCurrentlyLive { get; set; }
}

public class SaveSpecialPackRequest
{
    public string? Title { get; set; }
    public string? Category { get; set; }
    public string? BadgeLabel { get; set; }
    public string? Description { get; set; }
    public string? Emoji { get; set; }
    public string? AccentColor { get; set; }
    public string? ThemeId { get; set; }
    public bool? IsActive { get; set; }
    public bool? IsFeatured { get; set; }
    public DateTimeOffset? StartsAt { get; set; }
    public DateTimeOffset? EndsAt { get; set; }
}

public class AddSpecialWordRequest
{
    public string? A { get; set; }
    public string? B { get; set; }
}

public class AdminThemesResponse
{
    public bool PersistenceEnabled { get; set; }
    public string? ActiveThemeId { get; set; }
    public List<ThemeDefinition> Themes { get; set; } = new List<ThemeDefinition>();
}

public class AdminSpecialsResponse
{
    public bool PersistenceEnabled { get; set; }
    public List<SpecialPackView> Specials { get; set; } = new List<SpecialPackView>();
}

public class RuntimeConfigResponse
{
    public ThemeDefinition ActiveTheme { get; set; } = new ThemeDefinition();
    public List<SpecialPackView> ActiveSpecials { get; set; } = new List<SpecialPackView>();
    public List<WordPair> Words { get; set; } = new List<WordPair>();
    public List<string> Categories { get; set; } = new List<string>();
    public string AllCategory { get; set; } = Limits.AllCategory;
    public DateTimeOffset UpdatedAt { get; set; } = DateTimeOffset.UtcNow;
}
