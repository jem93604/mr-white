// Runs in the background and deletes rooms that nobody is using any more.

using Microsoft.Extensions.Options;

namespace MrWhite.Server;

public class RoomCleanupService : BackgroundService
{
    private readonly RoomManager _rooms;
    private readonly RoomPersistenceHelper _persistence;
    private readonly RoomCleanupOptions _options;
    private readonly ILogger<RoomCleanupService> _logger;

    public RoomCleanupService(
        RoomManager rooms,
        RoomPersistenceHelper persistence,
        IOptions<RoomCleanupOptions> options,
        ILogger<RoomCleanupService> logger)
    {
        _rooms = rooms;
        _persistence = persistence;
        _options = options.Value;
        _logger = logger;
    }

    protected override async Task ExecuteAsync(CancellationToken stoppingToken)
    {
        while (!stoppingToken.IsCancellationRequested)
        {
            try
            {
                List<string> removedCodes = _rooms.RemoveIdleRoomCodes(
                    DateTimeOffset.UtcNow,
                    TimeSpan.FromMinutes(_options.EmptyRoomGraceMinutes),
                    TimeSpan.FromMinutes(_options.IdleRoomMinutes));

                if (removedCodes.Count > 0)
                {
                    foreach (string code in removedCodes)
                    {
                        await _persistence.DeleteRoomAsync(code, stoppingToken);
                    }
                    _logger.LogInformation("Removed {Count} idle room(s).", removedCodes.Count);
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
