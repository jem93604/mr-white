// Runs in the background and deletes rooms that nobody is using any more.

using Microsoft.Extensions.Options;

namespace MrWhite.Server;

public class RoomCleanupService : BackgroundService
{
    private readonly RoomManager _rooms;
    private readonly RoomCleanupOptions _options;
    private readonly ILogger<RoomCleanupService> _logger;

    public RoomCleanupService(RoomManager rooms, IOptions<RoomCleanupOptions> options, ILogger<RoomCleanupService> logger)
    {
        _rooms = rooms;
        _options = options.Value;
        _logger = logger;
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                int removed = _rooms.RemoveIdleRooms(
                    DateTimeOffset.UtcNow,
                    TimeSpan.FromMinutes(_options.EmptyRoomGraceMinutes),
                    TimeSpan.FromMinutes(_options.IdleRoomMinutes));

                if (removed > 0)
                {
                    _logger.LogInformation("Removed {Count} idle room(s).", removed);
                }
            }
            catch (Exception exception)
            {
                _logger.LogError(exception, "Room cleanup failed.");
            }

            await Task.Delay(TimeSpan.FromSeconds(_options.SweepIntervalSeconds), stoppingToken);
        }
    }
}
