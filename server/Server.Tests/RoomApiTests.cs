// Tests for creating rooms, joining, validation, settings and the deal.

using System.Net;
using System.Text.Json;
using System.Text.Json.Nodes;
using MrWhite.GameCore;

namespace MrWhite.Server.Tests;

public class RoomApiTests
{
    private static TestApi MakeApi(MrWhiteFactory factory)
    {
        return new TestApi(factory.CreateClient());
    }

    [Fact]
    public async Task Health_ReturnsOk()
    {
        using MrWhiteFactory factory = new MrWhiteFactory();
        TestApi api = MakeApi(factory);

        (HttpResponseMessage response, JsonNode? body) = await api.SendAsync(HttpMethod.Get, "/api/health");

        Assert.Equal(HttpStatusCode.OK, response.StatusCode);
        Assert.Equal("ok", TestJson.Text(body, "status"));
    }

    [Fact]
    public async Task CreateRoom_ReturnsHostTokenAndState()
    {
        using MrWhiteFactory factory = new MrWhiteFactory();
        TestApi api = MakeApi(factory);

        TestPlayer host = await api.CreateRoomAsync("Host");

        Assert.True(host.IsHost);
        Assert.Equal(4, host.RoomCode.Length);
        Assert.False(string.IsNullOrWhiteSpace(host.Token));
        Assert.Equal("lobby", host.Phase);
        Assert.Equal(host.Id, TestJson.Text(host.State, "hostId"));
        Assert.Equal(host.Id, TestJson.Text(host.State, "you", "playerId"));
        Assert.True(TestJson.Bool(host.State, "you", "isHost"));
        Assert.True(TestJson.Bool(host.State, "you", "canEditSettings"));
        Assert.Equal(6, TestJson.Int(host.State, "settings", "playerCount"));
    }

    [Fact]
    public async Task NameValidation_TrimsAndRejectsBadNames()
    {
        using MrWhiteFactory factory = new MrWhiteFactory();
        TestApi api = MakeApi(factory);

        (HttpResponseMessage empty, _) = await api.SendAsync(HttpMethod.Post, "/api/rooms", new { name = "   " });
        await TestAssert.ErrorAsync(empty, 400, "Name must be 1-20 characters.");

        (HttpResponseMessage tooLong, _) = await api.SendAsync(
            HttpMethod.Post, "/api/rooms", new { name = new string('a', 21) });
        await TestAssert.ErrorAsync(tooLong, 400, "Name must be 1-20 characters.");

        TestPlayer host = await api.CreateRoomAsync("  Alice  ");
        await api.GetStateAsync(host);

        JsonArray players = TestJson.Array(host.State, "players")!;
        Assert.Single(players);
        Assert.Equal("Alice", TestJson.Text(players[0], "name"));
    }

    [Fact]
    public async Task Join_ErrorsForUnknownFullAndStartedRooms()
    {
        using MrWhiteFactory factory = new MrWhiteFactory();
        TestApi api = MakeApi(factory);

        (HttpResponseMessage unknown, _) = await api.SendAsync(
            HttpMethod.Post, "/api/rooms/ZZZZ/join", new { name = "Nobody" });
        await TestAssert.ErrorAsync(unknown, 404, "Room not found.");

        (HttpResponseMessage unknownState, _) = await api.SendAsync(
            HttpMethod.Get, "/api/rooms/ZZZZ/state", null, "some-token");
        await TestAssert.ErrorAsync(unknownState, 404, "Room not found.");

        TestPlayer host = await api.CreateRoomAsync(
            "Host", new { playerCount = 3, undercoverCount = 1, mrWhiteCount = 0, category = "All" });
        await api.JoinAsync(host.RoomCode, "Two");
        await api.JoinAsync(host.RoomCode, "Three");

        (HttpResponseMessage full, _) = await api.SendAsync(
            HttpMethod.Post, "/api/rooms/" + host.RoomCode + "/join", new { name = "Four" });
        await TestAssert.ErrorAsync(full, 409, "Room is full.");

        // Start the 3-player game, then joining must fail because the lobby is closed.
        await api.CommandOkAsync(host, "start");
        (HttpResponseMessage started, _) = await api.SendAsync(
            HttpMethod.Post, "/api/rooms/" + host.RoomCode + "/join", new { name = "Late" });
        await TestAssert.ErrorAsync(started, 409, "Room is not in the lobby.");
    }

