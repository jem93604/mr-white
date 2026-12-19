// Shared helpers for the server tests: a WebApplicationFactory with test settings,
// a small HTTP client wrapper, and JSON reading utilities.

using System.Net.Http.Json;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.Mvc.Testing;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.Logging;

namespace MrWhite.Server.Tests;

public class MrWhiteFactory : WebApplicationFactory<Program>
{
    private readonly Dictionary<string, string?> _settings = new Dictionary<string, string?>();

    public MrWhiteFactory(Dictionary<string, string?>? overrides = null)
    {
        // Default test settings: no rate-limit surprises and no background cleanup.
        _settings["RateLimits:CreatePerMinute"] = "1000";
        _settings["RateLimits:JoinPerMinute"] = "1000";
        _settings["RateLimits:CommandPerMinute"] = "10000";
        _settings["RateLimits:HubPerMinute"] = "10000";
        _settings["RoomCleanup:SweepIntervalSeconds"] = "3600";
        _settings["RoomCleanup:EmptyRoomGraceMinutes"] = "100000";
        _settings["RoomCleanup:IdleRoomMinutes"] = "100000";

        if (overrides != null)
        {
            foreach (KeyValuePair<string, string?> pair in overrides)
            {
                _settings[pair.Key] = pair.Value;
            }
        }
    }

    protected override void ConfigureWebHost(IWebHostBuilder builder)
    {
        builder.UseEnvironment("Testing");

        builder.ConfigureAppConfiguration((context, config) =>
        {
            config.AddInMemoryCollection(_settings);
        });

        builder.ConfigureLogging(logging => logging.ClearProviders());
    }
}

public class TestPlayer
{
    public string RoomCode { get; set; } = string.Empty;
    public string Id { get; set; } = string.Empty;
    public string Token { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public bool IsHost { get; set; }
    public JsonNode State { get; set; } = JsonNode.Parse("{}")!;

    public string Phase
    {
        get { return TestJson.Text(State, "phase") ?? string.Empty; }
    }

    public string? Role
    {
        get { return TestJson.Text(State, "you", "role"); }
    }

    public string? Word
    {
        get { return TestJson.Text(State, "you", "word"); }
    }
}

public class TestApi
{
    private readonly HttpClient _http;

    public TestApi(HttpClient http)
    {
        _http = http;
    }

    public async Task<(HttpResponseMessage Response, JsonNode? Body)> SendAsync(
        HttpMethod method, string url, object? body = null, string? token = null)
    {
        HttpRequestMessage request = new HttpRequestMessage(method, url);
        if (body != null)
        {
            request.Content = JsonContent.Create(body);
        }
        if (token != null)
        {
            request.Headers.TryAddWithoutValidation("X-Player-Token", token);
        }

        HttpResponseMessage response = await _http.SendAsync(request);
        string text = await response.Content.ReadAsStringAsync();

        JsonNode? parsed = null;
        if (!string.IsNullOrWhiteSpace(text))
        {
            try
            {
                parsed = JsonNode.Parse(text);
            }
            catch (JsonException)
            {
                parsed = null;
            }
        }

        return (response, parsed);
    }

    public async Task<TestPlayer> CreateRoomAsync(string name, object? settings = null)
    {
        (HttpResponseMessage response, JsonNode? body) =
            await SendAsync(HttpMethod.Post, "/api/rooms", new { name, settings });

        Assert.True(response.IsSuccessStatusCode, "Create failed: " + response.StatusCode + " " + body?.ToJsonString());
        return ToPlayer(body!, name, true);
    }

    public async Task<TestPlayer> JoinAsync(string roomCode, string name)
    {
        (HttpResponseMessage response, JsonNode? body) =
            await SendAsync(HttpMethod.Post, "/api/rooms/" + roomCode + "/join", new { name });

        Assert.True(response.IsSuccessStatusCode, "Join failed: " + response.StatusCode + " " + body?.ToJsonString());
        return ToPlayer(body!, name, false);
    }

    public async Task<JsonNode> GetStateAsync(TestPlayer player)
    {
        (HttpResponseMessage response, JsonNode? body) =
            await SendAsync(HttpMethod.Get, "/api/rooms/" + player.RoomCode + "/state", null, player.Token);

        Assert.True(response.IsSuccessStatusCode, "State failed: " + response.StatusCode + " " + body?.ToJsonString());
        player.State = body!;
        return body!;
    }

    public async Task<HttpResponseMessage> PostCommandAsync(TestPlayer player, string action, object? body = null)
    {
        string url = "/api/rooms/" + player.RoomCode + "/" + action;
        (HttpResponseMessage response, _) = await SendAsync(HttpMethod.Post, url, body, player.Token);
        return response;
    }

    public async Task CommandOkAsync(TestPlayer player, string action, object? body = null)
    {
        HttpResponseMessage response = await PostCommandAsync(player, action, body);
        string text = await response.Content.ReadAsStringAsync();
        Assert.True(response.IsSuccessStatusCode, action + " failed: " + response.StatusCode + " " + text);
        await GetStateAsync(player);
    }

    public async Task RefreshAllAsync(List<TestPlayer> players)
    {
        foreach (TestPlayer player in players)
        {
            await GetStateAsync(player);
        }
    }

