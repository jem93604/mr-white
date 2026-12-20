// Restores non-expired active rooms from Supabase on server startup so ongoing
// games survive Render restarts and deployments.

using Microsoft.Extensions.Options;

namespace MrWhite.Server;

public class RoomRestoreService : IHostedService
{
    private readonly IPersistenceStore _store;
    private readonly RoomManager _rooms;
    private readonly RoomCleanupOptions _cleanupOptions;
    private readonly ILogger<RoomRestoreService> _logger;

    public RoomRestoreService(
        IPersistenceStore store,
        RoomManager rooms,
        IOptions<RoomCleanupOptions> cleanupOptions,
        ILogger<RoomRestoreService> logger)
    {
        _store = store;
        _rooms = rooms;
        _cleanupOptions = cleanupOptions.Value;
        _logger = logger;
    }

    public async Task StartAsync(CancellationToken cancellationToken)
    {
        if (!_store.IsEnabled)
        {
            return;
        }

        try
        {
            List<RoomSnapshot> snapshots = await _store.LoadAllRoomSnapshotsAsync(cancellationToken);
            DateTimeOffset now = DateTimeOffset.UtcNow;
            TimeSpan idleLimit = TimeSpan.FromMinutes(_cleanupOptions.IdleRoomMinutes);

            int restored = 0;
            int expired = 0;

            foreach (RoomSnapshot snapshot in snapshots)
            {
                if (now - snapshot.LastActivityAt >= idleLimit)
                {
                    expired++;
                    try
                    {
                        await _store.DeleteRoomSnapshotAsync(snapshot.Code, cancellationToken);
                    }
                    catch (Exception ex)
                    {
                        _logger.LogWarning(ex, "Failed to remove expired snapshot {RoomCode}.", snapshot.Code);
                    }
                    continue;
                }

                if (_rooms.RestoreRoom(snapshot))
                {
                    restored++;
                }
            }

            if (restored > 0 || expired > 0)
            {
                _logger.LogInformation("Restored {Restored} room(s) from persistence ({Expired} expired snapshot(s) removed).", restored, expired);
            }
        }
        catch (Exception ex)
        {
            _logger.LogWarning(ex, "Failed to restore active rooms on startup; continuing with empty room store.");
        }
    }

    public Task StopAsync(CancellationToken cancellationToken)
    {
        return Task.CompletedTask;
    }
}