    [Fact]
    public async Task Tokens_AreRequiredAndChecked()
    {
        using MrWhiteFactory factory = new MrWhiteFactory();
        TestApi api = MakeApi(factory);
        TestPlayer host = await api.CreateRoomAsync("Host", new { playerCount = 5, undercoverCount = 1, mrWhiteCount = 1, category = "All" });

        (HttpResponseMessage missing, _) = await api.SendAsync(
            HttpMethod.Get, "/api/rooms/" + host.RoomCode + "/state");
        await TestAssert.ErrorAsync(missing, 401, "Missing player token.");

        (HttpResponseMessage invalid, _) = await api.SendAsync(
            HttpMethod.Get, "/api/rooms/" + host.RoomCode + "/state", null, "not-a-real-token");
        await TestAssert.ErrorAsync(invalid, 401, "Invalid player token.");

        (HttpResponseMessage startMissing, _) = await api.SendAsync(
            HttpMethod.Post, "/api/rooms/" + host.RoomCode + "/start");
        await TestAssert.ErrorAsync(startMissing, 401, "Missing player token.");
    }

    [Fact]
    public async Task Settings_ValidationAndUpdateRules()
    {
        using MrWhiteFactory factory = new MrWhiteFactory();
        TestApi api = MakeApi(factory);

        (HttpResponseMessage tooManySpecials, _) = await api.SendAsync(
            HttpMethod.Post, "/api/rooms",
            new { name = "Host", settings = new { playerCount = 3, undercoverCount = 2, mrWhiteCount = 1, category = "All" } });
        await TestAssert.ErrorAsync(tooManySpecials, 400, "Civilians must outnumber Undercover + Mr. White.");

        (HttpResponseMessage badCategory, _) = await api.SendAsync(
            HttpMethod.Post, "/api/rooms",
            new { name = "Host", settings = new { playerCount = 5, undercoverCount = 1, mrWhiteCount = 1, category = "Nope" } });
        await TestAssert.ErrorAsync(badCategory, 400, "Pick a word category.");

        (HttpResponseMessage nullCategory, _) = await api.SendAsync(
            HttpMethod.Post, "/api/rooms",
            new { name = "Host", settings = new { playerCount = 5, undercoverCount = 1, mrWhiteCount = 1, category = (string?)null } });
        await TestAssert.ErrorAsync(nullCategory, 400, "Pick a word category.");

        // A valid 4-player lobby can change settings while in the lobby.
        TestPlayer host = await api.CreateRoomAsync(
            "Host", new { playerCount = 4, undercoverCount = 1, mrWhiteCount = 0, category = "All" });
        TestPlayer guest = await api.JoinAsync(host.RoomCode, "Two");
        await api.JoinAsync(host.RoomCode, "Three");
        await api.JoinAsync(host.RoomCode, "Four");

        string category = Words.Categories[0];
        await api.CommandOkAsync(host, "settings",
            new { settings = new { playerCount = 4, undercoverCount = 1, mrWhiteCount = 0, category } });
        Assert.Equal(category, TestJson.Text(host.State, "settings", "category"));

        // Lowering playerCount below the number already in the room is a conflict.
        HttpResponseMessage tooLow = await api.PostCommandAsync(host, "settings",
            new { settings = new { playerCount = 3, undercoverCount = 1, mrWhiteCount = 0, category = "All" } });
        await TestAssert.ErrorAsync(tooLow, 409,
            "Player count cannot be lower than the number of players already in the room.");

        // A non-host cannot change settings.
        HttpResponseMessage notHost = await api.PostCommandAsync(guest, "settings",
            new { settings = new { playerCount = 5, undercoverCount = 1, mrWhiteCount = 1, category = "All" } });
        await TestAssert.ErrorAsync(notHost, 403, "Only the host can do that.");
        await api.GetStateAsync(host);
        Assert.Equal(category, TestJson.Text(host.State, "settings", "category"));
        Assert.Equal(4, TestJson.Int(host.State, "settings", "playerCount"));
    }

    [Fact]
    public async Task Start_RequiresExactPlayerCountAndHost()
    {
        using MrWhiteFactory factory = new MrWhiteFactory();
        TestApi api = MakeApi(factory);

        TestPlayer host = await api.CreateRoomAsync(
            "Host", new { playerCount = 5, undercoverCount = 1, mrWhiteCount = 1, category = "All" });
        TestPlayer guest = await api.JoinAsync(host.RoomCode, "Two");

        HttpResponseMessage started = await api.PostCommandAsync(host, "start");
        await TestAssert.ErrorAsync(started, 409, "Need exactly 5 players to start.");

        HttpResponseMessage byGuest = await api.PostCommandAsync(guest, "start");
        await TestAssert.ErrorAsync(byGuest, 403, "Only the host can do that.");
    }

