// Hydrates the dynamic word catalog from Supabase on startup so admin edits
// persist across server restarts and deployments.

namespace MrWhite.Server;

public class CatalogRestoreService : IHostedService
{
    private readonly WordCatalogService _wordCatalog;
    private readonly ThemeAndSpecialsService _themes;
    private readonly ILogger<CatalogRestoreService> _logger;

    public CatalogRestoreService(
        WordCatalogService wordCatalog,
        ThemeAndSpecialsService themes,
        ILogger<CatalogRestoreService> logger)
    {
        _wordCatalog = wordCatalog;
        _themes = themes;
        _logger = logger;
    }

    public async Task StartAsync(CancellationToken cancellationToken)
    {
        if (!_wordCatalog.PersistenceEnabled)
        {
            return;
        }

        try
        {
            await _wordCatalog.HydrateFromStoreAsync(cancellationToken);
            WordCatalogStats stats = _wordCatalog.GetStats();
            _logger.LogInformation(
                "Loaded word catalog from persistence ({Active} active, {Inactive} inactive, {Custom} custom).",
                stats.ActivePairs,
                stats.InactivePairs,
                stats.CustomPairs);
        }
        catch (Exception ex)
        {
            _logger.LogWarning(ex, "Failed to hydrate word catalog from persistence; continuing with built-in words.");
        }

        try
        {
            await _themes.HydrateFromStoreAsync(cancellationToken);
            _logger.LogInformation("Loaded themes and festival specials from persistence.");
        }
        catch (Exception ex)
        {
            _logger.LogWarning(ex, "Failed to hydrate themes/specials from persistence; continuing with defaults.");
        }
    }

    public Task StopAsync(CancellationToken cancellationToken)
    {
        return Task.CompletedTask;
    }
}
