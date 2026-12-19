// Tests for the cumulative session scoreboard and host kick feature.

using System.Collections.Concurrent;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.AspNetCore.Http.Connections;
using Microsoft.AspNetCore.SignalR.Client;

namespace MrWhite.Server.Tests;

public class KickAndScoreboardTests
{
    private static TestApi MakeApi(MrWhiteFactory factory)
    {
        return new TestApi(factory.CreateClient());
    }

    private static async Task OpenVotingAsync(TestApi api, List<TestPlayer> players)
    {
        await api.CommandOkAsync(players[0], "open-voting");
        await api.RefreshAllAsync(players);
    }

    private static async Task EliminateAsync(TestApi api, List<TestPlayer> players, TestPlayer target)
    {
        await OpenVotingAsync(api, players);
        await api.VoteAllAliveAsync(players, target.Id);
    }

    private static int PlayerScore(JsonNode state, string playerId)
    {
        JsonArray players = TestJson.Array(state, "players")!;
        foreach (JsonNode? entry in players)
        {
            if (TestJson.Text(entry, "id") == playerId)
            {
                return TestJson.Int(entry, "score")!.Value;
            }
        }
        throw new InvalidOperationException("Player not found in view: " + playerId);
    }

    private static Dictionary<string, int> ResultPoints(JsonNode state)
    {
        Dictionary<string, int> points = new Dictionary<string, int>();
        JsonArray entries = TestJson.Array(state, "results", "entries")!;
        foreach (JsonNode? entry in entries)
        {
            string id = TestJson.Text(entry, "playerId")!;
            points[id] = TestJson.Int(entry, "points")!.Value;
        }
        return points;
    }

    private static bool HasPlayer(JsonNode state, string playerId)
    {
        JsonArray players = TestJson.Array(state, "players")!;
        foreach (JsonNode? entry in players)
        {
            if (TestJson.Text(entry, "id") == playerId)
            {
                return true;
            }
        }
        return false;
    }

    private static HubConnection CreateConnection(
        MrWhiteFactory factory,
        ConcurrentQueue<JsonElement> stateMessages,
        ConcurrentQueue<JsonElement> kickedMessages)
    {
        Uri hubUrl = new Uri(factory.Server.BaseAddress, "hubs/game");

        HubConnection connection = new HubConnectionBuilder()
            .WithUrl(hubUrl, options =>
            {
                options.Transports = HttpTransportType.LongPolling;
                options.HttpMessageHandlerFactory = _ => factory.Server.CreateHandler();
            })
            .Build();

        connection.On<JsonElement>("StateMessage", message => stateMessages.Enqueue(message));
        connection.On<JsonElement>("Kicked", message => kickedMessages.Enqueue(message));
        return connection;
    }

    private static async Task<JsonElement> WaitForAsync(
        ConcurrentQueue<JsonElement> queue, Func<JsonElement, bool> matches, string label)
    {
        DateTime deadline = DateTime.UtcNow.AddSeconds(10);

        while (DateTime.UtcNow < deadline)
        {
            JsonElement candidate;
            while (queue.TryDequeue(out candidate))
            {
                if (matches(candidate))
                {
                    return candidate;
                }
            }
            await Task.Delay(25);
        }

        throw new TimeoutException("Timed out waiting for " + label + ".");
    }

    [Fact]
    public async Task Scoreboard_StartsAtZeroAndAccumulatesAcrossRestart()
    {
        using MrWhiteFactory factory = new MrWhiteFactory();
        TestApi api = MakeApi(factory);
        List<TestPlayer> players = await api.CreateGameAsync(4, 1, 0);
        TestPlayer host = players[0];
        await api.RefreshAllAsync(players);

        // Starts at 0 gamesPlayed and 0 score for every player.
        Assert.Equal(0, TestJson.Int(host.State, "gamesPlayed"));
        foreach (TestPlayer player in players)
        {
            Assert.Equal(0, PlayerScore(host.State, player.Id));
        }

        // Game 1: vote out the Undercover so Civilians win (2 pts each surviving civilian).
        await api.StartAndSeeCardsAsync(players);
        TestPlayer undercover1 = TestAssert.FindByRole(players, "undercover");
        await EliminateAsync(api, players, undercover1);
        await api.CommandOkAsync(host, "continue");
        await api.RefreshAllAsync(players);

        Assert.Equal("results", host.Phase);
        Assert.Equal(1, TestJson.Int(host.State, "gamesPlayed"));
        Dictionary<string, int> expected = ResultPoints(host.State);
        foreach (TestPlayer player in players)
        {
            Assert.Equal(expected[player.Id], PlayerScore(host.State, player.Id));
        }

        // Restart preserves gamesPlayed and per-player scores.
        await api.CommandOkAsync(host, "restart");
        await api.RefreshAllAsync(players);

        Assert.Equal("lobby", host.Phase);
        Assert.Equal(1, TestJson.Int(host.State, "gamesPlayed"));
        foreach (TestPlayer player in players)
        {
            Assert.Equal(expected[player.Id], PlayerScore(host.State, player.Id));
        }

        // Game 2: eliminate two civilians so Undercover wins by parity (4 pts).
        await api.StartAndSeeCardsAsync(players);
        List<TestPlayer> civilians2 = players.Where(p => p.Role == "civilian").ToList();
        await EliminateAsync(api, players, civilians2[0]);
        await api.CommandOkAsync(host, "continue");
        await api.RefreshAllAsync(players);
        await EliminateAsync(api, players, civilians2[1]);
        await api.CommandOkAsync(host, "continue");
        await api.RefreshAllAsync(players);

        Assert.Equal("results", host.Phase);
        Assert.Equal(2, TestJson.Int(host.State, "gamesPlayed"));
        Dictionary<string, int> game2Points = ResultPoints(host.State);
        foreach (TestPlayer player in players)
        {
            expected[player.Id] = expected[player.Id] + game2Points[player.Id];
            Assert.Equal(expected[player.Id], PlayerScore(host.State, player.Id));
        }
    }

