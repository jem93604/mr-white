// Request and response body shapes for the REST API.
// The JSON property names are camelCase because ASP.NET Core uses web defaults.

using MrWhite.GameCore;

namespace MrWhite.Server;

public class CreateRoomRequest
{
    public string? Name { get; set; }
    public SettingsRequest? Settings { get; set; }
}

public class JoinRoomRequest
{
    public string? Name { get; set; }
}

public class SettingsRequest
{
    public int? PlayerCount { get; set; }
    public int? UndercoverCount { get; set; }
    public int? MrWhiteCount { get; set; }
    public string? Category { get; set; }
    public bool? MrWhiteHints { get; set; }
}

// The settings command wraps the settings object: { "settings": { ... } }.
public class SettingsBody
{
    public SettingsRequest? Settings { get; set; }
}

public class VoteRequest
{
    public string? TargetId { get; set; }
}

public class KickRequest
{
    public string? TargetId { get; set; }
}

public class GuessRequest
{
    public string? Guess { get; set; }
}

public class JoinResponse
{
    public string RoomCode { get; set; } = string.Empty;
    public string PlayerId { get; set; } = string.Empty;
    public string Token { get; set; } = string.Empty;
    public PlayerView State { get; set; } = new PlayerView();
}

public class OkResponse
{
    public bool Ok { get; set; } = true;
}

public class ErrorResponse
{
    public string Error { get; set; } = string.Empty;
}

public class CategoriesResponse
{
    public List<string> Categories { get; set; } = new List<string>();
    public string AllCategory { get; set; } = string.Empty;
}

public class HealthResponse
{
    public string Status { get; set; } = "ok";
}

// The hub's JoinRoom method returns this small object.
public class HubJoinResponse
{
    public bool Ok { get; set; }
    public string? Error { get; set; }
}

// Reads the X-Player-Token header and fails with the agreed 401 messages.
public static class RequestTokens
{
    public static string Read(HttpRequest request)
    {
        string value = request.Headers["X-Player-Token"].ToString();
        if (string.IsNullOrWhiteSpace(value))
        {
            throw new GameException(401, "Missing player token.");
        }
        return value.Trim();
    }

    public static string? ReadOptionalBearer(HttpRequest request)
    {
        string header = request.Headers.Authorization.ToString();
        if (string.IsNullOrWhiteSpace(header))
        {
            return null;
        }
        const string prefix = "Bearer ";
        if (!header.StartsWith(prefix, StringComparison.OrdinalIgnoreCase))
        {
            return null;
        }
        string token = header.Substring(prefix.Length).Trim();
        return token.Length > 0 ? token : null;
    }

    public static string ReadBearer(HttpRequest request)
    {
        string? token = ReadOptionalBearer(request);
        if (string.IsNullOrWhiteSpace(token))
        {
            throw new GameException(401, "Missing cloud session token.");
        }
        return token;
    }
}

// Converts the JSON settings body into a GameCore Settings object.
public static class SettingsMapper
{
    public static Settings? ToSettings(SettingsRequest? request)
    {
        if (request == null)
        {
            return null;
        }

        Settings settings = new Settings();
        settings.PlayerCount = request.PlayerCount ?? 0;
        settings.UndercoverCount = request.UndercoverCount ?? 0;
        settings.MrWhiteCount = request.MrWhiteCount ?? 0;
        settings.Category = (request.Category ?? string.Empty).Trim();
        settings.MrWhiteHints = request.MrWhiteHints ?? false;
        return settings;
    }
}
