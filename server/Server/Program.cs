// Builds the ASP.NET Core server: JSON REST endpoints, SignalR hub, CORS,
// rate limiting, static files, optional Supabase persistence, and background services.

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

SupabaseOptions supabaseOptions = SupabaseOptions.LoadFrom(builder.Configuration);
PostgresOptions postgresOptions = PostgresOptions.LoadFrom(builder.Configuration);
builder.Services.AddSingleton(supabaseOptions);
builder.Services.AddSingleton(postgresOptions);
if (supabaseOptions.IsConfigured)
{
    builder.Services.AddHttpClient<IPersistenceStore, SupabasePersistenceStore>();
}
else if (postgresOptions.IsConfigured)
{
    builder.Services.AddSingleton<IPersistenceStore, PostgresPersistenceStore>();
}
else
{
    builder.Services.AddSingleton<IPersistenceStore, NullPersistenceStore>();
}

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
builder.Services.AddSingleton<WordCatalogService>();
builder.Services.AddSingleton<ThemeAndSpecialsService>();
builder.Services.AddSingleton<RoomManager>(sp => new RoomManager(null, sp.GetRequiredService<WordCatalogService>()));
builder.Services.AddSingleton<StatePublisher>();
builder.Services.AddSingleton<RoomPersistenceHelper>();
builder.Services.AddHostedService<CatalogRestoreService>();
builder.Services.AddHostedService<RoomRestoreService>();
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

app.MapGet("/api/persistence/status", (IPersistenceStore store) => Results.Ok(new PersistenceStatusResponse
{
    Enabled = store.IsEnabled,
}));

// Lets a client fill its category picker without hardcoding the word list.
app.MapGet("/api/categories", (WordCatalogService catalog) => Results.Ok(new CategoriesResponse
{
    Categories = catalog.GetActiveCategories(),
    AllCategory = Limits.AllCategory,
}));

// Public runtime word catalog so offline/pass-and-play clients can stay in sync with backoffice edits.
app.MapGet("/api/catalog/words", (WordCatalogService catalog) => Results.Ok(catalog.GetPublicCatalog()))
    .RequireRateLimiting("command");

// ---- Admin backoffice: Word management (open access for now) ---------------

app.MapGet("/api/admin/words", (string? search, string? category, bool? includeInactive, string? packId, WordCatalogService catalog) =>
{
    return Results.Ok(catalog.QueryAdminWords(search, category, includeInactive ?? true, packId));
}).RequireRateLimiting("command");

app.MapPost("/api/admin/words", async (CreateWordPairRequest? body, WordCatalogService catalog, CancellationToken ct) =>
{
    if (body == null)
    {
        throw new GameException(400, "Missing word pair payload.");
    }
    ManagedWordPair created = await catalog.AddWordAsync(body, ct);
    return Results.Created("/api/admin/words/" + created.Id, created);
}).RequireRateLimiting("command");

app.MapPost("/api/admin/words/bulk", async (BulkWordPairsRequest? body, WordCatalogService catalog, CancellationToken ct) =>
{
    if (body == null)
    {
        throw new GameException(400, "Missing bulk import payload.");
    }
    BulkWordPairsResponse result = await catalog.AddBulkAsync(body, ct);
    return Results.Ok(result);
}).RequireRateLimiting("command");

app.MapPost("/api/admin/words/reset-defaults", async (WordCatalogService catalog, CancellationToken ct) =>
{
    ResetDefaultsResponse result = await catalog.ResetDefaultsAsync(ct);
    return Results.Ok(result);
}).RequireRateLimiting("command");

app.MapPut("/api/admin/words/{id}", async (string id, UpdateWordPairRequest? body, WordCatalogService catalog, CancellationToken ct) =>
{
    if (body == null)
    {
        throw new GameException(400, "Missing update payload.");
    }
    ManagedWordPair updated = await catalog.UpdateWordAsync(id, body, ct);
    return Results.Ok(updated);
}).RequireRateLimiting("command");

app.MapDelete("/api/admin/words/{id}", async (string id, bool? hard, WordCatalogService catalog, CancellationToken ct) =>
{
    DeleteWordResponse result = await catalog.DeleteWordAsync(id, hard ?? false, ct);
    return Results.Ok(result);
}).RequireRateLimiting("command");