    [Fact]
    public async Task Scoreboard_MrWhiteCorrectGuessIncrementsGamesAndScores()
    {
        using MrWhiteFactory factory = new MrWhiteFactory();
        TestApi api = MakeApi(factory);
        List<TestPlayer> players = await api.CreateGameAsync(5, 1, 1);
        await api.StartAndSeeCardsAsync(players);

        TestPlayer host = players[0];
        TestPlayer mrWhite = TestAssert.FindByRole(players, "mrwhite");
        string civilianWord = TestAssert.FindByRole(players, "civilian").Word!;

        await EliminateAsync(api, players, mrWhite);
        await api.CommandOkAsync(host, "continue");
        await api.RefreshAllAsync(players);
        Assert.Equal("mrwhite-guess", host.Phase);
        Assert.Equal(0, TestJson.Int(host.State, "gamesPlayed"));

        await api.CommandOkAsync(mrWhite, "guess", new { guess = civilianWord });
        await api.RefreshAllAsync(players);

        Assert.Equal("results", host.Phase);
        Assert.Equal(1, TestJson.Int(host.State, "gamesPlayed"));
        Assert.Equal(6, PlayerScore(host.State, mrWhite.Id));
        foreach (TestPlayer player in players)
        {
            if (player.Id != mrWhite.Id)
            {
                Assert.Equal(0, PlayerScore(host.State, player.Id));
            }
        }
    }

    [Fact]
    public async Task Kick_RemovesPlayerDropsScoreAndInvalidatesToken()
    {
        using MrWhiteFactory factory = new MrWhiteFactory();
        TestApi api = MakeApi(factory);
        List<TestPlayer> players = await api.CreateGameAsync(4, 1, 0);
        TestPlayer host = players[0];
        TestPlayer target = players[1];

        // Finish one game so the target has a recorded score entry (win or lose), then return to lobby.
        await api.StartAndSeeCardsAsync(players);
        TestPlayer undercover = TestAssert.FindByRole(players, "undercover");
        await EliminateAsync(api, players, undercover);
        await api.CommandOkAsync(host, "continue");
        await api.CommandOkAsync(host, "restart");
        await api.RefreshAllAsync(players);

        // Kick target in lobby.
        await api.CommandOkAsync(host, "kick", new { targetId = target.Id });
        Assert.False(HasPlayer(host.State, target.Id));
        Assert.Equal(3, TestJson.Array(host.State, "players")!.Count);

        // Kicked player's old token is rejected on /state and commands.
        (HttpResponseMessage stateResponse, JsonNode? stateBody) =
            await api.SendAsync(HttpMethod.Get, "/api/rooms/" + host.RoomCode + "/state", null, target.Token);
        Assert.Equal(401, (int)stateResponse.StatusCode);
        Assert.Equal("Invalid player token.", TestJson.Text(stateBody, "error"));

        HttpResponseMessage cmdResponse = await api.PostCommandAsync(target, "card-seen");
        await TestAssert.ErrorAsync(cmdResponse, 401, "Invalid player token.");

        // GameRoom.SessionScores no longer contains the kicked player's id.
        GameRoom? room = factory.Services.GetService(typeof(RoomManager)) is RoomManager manager
            ? manager.FindRoom(host.RoomCode)
            : null;
        Assert.NotNull(room);
        Assert.False(room!.SessionScores.ContainsKey(target.Id));
    }

