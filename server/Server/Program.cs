// Builds the ASP.NET Core server: JSON REST endpoints, SignalR hub, CORS,
// rate limiting, static files and the background room cleanup service.

using System.Text.Json;
using Microsoft.AspNetCore.HttpOverrides;
using Microsoft.AspNetCore.RateLimiting;
using Microsoft.Extensions.Options;
using MrWhite.GameCore;
using MrWhite.Server;

WebApplicationBuilder builder = WebApplication.CreateBuilder(args);

// ---- Read options from appsettings.json -------------------------------------

// AllowedOrigins is a JSON string array, so we read its children into a List<string>.
List<string> allowedOrigins = new List<string>();
IConfigurationSection originsSection = builder.Configuration.GetSection("AllowedOrigins");
foreach (IConfigurationSection child in originsSection.GetChildren())
{
    if (!string.IsNullOrWhiteSpace(child.Value))
    {
        allowedOrigins.Add(child.Value);
    }
}
if (allowedOrigins.Count == 0)
{
    allowedOrigins.Add("http://localhost:5173");
}

// ---- Register services -----------------------------------------------------

builder.Services.Configure<RoomCleanupOptions>(builder.Configuration.GetSection("RoomCleanup"));
builder.Services.Configure<RateLimitsOptions>(builder.Configuration.GetSection("RateLimits"));

// Trust X-Forwarded-For / X-Forwarded-Proto from the hosting platform's reverse proxy
// so rate limiting partitions by real client IP instead of the proxy address.
builder.Services.Configure<ForwardedHeadersOptions>(options =>
{
    options.ForwardedHeaders = ForwardedHeaders.XForwardedFor | ForwardedHeaders.XForwardedProto;
    options.ForwardLimit = 1;
    options.KnownIPNetworks.Clear();
    options.KnownProxies.Clear();
});

// A singleton means every request and every hub connection shares the same rooms.
builder.Services.AddSingleton<RoomManager>(_ => new RoomManager());
builder.Services.AddSingleton<StatePublisher>();
builder.Services.AddHostedService<RoomCleanupService>();

builder.Services.AddSignalR().AddJsonProtocol(options =>
{
    // Make hub payload property names camelCase, like the REST endpoints.
    options.PayloadSerializerOptions.PropertyNamingPolicy = JsonNamingPolicy.CamelCase;
});

builder.Services.AddCors(options =>
{
    options.AddPolicy("AppCors", policy =>
    {
        policy.WithOrigins(allowedOrigins.ToArray())
            .AllowAnyHeader()
            .AllowAnyMethod()
            .AllowCredentials(); // SignalR needs credentials support.
    });
});

// RateLimiterSetup (a separate class) adds the four named policies.
builder.Services.AddRateLimiter(options => { });
builder.Services.AddSingleton<IConfigureOptions<RateLimiterOptions>, RateLimiterSetup>();

WebApplication app = builder.Build();

// ---- Middleware order matters ----------------------------------------------

app.UseForwardedHeaders();

// Last line of defence: any exception we did not expect becomes a generic JSON 500.
app.UseExceptionHandler(errorApp =>
{
    errorApp.Run(async context =>
    {
        context.Response.StatusCode = StatusCodes.Status500InternalServerError;
        context.Response.ContentType = "application/json";
        await context.Response.WriteAsJsonAsync(new ErrorResponse { Error = "Unexpected server error." });
    });
});

// Our own errors (GameException) are turned into the right 4xx JSON response.
app.UseMiddleware<GameExceptionMiddleware>();

app.UseCors("AppCors");
app.UseDefaultFiles();
app.UseStaticFiles();
app.UseRateLimiter();

// ---- REST endpoints --------------------------------------------------------

app.MapGet("/api/health", () => Results.Ok(new HealthResponse()));

// Lets a client fill its category picker without hardcoding the word list.
app.MapGet("/api/categories", () => Results.Ok(new CategoriesResponse
{
    Categories = Words.Categories,
    AllCategory = Limits.AllCategory,
}));

app.MapPost("/api/rooms", (CreateRoomRequest? body, RoomManager rooms) =>
{
    Settings? settings = SettingsMapper.ToSettings(body == null ? null : body.Settings);
    RoomJoinResult result = rooms.CreateRoom(body == null ? null : body.Name, settings);
    return Results.Created("/api/rooms/" + result.Room.Code, MakeJoinResponse(result));
}).RequireRateLimiting("create");

app.MapPost("/api/rooms/{code}/join", (string code, JoinRoomRequest? body, RoomManager rooms) =>
{
    RoomJoinResult result = rooms.Join(code, body == null ? null : body.Name);
    return Results.Ok(MakeJoinResponse(result));
}).RequireRateLimiting("join");

app.MapGet("/api/rooms/{code}/state", (string code, HttpRequest request, RoomManager rooms) =>
{
    string token = RequestTokens.Read(request);
    PlayerView view = rooms.GetState(code, token);
    return Results.Ok(view);
}).RequireRateLimiting("command");