    [Fact]
    public async Task Deal_AssignsRolesAndKeepsEachCardPrivate()
    {
        using MrWhiteFactory factory = new MrWhiteFactory();
        TestApi api = MakeApi(factory);

        List<TestPlayer> players = await api.CreateGameAsync(5, 1, 1);
        await api.CommandOkAsync(players[0], "start");
        await api.RefreshAllAsync(players);

        int civilians = 0;
        int undercovers = 0;
        int mrWhites = 0;
        string? civilianWord = null;
        string? undercoverWord = null;

        foreach (TestPlayer player in players)
        {
            Assert.Equal("dealing", player.Phase);
            Assert.Equal(1, TestJson.Int(player.State, "roundNumber"));
            Assert.False(string.IsNullOrEmpty(TestJson.Text(player.State, "starterId")));

            if (player.Role == "civilian")
            {
                civilians = civilians + 1;
                civilianWord = player.Word;
            }
            else if (player.Role == "undercover")
            {
                undercovers = undercovers + 1;
                undercoverWord = player.Word;
            }
            else if (player.Role == "mrwhite")
            {
                mrWhites = mrWhites + 1;
                Assert.Null(player.Word);
            }
            else
            {
                Assert.Fail("Unexpected role: " + (player.Role ?? "null"));
            }
        }

        Assert.Equal(3, civilians);
        Assert.Equal(1, undercovers);
        Assert.Equal(1, mrWhites);
        Assert.NotNull(civilianWord);
        Assert.NotNull(undercoverWord);
        Assert.NotEqual(civilianWord, undercoverWord);

        TestPlayer starter = players[0];
        string starterId = TestJson.Text(starter.State, "starterId")!;
        foreach (TestPlayer player in players)
        {
            if (player.Id == starterId)
            {
                Assert.NotEqual("mrwhite", player.Role);
            }
        }
    }

    [Fact]
    public async Task Deal_DoesNotLeakOtherRolesOrWords()
    {
        using MrWhiteFactory factory = new MrWhiteFactory();
        TestApi api = MakeApi(factory);

        List<TestPlayer> players = await api.CreateGameAsync(5, 1, 1);
        await api.CommandOkAsync(players[0], "start");
        await api.RefreshAllAsync(players);

        string? civilianWord = null;
        string? undercoverWord = null;
        foreach (TestPlayer player in players)
        {
            if (player.Role == "civilian")
            {
                civilianWord = player.Word;
            }
            if (player.Role == "undercover")
            {
                undercoverWord = player.Word;
            }
        }

        Assert.NotNull(civilianWord);
        Assert.NotNull(undercoverWord);

        foreach (TestPlayer player in players)
        {
            string json = player.State.ToJsonString();

            // Before results there is no public words block.
            Assert.DoesNotContain("civilianWord", json);
            Assert.DoesNotContain("undercoverWord", json);

            // The players list only has safe summary fields.
            JsonArray playerList = TestJson.Array(player.State, "players")!;
            foreach (JsonNode? entry in playerList)
            {
                JsonObject item = entry!.AsObject();
                Assert.True(item.ContainsKey("id"));
                Assert.True(item.ContainsKey("name"));
                Assert.True(item.ContainsKey("isHost"));
                Assert.True(item.ContainsKey("isAlive"));
                Assert.True(item.ContainsKey("isConnected"));
                Assert.True(item.ContainsKey("hasSeenCard"));
                Assert.False(item.ContainsKey("role"));
                Assert.False(item.ContainsKey("word"));
                Assert.False(item.ContainsKey("token"));
                Assert.False(item.ContainsKey("votedFor"));
            }

            if (player.Role == "mrwhite")
            {
                Assert.Null(player.Word);
                Assert.DoesNotContain(JsonSerializer.Serialize(civilianWord), json);
                Assert.DoesNotContain(JsonSerializer.Serialize(undercoverWord), json);
            }
            else if (player.Role == "civilian")
            {
                Assert.DoesNotContain(JsonSerializer.Serialize(undercoverWord), json);
            }
            else if (player.Role == "undercover")
            {
                Assert.DoesNotContain(JsonSerializer.Serialize(civilianWord), json);
            }
        }
    }

    [Fact]
    public async Task CardSeen_MovesToDiscussionOnlyAfterEveryone()
    {
        using MrWhiteFactory factory = new MrWhiteFactory();
        TestApi api = MakeApi(factory);

        List<TestPlayer> players = await api.CreateGameAsync(5, 1, 1);
        await api.CommandOkAsync(players[0], "start");

        // The first four players mark their card; the room stays in dealing.
        for (int i = 0; i < 4; i++)
        {
            await api.CommandOkAsync(players[i], "card-seen");
            await api.GetStateAsync(players[4]);
            Assert.Equal("dealing", players[4].Phase);
        }

        // Marking twice is a conflict.
        HttpResponseMessage twice = await api.PostCommandAsync(players[0], "card-seen");
        await TestAssert.ErrorAsync(twice, 409, "You have already seen your card.");

        // The last player closes the dealing phase.
        await api.CommandOkAsync(players[4], "card-seen");
        await api.RefreshAllAsync(players);

        foreach (TestPlayer player in players)
        {
            Assert.Equal("discussion", player.Phase);
            Assert.True(TestJson.Bool(player.State, "you", "hasSeenCard"));
        }
    }
}
