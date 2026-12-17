// Values read from the "RateLimits" section of appsettings.json.
// Each number is the maximum number of requests allowed per minute per client IP.

namespace MrWhite.Server;

public class RateLimitsOptions
{
    public int CreatePerMinute { get; set; } = 5;
    public int JoinPerMinute { get; set; } = 20;
    public int CommandPerMinute { get; set; } = 120;
    public int HubPerMinute { get; set; } = 60;
}
