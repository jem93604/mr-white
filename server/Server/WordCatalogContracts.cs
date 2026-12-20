// DTOs for the dynamic word catalog and Phase 1 admin word management endpoints.

using MrWhite.GameCore;

namespace MrWhite.Server;

public class ManagedWordPair
{
    public string Id { get; set; } = string.Empty;
    public string Category { get; set; } = string.Empty;
    public string A { get; set; } = string.Empty;
    public string B { get; set; } = string.Empty;
    public bool IsBuiltin { get; set; }
    public bool IsActive { get; set; } = true;
    public string? PackId { get; set; }
    public DateTimeOffset CreatedAt { get; set; } = DateTimeOffset.UtcNow;
    public DateTimeOffset UpdatedAt { get; set; } = DateTimeOffset.UtcNow;

    public WordPair ToGamePair()
    {
        return new WordPair
        {
            Category = Category,
            A = A,
            B = B,
        };
    }

    public ManagedWordPair Clone()
    {
        return new ManagedWordPair
        {
            Id = Id,
            Category = Category,
            A = A,
            B = B,
            IsBuiltin = IsBuiltin,
            IsActive = IsActive,
            PackId = PackId,
            CreatedAt = CreatedAt,
            UpdatedAt = UpdatedAt,
        };
    }
}

public class CreateWordPairRequest
{
    public string? Category { get; set; }
    public string? A { get; set; }
    public string? B { get; set; }
    public string? PackId { get; set; }
}

public class UpdateWordPairRequest
{
    public string? Category { get; set; }
    public string? A { get; set; }
    public string? B { get; set; }
    public bool? IsActive { get; set; }
    public string? PackId { get; set; }
}

public class BulkWordPairsRequest
{
    public List<CreateWordPairRequest> Items { get; set; } = new List<CreateWordPairRequest>();
}

public class BulkWordError
{
    public int Index { get; set; }
    public string Category { get; set; } = string.Empty;
    public string A { get; set; } = string.Empty;
    public string B { get; set; } = string.Empty;
    public string Error { get; set; } = string.Empty;
}

public class BulkWordPairsResponse
{
    public int AddedCount { get; set; }
    public int SkippedCount { get; set; }
    public List<ManagedWordPair> Added { get; set; } = new List<ManagedWordPair>();
    public List<BulkWordError> Errors { get; set; } = new List<BulkWordError>();
    public WordCatalogStats Stats { get; set; } = new WordCatalogStats();
}

public class CategoryCountView
{
    public string Category { get; set; } = string.Empty;
    public int ActiveCount { get; set; }
    public int InactiveCount { get; set; }
    public int TotalCount { get; set; }
}

public class WordCatalogStats
{
    public int TotalPairs { get; set; }
    public int ActivePairs { get; set; }
    public int InactivePairs { get; set; }
    public int BuiltinPairs { get; set; }
    public int CustomPairs { get; set; }
    public int CategoriesCount { get; set; }
    public List<CategoryCountView> CategoryCounts { get; set; } = new List<CategoryCountView>();
}

public class AdminWordsResponse
{
    public bool PersistenceEnabled { get; set; }
    public List<ManagedWordPair> Words { get; set; } = new List<ManagedWordPair>();
    public List<string> Categories { get; set; } = new List<string>();
    public WordCatalogStats Stats { get; set; } = new WordCatalogStats();
}

public class PublicWordCatalogResponse
{
    public List<WordPair> Words { get; set; } = new List<WordPair>();
    public List<string> Categories { get; set; } = new List<string>();
    public string AllCategory { get; set; } = Limits.AllCategory;
    public DateTimeOffset UpdatedAt { get; set; } = DateTimeOffset.UtcNow;
}

public class DeleteWordResponse
{
    public bool Ok { get; set; } = true;
    public bool RemovedPermanently { get; set; }
    public ManagedWordPair? Word { get; set; }
    public WordCatalogStats Stats { get; set; } = new WordCatalogStats();
}

public class ResetDefaultsResponse
{
    public int RestoredCount { get; set; }
    public WordCatalogStats Stats { get; set; } = new WordCatalogStats();
}