// ---- Phase 2: Public runtime config (active theme + specials + words) ------

app.MapGet("/api/catalog/runtime", (ThemeAndSpecialsService themes) => Results.Ok(themes.GetRuntimeConfig()))
    .RequireRateLimiting("command");

// ---- Phase 2: Admin Themes Studio (open access for now) --------------------

app.MapGet("/api/admin/themes", (ThemeAndSpecialsService themes) => Results.Ok(themes.GetAdminThemes()))
    .RequireRateLimiting("command");

app.MapPost("/api/admin/themes", async (SaveThemeRequest? body, ThemeAndSpecialsService themes, CancellationToken ct) =>
{
    if (body == null) throw new GameException(400, "Missing theme payload.");
    ThemeDefinition created = await themes.CreateThemeAsync(body, ct);
    return Results.Created("/api/admin/themes/" + created.Id, created);
}).RequireRateLimiting("command");

app.MapPut("/api/admin/themes/{id}", async (string id, SaveThemeRequest? body, ThemeAndSpecialsService themes, CancellationToken ct) =>
{
    if (body == null) throw new GameException(400, "Missing theme update payload.");
    ThemeDefinition updated = await themes.UpdateThemeAsync(id, body, ct);
    return Results.Ok(updated);
}).RequireRateLimiting("command");

app.MapPost("/api/admin/themes/{id}/activate", async (string id, ThemeAndSpecialsService themes, CancellationToken ct) =>
{
    ThemeDefinition activated = await themes.ActivateThemeAsync(id, ct);
    return Results.Ok(activated);
}).RequireRateLimiting("command");

app.MapPost("/api/admin/themes/{id}/duplicate", async (string id, ThemeAndSpecialsService themes, CancellationToken ct) =>
{
    ThemeDefinition copy = await themes.DuplicateThemeAsync(id, ct);
    return Results.Created("/api/admin/themes/" + copy.Id, copy);
}).RequireRateLimiting("command");

app.MapDelete("/api/admin/themes/{id}", async (string id, ThemeAndSpecialsService themes, CancellationToken ct) =>
{
    await themes.DeleteThemeAsync(id, ct);
    return Results.Ok(new OkResponse());
}).RequireRateLimiting("command");

// ---- Phase 2: Admin Festivals & Special Word Packs -------------------------

app.MapGet("/api/admin/specials", (ThemeAndSpecialsService themes) => Results.Ok(themes.GetAdminSpecials()))
    .RequireRateLimiting("command");

app.MapPost("/api/admin/specials", async (SaveSpecialPackRequest? body, ThemeAndSpecialsService themes, CancellationToken ct) =>
{
    if (body == null) throw new GameException(400, "Missing special pack payload.");
    SpecialPackView created = await themes.CreateSpecialPackAsync(body, ct);
    return Results.Created("/api/admin/specials/" + created.Id, created);
}).RequireRateLimiting("command");

app.MapPut("/api/admin/specials/{id}", async (string id, SaveSpecialPackRequest? body, ThemeAndSpecialsService themes, CancellationToken ct) =>
{
    if (body == null) throw new GameException(400, "Missing special pack update payload.");
    SpecialPackView updated = await themes.UpdateSpecialPackAsync(id, body, ct);
    return Results.Ok(updated);
}).RequireRateLimiting("command");

app.MapPost("/api/admin/specials/{id}/toggle", async (string id, ThemeAndSpecialsService themes, CancellationToken ct) =>
{
    SpecialPackView updated = await themes.ToggleSpecialPackAsync(id, ct);
    return Results.Ok(updated);
}).RequireRateLimiting("command");

app.MapDelete("/api/admin/specials/{id}", async (string id, ThemeAndSpecialsService themes, CancellationToken ct) =>
{
    await themes.DeleteSpecialPackAsync(id, ct);
    return Results.Ok(new OkResponse());
}).RequireRateLimiting("command");

app.MapPost("/api/admin/specials/{id}/words", async (string id, AddSpecialWordRequest? body, ThemeAndSpecialsService themes, CancellationToken ct) =>
{
    if (body == null) throw new GameException(400, "Missing word pair payload.");
    ManagedWordPair created = await themes.AddWordToSpecialAsync(id, body, ct);
    return Results.Created("/api/admin/words/" + created.Id, created);
}).RequireRateLimiting("command");