app.MapPost("/api/rooms/{code}/settings", async (string code, SettingsBody? body, HttpRequest request, RoomManager rooms, StatePublisher publisher) =>
{
    string token = RequestTokens.Read(request);
    Settings? settings = SettingsMapper.ToSettings(body == null ? null : body.Settings);
    if (settings == null)
    {
        throw new GameException(400, "Invalid settings.");
    }

    GameRoom room = rooms.UpdateSettings(code, token, settings);
    await publisher.PublishRoom(room);
    return Results.Ok(new OkResponse());
}).RequireRateLimiting("command");

app.MapPost("/api/rooms/{code}/start", async (string code, HttpRequest request, RoomManager rooms, StatePublisher publisher) =>
{
    string token = RequestTokens.Read(request);
    GameRoom room = rooms.Start(code, token);
    await publisher.PublishRoom(room);
    return Results.Ok(new OkResponse());
}).RequireRateLimiting("command");

app.MapPost("/api/rooms/{code}/card-seen", async (string code, HttpRequest request, RoomManager rooms, StatePublisher publisher) =>
{
    string token = RequestTokens.Read(request);
    GameRoom room = rooms.MarkCardSeen(code, token);
    await publisher.PublishRoom(room);
    return Results.Ok(new OkResponse());
}).RequireRateLimiting("command");

app.MapPost("/api/rooms/{code}/open-voting", async (string code, HttpRequest request, RoomManager rooms, StatePublisher publisher) =>
{
    string token = RequestTokens.Read(request);
    GameRoom room = rooms.OpenVoting(code, token);
    await publisher.PublishRoom(room);
    return Results.Ok(new OkResponse());
}).RequireRateLimiting("command");

app.MapPost("/api/rooms/{code}/vote", async (string code, VoteRequest? body, HttpRequest request, RoomManager rooms, StatePublisher publisher) =>
{
    string token = RequestTokens.Read(request);
    string? targetId = body == null ? null : body.TargetId;
    GameRoom room = rooms.Vote(code, token, targetId);
    await publisher.PublishRoom(room);
    return Results.Ok(new OkResponse());
}).RequireRateLimiting("command");

app.MapPost("/api/rooms/{code}/continue", async (string code, HttpRequest request, RoomManager rooms, StatePublisher publisher) =>
{
    string token = RequestTokens.Read(request);
    GameRoom room = rooms.Continue(code, token);
    await publisher.PublishRoom(room);
    return Results.Ok(new OkResponse());
}).RequireRateLimiting("command");

app.MapPost("/api/rooms/{code}/guess", async (string code, GuessRequest? body, HttpRequest request, RoomManager rooms, StatePublisher publisher) =>
{
    string token = RequestTokens.Read(request);
    string? guess = body == null ? null : body.Guess;
    GameRoom room = rooms.Guess(code, token, guess);
    await publisher.PublishRoom(room);
    return Results.Ok(new OkResponse());
}).RequireRateLimiting("command");

app.MapPost("/api/rooms/{code}/leave", async (string code, HttpRequest request, RoomManager rooms, StatePublisher publisher) =>
{
    string token = RequestTokens.Read(request);
    LeaveResult result = rooms.Leave(code, token);
    if (result.Room != null)
    {
        await publisher.PublishRoom(result.Room);
    }
    return Results.Ok(new OkResponse());
}).RequireRateLimiting("command");

app.MapPost("/api/rooms/{code}/kick", async (string code, KickRequest? body, HttpRequest request, RoomManager rooms, StatePublisher publisher) =>
{
    string token = RequestTokens.Read(request);
    string? targetId = body == null ? null : body.TargetId;
    KickResult result = rooms.Kick(code, token, targetId);
    await publisher.NotifyKicked(result.KickedConnectionIds, "You were removed from the room by the host.");
    await publisher.PublishRoom(result.Room);
    return Results.Ok(new OkResponse());
}).RequireRateLimiting("command");

app.MapPost("/api/rooms/{code}/restart", async (string code, HttpRequest request, RoomManager rooms, StatePublisher publisher) =>
{
    string token = RequestTokens.Read(request);
    GameRoom room = rooms.Restart(code, token);
    await publisher.PublishRoom(room);
    return Results.Ok(new OkResponse());
}).RequireRateLimiting("command");

app.MapHub<GameHub>("/hubs/game").RequireRateLimiting("hub");

app.Run();

// ---- Small helpers used above ---------------------------------------------

static JoinResponse MakeJoinResponse(RoomJoinResult result)
{
    JoinResponse response = new JoinResponse();
    response.RoomCode = result.Room.Code;
    response.PlayerId = result.Player.Id;
    response.Token = result.Player.Token;
    response.State = result.View;
    return response;
}

// WebApplicationFactory<Program> needs a public Program type to point at.
public partial class Program
{
}