    public async Task<List<TestPlayer>> CreateGameAsync(int playerCount, int undercoverCount, int mrWhiteCount)
    {
        TestPlayer host = await CreateRoomAsync(
            "P1",
            new { playerCount, undercoverCount, mrWhiteCount, category = "All" });

        List<TestPlayer> players = new List<TestPlayer>();
        players.Add(host);

        for (int number = 2; number <= playerCount; number++)
        {
            TestPlayer player = await JoinAsync(host.RoomCode, "P" + number);
            players.Add(player);
        }

        return players;
    }

    public async Task StartAndSeeCardsAsync(List<TestPlayer> players)
    {
        await CommandOkAsync(players[0], "start");

        foreach (TestPlayer player in players)
        {
            await CommandOkAsync(player, "card-seen");
        }

        await RefreshAllAsync(players);
    }

    public async Task VoteAllAliveAsync(List<TestPlayer> players, string targetId)
    {
        foreach (TestPlayer player in players)
        {
            await GetStateAsync(player);
            bool alive = TestJson.Bool(player.State, "you", "isAlive") ?? false;
            if (!alive)
            {
                continue;
            }

            // The target cannot vote for themselves, so they vote for another living player.
            string voteTarget = targetId;
            if (player.Id == targetId)
            {
                voteTarget = FindOtherAliveId(player.State, player.Id);
            }

            HttpResponseMessage response = await PostCommandAsync(player, "vote", new { targetId = voteTarget });
            string text = await response.Content.ReadAsStringAsync();
            Assert.True(response.IsSuccessStatusCode, "Vote failed for " + player.Name + ": " + response.StatusCode + " " + text);
        }

        await RefreshAllAsync(players);
    }

    private static string FindOtherAliveId(JsonNode state, string playerId)
    {
        JsonArray players = TestJson.Array(state, "players")!;
        foreach (JsonNode? entry in players)
        {
            string? otherId = TestJson.Text(entry, "id");
            bool alive = TestJson.Bool(entry, "isAlive") ?? false;
            if (otherId != null && otherId != playerId && alive)
            {
                return otherId;
            }
        }
        throw new InvalidOperationException("No other living player to vote for.");
    }

    private static TestPlayer ToPlayer(JsonNode body, string name, bool isHost)
    {
        TestPlayer player = new TestPlayer();
        player.RoomCode = TestJson.Text(body, "roomCode")!;
        player.Id = TestJson.Text(body, "playerId")!;
        player.Token = TestJson.Text(body, "token")!;
        player.Name = name;
        player.IsHost = isHost;
        player.State = body["state"]!;
        return player;
    }
}

// Small helpers that walk a JsonNode tree without throwing on missing values.
public static class TestJson
{
    public static string? Text(JsonNode? node, params string[] path)
    {
        JsonNode? found = Find(node, path);
        if (found == null)
        {
            return null;
        }
        return found.GetValue<string>();
    }

    public static int? Int(JsonNode? node, params string[] path)
    {
        JsonNode? found = Find(node, path);
        if (found == null)
        {
            return null;
        }
        return found.GetValue<int>();
    }

    public static bool? Bool(JsonNode? node, params string[] path)
    {
        JsonNode? found = Find(node, path);
        if (found == null)
        {
            return null;
        }
        return found.GetValue<bool>();
    }

    public static JsonArray? Array(JsonNode? node, params string[] path)
    {
        JsonNode? found = Find(node, path);
        return found as JsonArray;
    }

    private static JsonNode? Find(JsonNode? node, string[] path)
    {
        JsonNode? current = node;
        foreach (string key in path)
        {
            if (current == null)
            {
                return null;
            }

            JsonObject? currentObject = current as JsonObject;
            if (currentObject == null)
            {
                return null;
            }

            current = currentObject[key];
        }
        return current;
    }
}

public static class TestAssert
{
    public static async Task ErrorAsync(HttpResponseMessage response, int statusCode, string message)
    {
        string text = await response.Content.ReadAsStringAsync();
        Assert.Equal(statusCode, (int)response.StatusCode);

        JsonNode? body = null;
        try
        {
            body = JsonNode.Parse(text);
        }
        catch (JsonException)
        {
        }

        Assert.NotNull(body);
        Assert.Equal(message, TestJson.Text(body, "error"));
    }

    public static List<TestPlayer> Living(List<TestPlayer> players)
    {
        List<TestPlayer> living = new List<TestPlayer>();
        foreach (TestPlayer player in players)
        {
            bool alive = TestJson.Bool(player.State, "you", "isAlive") ?? false;
            if (alive)
            {
                living.Add(player);
            }
        }
        return living;
    }

    public static TestPlayer FindByRole(List<TestPlayer> players, string role)
    {
        foreach (TestPlayer player in players)
        {
            if (player.Role == role)
            {
                return player;
            }
        }
        throw new InvalidOperationException("No player with role " + role + " was found.");
    }

    public static TestPlayer FindOther(List<TestPlayer> players, TestPlayer player)
    {
        foreach (TestPlayer other in players)
        {
            if (other.Id != player.Id)
            {
                return other;
            }
        }
        throw new InvalidOperationException("No other player was found.");
    }
}
