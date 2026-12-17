// Configures the ASP.NET Core rate limiter from the "RateLimits" config section.
// It implements IConfigureOptions so the values are read when the app finishes
// building, which lets integration tests override them in configuration.

using System.Threading.RateLimiting;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.Extensions.Options;

namespace MrWhite.Server;

public class RateLimiterSetup : IConfigureOptions<RateLimiterOptions>
{
    private readonly RateLimitsOptions _limits;

    public RateLimiterSetup(IOptions<RateLimitsOptions> limits)
    {
        _limits = limits.Value;
    }

    public void Configure(RateLimiterOptions options)
    {
        options.OnRejected = async (context, cancellationToken) =>
        {
            context.HttpContext.Response.StatusCode = StatusCodes.Status429TooManyRequests;
            context.HttpContext.Response.ContentType = "application/json";
            await context.HttpContext.Response.WriteAsJsonAsync(
                new ErrorResponse { Error = "Too many requests. Please wait a moment." },
                cancellationToken);
        };

        options.AddPolicy("create", context => MakePartition(context, "create", _limits.CreatePerMinute));
        options.AddPolicy("join", context => MakePartition(context, "join", _limits.JoinPerMinute));
        options.AddPolicy("command", context => MakePartition(context, "command", _limits.CommandPerMinute));
        options.AddPolicy("hub", context => MakePartition(context, "hub", _limits.HubPerMinute));
    }

    // Each client IP gets its own fixed one-minute window for each policy.
    private static RateLimitPartition<string> MakePartition(HttpContext context, string policyName, int permitLimit)
    {
        string ip = context.Connection.RemoteIpAddress?.ToString() ?? "unknown";
        string key = policyName + ":" + ip;

        return RateLimitPartition.GetFixedWindowLimiter(key, _ => new FixedWindowRateLimiterOptions
        {
            PermitLimit = permitLimit,
            Window = TimeSpan.FromMinutes(1),
            QueueLimit = 0,
            AutoReplenishment = true
        });
    }
}
