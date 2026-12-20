// Tests for voluntary leave, host migration, empty-room cleanup, and mid-game host kick.

using System.Collections.Concurrent;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.AspNetCore.Http.Connections;
using Microsoft.AspNetCore.SignalR.Client;

namespace MrWhite.Server.Tests;

public class LeaveAndMidGameKickTests
{
    private static TestApi MakeApi(MrWhiteFactory factory)
    {
        return new TestApi(factory.CreateClient());
    }

    private static async Task LeaveOkAsync(TestApi api, TestPlayer player)
    {
        HttpResponseMessage response = await api.PostCommandAsync(player, "leave");
        string text = await response.Content.ReadAsStringAsync();
        Assert.True(response.IsSuccessStatusCode, "leave failed: " + response.StatusCode + " " + text);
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
    public async Task Leave_LobbyRemovesPlayerAndInvalidatesToken()
    {
        using MrWhiteFactory factory = new MrWhiteFactory();
        TestApi api = MakeApi(factory);
        List<TestPlayer> players = await api.CreateGameAsync(4, 1, 0);
        TestPlayer host = players[0];
        TestPlayer guest = players[1];

        await LeaveOkAsync(api, guest);
        await api.GetStateAsync(host);

        Assert.False(HasPlayer(host.State, guest.Id));
        Assert.Equal(3, TestJson.Array(host.State, "players")!.Count);

        (HttpResponseMessage stateResponse, JsonNode? body) =
            await api.SendAsync(HttpMethod.Get, "/api/rooms/" + host.RoomCode + "/state", null, guest.Token);
        Assert.Equal(401, (int)stateResponse.StatusCode);
        Assert.Equal("Invalid player token.", TestJson.Text(body, "error"));
    }

    [Fact]
    public async Task Leave_AuthErrors()
    {
        using MrWhiteFactory factory = new MrWhiteFactory();
        TestApi api = MakeApi(factory);
        List<TestPlayer> players = await api.CreateGameAsync(3, 1, 0);
        TestPlayer host = players[0];

        (HttpResponseMessage missingToken, _) = await api.SendAsync(
            HttpMethod.Post, "/api/rooms/" + host.RoomCode + "/leave");
        await TestAssert.ErrorAsync(missingToken, 401, "Missing player token.");

        (HttpResponseMessage badToken, _) = await api.SendAsync(
            HttpMethod.Post, "/api/rooms/" + host.RoomCode + "/leave", null, "bad-token");
        await TestAssert.ErrorAsync(badToken, 401, "Invalid player token.");

        (HttpResponseMessage unknownRoom, _) = await api.SendAsync(
            HttpMethod.Post, "/api/rooms/ZZZZ/leave", null, host.Token);
        await TestAssert.ErrorAsync(unknownRoom, 404, "Room not found.");
    }

    [Fact]
    public async Task Leave_HostMigrationPrefersConnectedPlayer()
    {
        using MrWhiteFactory factory = new MrWhiteFactory();
        TestApi api = MakeApi(factory);
        List<TestPlayer> players = await api.CreateGameAsync(3, 1, 0);
        TestPlayer host = players[0];
        TestPlayer disconnectedGuest = players[1];
        TestPlayer connectedGuest = players[2];

        ConcurrentQueue<JsonElement> hostStates = new ConcurrentQueue<JsonElement>();
        ConcurrentQueue<JsonElement> hostKicked = new ConcurrentQueue<JsonElement>();
        HubConnection hostConn = CreateConnection(factory, hostStates, hostKicked);

        ConcurrentQueue<JsonElement> connectedStates = new ConcurrentQueue<JsonElement>();
        ConcurrentQueue<JsonElement> connectedKicked = new ConcurrentQueue<JsonElement>();
        HubConnection connectedConn = CreateConnection(factory, connectedStates, connectedKicked);

        await hostConn.StartAsync();
        await connectedConn.StartAsync();

        Assert.True((await hostConn.InvokeAsync<JsonElement>("JoinRoom", host.RoomCode, host.Token)).GetProperty("ok").GetBoolean());
        Assert.True((await connectedConn.InvokeAsync<JsonElement>("JoinRoom", connectedGuest.RoomCode, connectedGuest.Token)).GetProperty("ok").GetBoolean());
        await WaitForAsync(connectedStates, s => s.GetProperty("players").GetArrayLength() == 3, "initial lobby");

        await LeaveOkAsync(api, host);

        JsonElement updated = await WaitForAsync(
            connectedStates,
            s => s.GetProperty("players").GetArrayLength() == 2 && s.GetProperty("hostId").GetString() == connectedGuest.Id,
            "host migrated to connected player");

        Assert.True(updated.GetProperty("you").GetProperty("isHost").GetBoolean());
        Assert.Empty(hostKicked); // Voluntary leave must not emit Kicked.
        Assert.NotEqual(disconnectedGuest.Id, updated.GetProperty("hostId").GetString());

        await hostConn.DisposeAsync();
        await connectedConn.DisposeAsync();
    }

    [Fact]
    public async Task Leave_HostMigrationFallsBackToFirstRemainingPlayer()
    {
        using MrWhiteFactory factory = new MrWhiteFactory();
        TestApi api = MakeApi(factory);
        List<TestPlayer> players = await api.CreateGameAsync(3, 1, 0);
        TestPlayer host = players[0];
        TestPlayer nextHost = players[1];
        TestPlayer third = players[2];

        await LeaveOkAsync(api, host);
        await api.GetStateAsync(nextHost);
        await api.GetStateAsync(third);

        Assert.Equal(nextHost.Id, TestJson.Text(nextHost.State, "hostId"));
        Assert.True(TestJson.Bool(nextHost.State, "you", "isHost"));
        Assert.False(TestJson.Bool(third.State, "you", "isHost"));

        // New host can immediately edit settings.
        await api.CommandOkAsync(nextHost, "settings", new
        {
            settings = new { playerCount = 3, undercoverCount = 1, mrWhiteCount = 0, category = "All" }
        });
    }

    [Fact]
    public async Task Leave_LastPlayerDeletesRoom()
    {
        using MrWhiteFactory factory = new MrWhiteFactory();
        TestApi api = MakeApi(factory);
        List<TestPlayer> players = await api.CreateGameAsync(3, 1, 0);
        string roomCode = players[0].RoomCode;

        foreach (TestPlayer player in players)
        {
            await LeaveOkAsync(api, player);
        }

        RoomManager manager = (RoomManager)factory.Services.GetService(typeof(RoomManager))!;
        Assert.Null(manager.FindRoom(roomCode));
    }

    [Fact]
    public async Task MidGameKick_DealingAdvancesWhenOnlyAfkPlayerHadNotSeenCard()
    {
        using MrWhiteFactory factory = new MrWhiteFactory();
        TestApi api = MakeApi(factory);
        List<TestPlayer> players = await api.CreateGameAsync(4, 1, 0);
        TestPlayer host = players[0];
        await api.CommandOkAsync(host, "start");
        await api.RefreshAllAsync(players);

        // Pick a Civilian to kick so the game does not end immediately.
        List<TestPlayer> civilians = players.Where(p => p.Role == "civilian" && p.Id != host.Id).ToList();
        TestPlayer afk = civilians[0];

        foreach (TestPlayer player in players)
        {
            if (player.Id != afk.Id)
            {
                await api.CommandOkAsync(player, "card-seen");
            }
        }

        await api.GetStateAsync(host);
        Assert.Equal("dealing", host.Phase);

        await api.CommandOkAsync(host, "kick", new { targetId = afk.Id });
        await api.GetStateAsync(host);

        Assert.Equal("discussion", host.Phase);
        Assert.False(HasPlayer(host.State, afk.Id));
    }

    [Fact]
    public async Task MidGameKick_VotingTalliesImmediatelyWhenLastNonVoterIsKicked()
    {
        using MrWhiteFactory factory = new MrWhiteFactory();
        TestApi api = MakeApi(factory);
        List<TestPlayer> players = await api.CreateGameAsync(5, 1, 0);
        TestPlayer host = players[0];
        await api.StartAndSeeCardsAsync(players);
        await api.CommandOkAsync(host, "open-voting");
        await api.RefreshAllAsync(players);

        List<TestPlayer> civilians = players.Where(p => p.Role == "civilian" && p.Id != host.Id).ToList();
        TestPlayer afk = civilians[0];
        TestPlayer target = civilians[1];

        foreach (TestPlayer voter in players)
        {
            if (voter.Id == afk.Id) continue;
            if (voter.Id == target.Id)
            {
                await api.CommandOkAsync(voter, "vote", new { targetId = host.Id });
            }
            else
            {
                await api.CommandOkAsync(voter, "vote", new { targetId = target.Id });
            }
        }

        await api.GetStateAsync(host);
        Assert.Equal("voting", host.Phase);

        await api.CommandOkAsync(host, "kick", new { targetId = afk.Id });
        await api.GetStateAsync(host);

        Assert.Equal("elimination", host.Phase);
        Assert.Equal(target.Id, TestJson.Text(host.State, "elimination", "playerId"));
    }

    [Fact]
    public async Task MidGameKick_RevoteCollapsesWhenTiedCandidateIsRemoved()
    {
        using MrWhiteFactory factory = new MrWhiteFactory();
        TestApi api = MakeApi(factory);
        List<TestPlayer> players = await api.CreateGameAsync(4, 1, 0);
        TestPlayer host = players[0];
        await api.StartAndSeeCardsAsync(players);
        await api.CommandOkAsync(host, "open-voting");
        await api.RefreshAllAsync(players);

        // Create a 2-way tie: p0->p2, p1->p2, p2->p3, p3->p3? Wait, can't self-vote.
        // Instead use: p0->p1, p1->p0, p2->p3, p3->p2 (4-way tie? No, 1 each).
        // For a 2-way tie among 4 players: p0->p2, p1->p2, p2->p3, p3->p1? No, p2=2, p3=1, p1=1.
        // With 4 players, 2-way tie: p0->p1, p1->p0, p2->p1, p3->p0 (p1=2, p0=2).
        TestPlayer p0 = players[0];
        TestPlayer p1 = players[1];
        TestPlayer p2 = players[2];
        TestPlayer p3 = players[3];

        await api.CommandOkAsync(p0, "vote", new { targetId = p1.Id });
        await api.CommandOkAsync(p1, "vote", new { targetId = p0.Id });
        await api.CommandOkAsync(p2, "vote", new { targetId = p1.Id });
        await api.CommandOkAsync(p3, "vote", new { targetId = p0.Id });
        await api.GetStateAsync(host);

        Assert.Equal("voting", host.Phase);
        Assert.Equal(2, TestJson.Array(host.State, "voting", "revoteCandidateIds")!.Count);

        // Kick the tied non-host candidate (p1). Only p0 remains in revote -> revote clears.
        // If p1 is the Undercover, removing p1 also ends the game for Civilians.
        await api.CommandOkAsync(host, "kick", new { targetId = p1.Id });
        await api.GetStateAsync(host);

        if (p1.Role == "undercover")
        {
            Assert.Equal("results", host.Phase);
            Assert.Equal("civilians", TestJson.Text(host.State, "results", "outcome"));
        }
        else
        {
            Assert.Equal("voting", host.Phase);
            Assert.Empty(TestJson.Array(host.State, "voting", "revoteCandidateIds")!);
            Assert.Empty(TestJson.Array(host.State, "voting", "votedPlayerIds")!);
        }
    }

    [Fact]
    public async Task MidGameKick_LastSpecialLeavesCiviliansWinImmediately()
    {
        using MrWhiteFactory factory = new MrWhiteFactory();
        TestApi api = MakeApi(factory);
        List<TestPlayer> players = await api.CreateGameAsync(4, 1, 0);
        await api.StartAndSeeCardsAsync(players);

        TestPlayer undercover = TestAssert.FindByRole(players, "undercover");
        TestPlayer civilian = TestAssert.FindByRole(players, "civilian");

        await LeaveOkAsync(api, undercover);
        await api.GetStateAsync(civilian);

        Assert.Equal("results", civilian.Phase);
        Assert.Equal("civilians", TestJson.Text(civilian.State, "results", "outcome"));
        Assert.Equal("specials-eliminated", TestJson.Text(civilian.State, "results", "reason"));
        Assert.Equal(1, TestJson.Int(civilian.State, "gamesPlayed"));

        // Departed player is excluded from results entries.
        foreach (JsonNode? entry in TestJson.Array(civilian.State, "results", "entries")!)
        {
            Assert.NotEqual(undercover.Id, TestJson.Text(entry, "playerId"));
        }
    }

    [Fact]
    public async Task MidGameKick_MrWhiteGuessSkippedWhenGuesserKicked()
    {
        using MrWhiteFactory factory = new MrWhiteFactory();
        TestApi api = MakeApi(factory);
        List<TestPlayer> players = await api.CreateGameAsync(5, 1, 1);
        await api.StartAndSeeCardsAsync(players);

        TestPlayer host = players[0];
        TestPlayer mrWhite = TestAssert.FindByRole(players, "mrwhite");
        if (mrWhite.Id == host.Id)
        {
            // Let Mr. White leave instead of kicking self.
            TestPlayer survivor = players[1];
            await api.CommandOkAsync(host, "open-voting");
            await api.RefreshAllAsync(players);
            await api.VoteAllAliveAsync(players, mrWhite.Id);
            await api.CommandOkAsync(host, "continue");
            await api.RefreshAllAsync(players);
            Assert.Equal("mrwhite-guess", survivor.Phase);

            await LeaveOkAsync(api, mrWhite);
            await api.GetStateAsync(survivor);
            Assert.Equal("discussion", survivor.Phase);
            Assert.Equal(2, TestJson.Int(survivor.State, "roundNumber"));
            return;
        }

        await api.CommandOkAsync(host, "open-voting");
        await api.RefreshAllAsync(players);
        await api.VoteAllAliveAsync(players, mrWhite.Id);
        await api.CommandOkAsync(host, "continue");
        await api.GetStateAsync(host);
        Assert.Equal("mrwhite-guess", host.Phase);

        await api.CommandOkAsync(host, "kick", new { targetId = mrWhite.Id });
        await api.GetStateAsync(host);

        Assert.Equal("discussion", host.Phase);
        Assert.Equal(2, TestJson.Int(host.State, "roundNumber"));
        Assert.False(HasPlayer(host.State, mrWhite.Id));
    }

    [Fact]
    public async Task MidGameKick_EliminationOfNonMrWhiteContinuesWhenSurvivingMrWhiteWait()
    {
        using MrWhiteFactory factory = new MrWhiteFactory();
        TestApi api = MakeApi(factory);
        List<TestPlayer> players = await api.CreateGameAsync(5, 1, 1);
        await api.StartAndSeeCardsAsync(players);

        TestPlayer host = players[0];
        TestPlayer mrWhite = TestAssert.FindByRole(players, "mrwhite");

        // Vote out Mr. White and verify eliminating him stays in elimination while waiting for Continue.
        await api.CommandOkAsync(host, "open-voting");
        await api.RefreshAllAsync(players);
        await api.VoteAllAliveAsync(players, mrWhite.Id);
        await api.RefreshAllAsync(players);
        Assert.Equal("elimination", host.Phase);

        // Kick a civilian (not the host and not Mr. White) while waiting to continue from Mr. White's elimination.
        TestPlayer civilian = players.First(p => p.Role == "civilian" && p.Id != host.Id);
        await api.CommandOkAsync(host, "kick", new { targetId = civilian.Id });
        await api.GetStateAsync(host);

        // Still in elimination so Mr. White gets their guess on Continue.
        Assert.Equal("elimination", host.Phase);
        await api.CommandOkAsync(host, "continue");
        await api.GetStateAsync(host);
        Assert.Equal("mrwhite-guess", host.Phase);
    }

    [Fact]
    public async Task MidGameLeave_ParityTriggersSpecialsWinImmediately()
    {
        using MrWhiteFactory factory = new MrWhiteFactory();
        TestApi api = MakeApi(factory);
        List<TestPlayer> players = await api.CreateGameAsync(4, 1, 0);
        await api.StartAndSeeCardsAsync(players);

        // 3 Civilians vs 1 Undercover. Eliminate 1 Civilian -> 2 vs 1.
        List<TestPlayer> civilians = players.Where(p => p.Role == "civilian").ToList();
        TestPlayer host = players[0];
        await api.CommandOkAsync(host, "open-voting");
        await api.RefreshAllAsync(players);
        await api.VoteAllAliveAsync(players, civilians[0].Id);
        await api.CommandOkAsync(host, "continue");
        await api.RefreshAllAsync(players);
        Assert.Equal("discussion", host.Phase);

        // Second Civilian leaves -> 1 Civilian vs 1 Undercover -> parity win for Undercover.
        await LeaveOkAsync(api, civilians[1]);
        await api.GetStateAsync(civilians[2]);

        Assert.Equal("results", civilians[2].Phase);
        Assert.Equal("undercover", TestJson.Text(civilians[2].State, "results", "outcome"));
        Assert.Equal("parity", TestJson.Text(civilians[2].State, "results", "reason"));
    }

    [Fact]
    public async Task MidGameLeave_UpdatesStarterWhenStarterLeaves()
    {
        using MrWhiteFactory factory = new MrWhiteFactory();
        TestApi api = MakeApi(factory);
        // 4 Civilians + 2 Undercover ensures removing any single player never ends the game.
        List<TestPlayer> players = await api.CreateGameAsync(6, 2, 0);
        await api.StartAndSeeCardsAsync(players);

        string starterId = TestJson.Text(players[0].State, "starterId")!;
        TestPlayer starter = players.First(p => p.Id == starterId);
        TestPlayer remaining = players.First(p => p.Id != starterId);

        await LeaveOkAsync(api, starter);
        await api.GetStateAsync(remaining);

        Assert.Equal("discussion", remaining.Phase);
        string nextStarterId = TestJson.Text(remaining.State, "starterId")!;
        Assert.NotEqual(starterId, nextStarterId);
        Assert.True(HasPlayer(remaining.State, nextStarterId));
    }
}