    [Fact]
    public async Task Kick_ValidationErrors()
    {
        using MrWhiteFactory factory = new MrWhiteFactory();
        TestApi api = MakeApi(factory);
        List<TestPlayer> players = await api.CreateGameAsync(4, 1, 0);
        TestPlayer host = players[0];
        TestPlayer guest = players[1];

        // Missing and invalid token -> 401.
        (HttpResponseMessage missingToken, _) = await api.SendAsync(
            HttpMethod.Post, "/api/rooms/" + host.RoomCode + "/kick", new { targetId = guest.Id });
        await TestAssert.ErrorAsync(missingToken, 401, "Missing player token.");

        (HttpResponseMessage badToken, _) = await api.SendAsync(
            HttpMethod.Post, "/api/rooms/" + host.RoomCode + "/kick", new { targetId = guest.Id }, "bad-token");
        await TestAssert.ErrorAsync(badToken, 401, "Invalid player token.");

        // Non-host -> 403.
        HttpResponseMessage nonHost = await api.PostCommandAsync(guest, "kick", new { targetId = players[2].Id });
        await TestAssert.ErrorAsync(nonHost, 403, "Only the host can do that.");

        // Missing/blank targetId -> 400.
        HttpResponseMessage missingTarget = await api.PostCommandAsync(host, "kick", new { targetId = "   " });
        await TestAssert.ErrorAsync(missingTarget, 400, "Pick a player to kick.");

        // Unknown player -> 404.
        HttpResponseMessage unknownTarget = await api.PostCommandAsync(host, "kick", new { targetId = "does-not-exist" });
        await TestAssert.ErrorAsync(unknownTarget, 404, "Player not found.");

        // Self-kick -> 400.
        HttpResponseMessage selfKick = await api.PostCommandAsync(host, "kick", new { targetId = host.Id });
        await TestAssert.ErrorAsync(selfKick, 400, "You cannot kick yourself.");

        // Outside lobby -> 409.
        await api.CommandOkAsync(host, "start");
        HttpResponseMessage outsideLobby = await api.PostCommandAsync(host, "kick", new { targetId = guest.Id });
        await TestAssert.ErrorAsync(outsideLobby, 409, "Players can only be kicked in the lobby.");
    }

    [Fact]
    public async Task Kick_NotifiesKickedSignalRConnectionAndUpdatesHost()
    {
        using MrWhiteFactory factory = new MrWhiteFactory();
        TestApi api = MakeApi(factory);
        List<TestPlayer> players = await api.CreateGameAsync(3, 1, 0);
        TestPlayer host = players[0];
        TestPlayer target = players[1];

        ConcurrentQueue<JsonElement> hostStates = new ConcurrentQueue<JsonElement>();
        ConcurrentQueue<JsonElement> hostKicked = new ConcurrentQueue<JsonElement>();
        HubConnection hostConnection = CreateConnection(factory, hostStates, hostKicked);

        ConcurrentQueue<JsonElement> targetStates = new ConcurrentQueue<JsonElement>();
        ConcurrentQueue<JsonElement> targetKicked = new ConcurrentQueue<JsonElement>();
        HubConnection targetConnection = CreateConnection(factory, targetStates, targetKicked);

        await hostConnection.StartAsync();
        await targetConnection.StartAsync();

        JsonElement hostJoin = await hostConnection.InvokeAsync<JsonElement>("JoinRoom", host.RoomCode, host.Token);
        JsonElement targetJoin = await targetConnection.InvokeAsync<JsonElement>("JoinRoom", target.RoomCode, target.Token);
        Assert.True(hostJoin.GetProperty("ok").GetBoolean());
        Assert.True(targetJoin.GetProperty("ok").GetBoolean());

        await WaitForAsync(targetStates, state => state.GetProperty("players").GetArrayLength() == 3, "initial lobby state");

        await api.CommandOkAsync(host, "kick", new { targetId = target.Id });

        JsonElement kickedNotice = await WaitForAsync(targetKicked, _ => true, "Kicked event");
        Assert.Equal("You were removed from the room by the host.", kickedNotice.GetProperty("message").GetString());

        JsonElement hostUpdated = await WaitForAsync(
            hostStates, state => state.GetProperty("players").GetArrayLength() == 2, "host updated lobby state");
        Assert.Equal(2, hostUpdated.GetProperty("players").GetArrayLength());

        // Attempting to rejoin with the kicked token now fails.
        JsonElement rejoin = await targetConnection.InvokeAsync<JsonElement>("JoinRoom", target.RoomCode, target.Token);
        Assert.False(rejoin.GetProperty("ok").GetBoolean());
        Assert.Equal("Invalid player token.", rejoin.GetProperty("error").GetString());

        await hostConnection.DisposeAsync();
        await targetConnection.DisposeAsync();
    }
}