// ---- Auth & profile endpoints (Supabase GoTrue + profiles) -----------------

app.MapPost("/api/auth/anonymous", async (AnonymousAuthRequest? body, IPersistenceStore store, CancellationToken ct) =>
{
    string displayName = ValidateDisplayName(body == null ? null : body.DisplayName);
    AuthSessionResponse session = await store.CreateAnonymousAccountAsync(displayName, ct);
    return Results.Ok(session);
}).RequireRateLimiting("join");

app.MapPost("/api/auth/refresh", async (RefreshTokenRequest? body, IPersistenceStore store, CancellationToken ct) =>
{
    string refreshToken = (body == null || body.RefreshToken == null) ? string.Empty : body.RefreshToken.Trim();
    if (refreshToken.Length == 0)
    {
        throw new GameException(400, "Missing refresh token.");
    }
    AuthSessionResponse session = await store.RefreshSessionAsync(refreshToken, ct);
    return Results.Ok(session);
}).RequireRateLimiting("join");

app.MapGet("/api/auth/me", async (HttpRequest request, IPersistenceStore store, CancellationToken ct) =>
{
    if (!store.IsEnabled)
    {
        throw new GameException(503, "Cloud persistence is not configured on this server.");
    }
    string token = RequestTokens.ReadBearer(request);
    ProfileView? profile = await store.GetProfileFromTokenAsync(token, ct);
    if (profile == null)
    {
        throw new GameException(401, "Invalid or expired cloud session.");
    }
    return Results.Ok(profile);
}).RequireRateLimiting("command");

app.MapPost("/api/auth/profile", async (UpdateProfileRequest? body, HttpRequest request, IPersistenceStore store, CancellationToken ct) =>
{
    string token = RequestTokens.ReadBearer(request);
    string displayName = ValidateDisplayName(body == null ? null : body.DisplayName);
    ProfileView profile = await store.UpdateDisplayNameAsync(token, displayName, ct);
    return Results.Ok(profile);
}).RequireRateLimiting("command");

// ---- Global leaderboard & match history ------------------------------------

app.MapGet("/api/leaderboard", async (int? limit, IPersistenceStore store, CancellationToken ct) =>
{
    if (!store.IsEnabled)
    {
        return Results.Ok(new LeaderboardResponse { Enabled = false });
    }
    int size = Math.Clamp(limit ?? 50, 1, 200);
    List<LeaderboardEntryView> entries = await store.GetLeaderboardAsync(size, ct);
    return Results.Ok(new LeaderboardResponse { Enabled = true, Entries = entries });
}).RequireRateLimiting("command");

app.MapGet("/api/matches", async (int? limit, IPersistenceStore store, CancellationToken ct) =>
{
    if (!store.IsEnabled)
    {
        return Results.Ok(new MatchHistoryResponse { Enabled = false });
    }
    int size = Math.Clamp(limit ?? 30, 1, 100);
    List<MatchHistoryItemView> matches = await store.GetRecentMatchesAsync(size, ct);
    return Results.Ok(new MatchHistoryResponse { Enabled = true, Matches = matches });
}).RequireRateLimiting("command");

// ---- Offline pass-and-play cloud backup ------------------------------------

app.MapGet("/api/backup", async (HttpRequest request, IPersistenceStore store, CancellationToken ct) =>
{
    if (!store.IsEnabled)
    {
        throw new GameException(503, "Cloud persistence is not configured on this server.");
    }
    string token = RequestTokens.ReadBearer(request);
    ProfileView? profile = await store.GetProfileFromTokenAsync(token, ct);
    if (profile == null)
    {
        throw new GameException(401, "Invalid or expired cloud session.");
    }
    OfflineBackupResponse backup = await store.LoadOfflineBackupAsync(profile.Id, ct);
    return Results.Ok(backup);
}).RequireRateLimiting("command");

