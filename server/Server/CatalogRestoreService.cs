// Hydrates the dynamic word catalog from Supabase on startup so admin edits
// persist across server restarts and deployments.

namespace MrWhite.Server;

public class CatalogRestoreService : IHostedService
{
    private readonly WordCatalogService _wordCatalog;
    private readonly ILogger<CatalogRestoreService> _logger;

    public CatalogRestoreService(
        WordCatalogService wordCatalog,
        ILogger<CatalogRestoreService> logger)
    {
        _wordCatalog = wordCatalog;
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
    }

    public Task StopAsync(CancellationToken cancellationToken)
    {
        return Task.CompletedTask;
    }
}
