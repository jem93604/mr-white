// Values read from the "RoomCleanup" section of appsettings.json.

namespace MrWhite.Server;

public class RoomCleanupOptions
{
    public int SweepIntervalSeconds { get; set; } = 60;
    public int EmptyRoomGraceMinutes { get; set; } = 10;
    public int IdleRoomMinutes { get; set; } = 60;
}