app.MapPut("/api/backup", async (OfflineBackupPayload? body, HttpRequest request, IPersistenceStore store, CancellationToken ct) =>
{
    if (!store.IsEnabled)
    {
        throw new GameException(503, "Cloud persistence is not configured on this server.");
    }
    if (body == null)
    {
        throw new GameException(400, "Missing backup payload.");
    }
    string token = RequestTokens.ReadBearer(request);
    ProfileView? profile = await store.GetProfileFromTokenAsync(token, ct);
    if (profile == null)
    {
        throw new GameException(401, "Invalid or expired cloud session.");
    }
    OfflineBackupResponse saved = await store.SaveOfflineBackupAsync(profile.Id, body, ct);
    return Results.Ok(saved);
}).RequireRateLimiting("command");

// ---- Online rooms ----------------------------------------------------------

app.MapPost("/api/rooms", async (CreateRoomRequest? body, HttpRequest request, RoomManager rooms, IPersistenceStore store, RoomPersistenceHelper persistence, CancellationToken ct) =>
{
    string? accountId = await ResolveOptionalAccountId(request, store, ct);
    Settings? settings = SettingsMapper.ToSettings(body == null ? null : body.Settings);
    RoomJoinResult result = rooms.CreateRoom(body == null ? null : body.Name, settings, accountId);
    await persistence.PersistRoomAsync(result.Room, ct);
    return Results.Created("/api/rooms/" + result.Room.Code, MakeJoinResponse(result));
}).RequireRateLimiting("create");

app.MapPost("/api/rooms/{code}/join", async (string code, JoinRoomRequest? body, HttpRequest request, RoomManager rooms, IPersistenceStore store, RoomPersistenceHelper persistence, CancellationToken ct) =>
{
    string? accountId = await ResolveOptionalAccountId(request, store, ct);
    RoomJoinResult result = rooms.Join(code, body == null ? null : body.Name, accountId);
    await persistence.PersistRoomAsync(result.Room, ct);
    return Results.Ok(MakeJoinResponse(result));
}).RequireRateLimiting("join");

app.MapGet("/api/rooms/{code}/state", (string code, HttpRequest request, RoomManager rooms) =>
{
    string token = RequestTokens.Read(request);
    PlayerView view = rooms.GetState(code, token);
    return Results.Ok(view);
}).RequireRateLimiting("command");

app.MapPost("/api/rooms/{code}/settings", async (string code, SettingsBody? body, HttpRequest request, RoomManager rooms, StatePublisher publisher, RoomPersistenceHelper persistence, CancellationToken ct) =>
{
    string token = RequestTokens.Read(request);
    Settings? settings = SettingsMapper.ToSettings(body == null ? null : body.Settings);
    if (settings == null)
    {
        throw new GameException(400, "Invalid settings.");
    }

    GameRoom room = rooms.UpdateSettings(code, token, settings);
    await publisher.PublishRoom(room);
    await persistence.PersistRoomAsync(room, ct);
    return Results.Ok(new OkResponse());
}).RequireRateLimiting("command");

app.MapPost("/api/rooms/{code}/start", async (string code, HttpRequest request, RoomManager rooms, StatePublisher publisher, RoomPersistenceHelper persistence, CancellationToken ct) =>
{
    string token = RequestTokens.Read(request);
    GameRoom room = rooms.Start(code, token);
    await publisher.PublishRoom(room);
    await persistence.PersistRoomAsync(room, ct);
    return Results.Ok(new OkResponse());
}).RequireRateLimiting("command");

app.MapPost("/api/rooms/{code}/card-seen", async (string code, HttpRequest request, RoomManager rooms, StatePublisher publisher, RoomPersistenceHelper persistence, CancellationToken ct) =>
{
    string token = RequestTokens.Read(request);
    GameRoom room = rooms.MarkCardSeen(code, token);
    await publisher.PublishRoom(room);
    await persistence.PersistRoomAsync(room, ct);
    return Results.Ok(new OkResponse());
}).RequireRateLimiting("command");

app.MapPost("/api/rooms/{code}/open-voting", async (string code, HttpRequest request, RoomManager rooms, StatePublisher publisher, RoomPersistenceHelper persistence, CancellationToken ct) =>
{
    string token = RequestTokens.Read(request);
    GameRoom room = rooms.OpenVoting(code, token);
    await publisher.PublishRoom(room);
    await persistence.PersistRoomAsync(room, ct);
    return Results.Ok(new OkResponse());
}).RequireRateLimiting("command");

app.MapPost("/api/rooms/{code}/vote", async (string code, VoteRequest? body, HttpRequest request, RoomManager rooms, StatePublisher publisher, RoomPersistenceHelper persistence, CancellationToken ct) =>
{
    string token = RequestTokens.Read(request);
    string? targetId = body == null ? null : body.TargetId;
    GameRoom room = rooms.Vote(code, token, targetId);
    await publisher.PublishRoom(room);
    await persistence.PersistRoomAsync(room, ct);
    return Results.Ok(new OkResponse());
}).RequireRateLimiting("command");

app.MapPost("/api/rooms/{code}/continue", async (string code, HttpRequest request, RoomManager rooms, StatePublisher publisher, RoomPersistenceHelper persistence, CancellationToken ct) =>
{
    string token = RequestTokens.Read(request);
    GameRoom room = rooms.Continue(code, token);
    await publisher.PublishRoom(room);
    await persistence.PersistRoomAsync(room, ct);
    return Results.Ok(new OkResponse());
}).RequireRateLimiting("command");

app.MapPost("/api/rooms/{code}/guess", async (string code, GuessRequest? body, HttpRequest request, RoomManager rooms, StatePublisher publisher, RoomPersistenceHelper persistence, CancellationToken ct) =>
{
    string token = RequestTokens.Read(request);
    string? guess = body == null ? null : body.Guess;
    GameRoom room = rooms.Guess(code, token, guess);
    await publisher.PublishRoom(room);
    await persistence.PersistRoomAsync(room, ct);
    return Results.Ok(new OkResponse());
}).RequireRateLimiting("command");

app.MapPost("/api/rooms/{code}/leave", async (string code, HttpRequest request, RoomManager rooms, StatePublisher publisher, RoomPersistenceHelper persistence, CancellationToken ct) =>
{
    string token = RequestTokens.Read(request);
    LeaveResult result = rooms.Leave(code, token);
    if (result.RoomRemoved)
    {
        await persistence.DeleteRoomAsync(code.Trim().ToUpperInvariant(), ct);
    }
    else if (result.Room != null)
    {
        await publisher.PublishRoom(result.Room);
        await persistence.PersistRoomAsync(result.Room, ct);
    }
    return Results.Ok(new OkResponse());
}).RequireRateLimiting("command");

app.MapPost("/api/rooms/{code}/kick", async (string code, KickRequest? body, HttpRequest request, RoomManager rooms, StatePublisher publisher, RoomPersistenceHelper persistence, CancellationToken ct) =>
{
    string token = RequestTokens.Read(request);
    string? targetId = body == null ? null : body.TargetId;
    KickResult result = rooms.Kick(code, token, targetId);
    await publisher.NotifyKicked(result.KickedConnectionIds, "You were removed from the room by the host.");
    await publisher.PublishRoom(result.Room);
    await persistence.PersistRoomAsync(result.Room, ct);
    return Results.Ok(new OkResponse());
}).RequireRateLimiting("command");

app.MapPost("/api/rooms/{code}/restart", async (string code, HttpRequest request, RoomManager rooms, StatePublisher publisher, RoomPersistenceHelper persistence, CancellationToken ct) =>
{
    string token = RequestTokens.Read(request);
    GameRoom room = rooms.Restart(code, token);
    await publisher.PublishRoom(room);
    await persistence.PersistRoomAsync(room, ct);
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

static string ValidateDisplayName(string? name)
{
    string trimmed = (name ?? string.Empty).Trim();
    if (trimmed.Length < 1 || trimmed.Length > Limits.MaxNameLength)
    {
        throw new GameException(400, "Name must be 1-20 characters.");
    }
    return trimmed;
}

static async Task<string?> ResolveOptionalAccountId(HttpRequest request, IPersistenceStore store, CancellationToken ct)
{
    if (!store.IsEnabled)
    {
        return null;
    }
    string? bearer = RequestTokens.ReadOptionalBearer(request);
    if (string.IsNullOrWhiteSpace(bearer))
    {
        return null;
    }
    try
    {
        ProfileView? profile = await store.GetProfileFromTokenAsync(bearer, ct);
        return profile == null ? null : profile.Id;
    }
    catch (GameException)
    {
        // A stale cloud token should never block someone from joining a room.
        return null;
    }
}

// WebApplicationFactory<Program> needs a public Program type to point at.
public partial class Program
{
}
