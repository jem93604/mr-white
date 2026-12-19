// Tests for voting, ties, Mr. White guesses, win conditions and restart.

using System.Net;
using System.Text.Json;
using System.Text.Json.Nodes;

namespace MrWhite.Server.Tests;

public class GameFlowTests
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

    [Fact]
    public async Task Voting_ValidationAndEliminationFlow()
    {
        using MrWhiteFactory factory = new MrWhiteFactory();
        TestApi api = MakeApi(factory);
        List<TestPlayer> players = await api.CreateGameAsync(5, 1, 1);
        await api.StartAndSeeCardsAsync(players);

        TestPlayer host = players[0];
        TestPlayer undercover = TestAssert.FindByRole(players, "undercover");

        // Voting is closed during discussion.
        HttpResponseMessage early = await api.PostCommandAsync(players[1], "vote", new { targetId = players[2].Id });
        await TestAssert.ErrorAsync(early, 409, "Voting is not open.");

        // Only the host can open voting.
        HttpResponseMessage guestOpen = await api.PostCommandAsync(players[1], "open-voting");
        await TestAssert.ErrorAsync(guestOpen, 403, "Only the host can do that.");

        await OpenVotingAsync(api, players);

        // Self votes and unknown targets are rejected.
        HttpResponseMessage selfVote = await api.PostCommandAsync(host, "vote", new { targetId = host.Id });
        await TestAssert.ErrorAsync(selfVote, 400, "You cannot vote for yourself.");

        HttpResponseMessage unknownVote = await api.PostCommandAsync(host, "vote", new { targetId = "missing-id" });
        await TestAssert.ErrorAsync(unknownVote, 400, "That player is not available.");

        // Everyone votes out the Undercover; a single top player is eliminated.
        await api.VoteAllAliveAsync(players, undercover.Id);
        await api.RefreshAllAsync(players);

        Assert.Equal("elimination", host.Phase);
        Assert.Equal(undercover.Id, TestJson.Text(host.State, "elimination", "playerId"));
        Assert.Equal("undercover", TestJson.Text(host.State, "elimination", "role"));
        Assert.True(TestJson.Bool(host.State, "you", "canContinue"));
        Assert.False(TestJson.Bool(players[1].State, "you", "canContinue"));
        Assert.False(TestJson.Bool(undercover.State, "you", "isAlive"));

        // Only the host can continue.
        HttpResponseMessage guestContinue = await api.PostCommandAsync(players[1], "continue");
        await TestAssert.ErrorAsync(guestContinue, 403, "Only the host can do that.");

        // Continuing with 3 civilians and 1 Mr. White left moves to round 2.
        await api.CommandOkAsync(host, "continue");
        await api.RefreshAllAsync(players);

        Assert.Equal("discussion", host.Phase);
        Assert.Equal(2, TestJson.Int(host.State, "roundNumber"));
        Assert.NotNull(TestJson.Text(host.State, "starterId"));

        await OpenVotingAsync(api, players);

        // Dead targets and dead voters are rejected.
        TestPlayer living = players[1];
        if (living.Id == undercover.Id)
        {
            living = players[2];
        }

        HttpResponseMessage deadTarget = await api.PostCommandAsync(living, "vote", new { targetId = undercover.Id });
        await TestAssert.ErrorAsync(deadTarget, 400, "That player is not available.");

        HttpResponseMessage deadVoter = await api.PostCommandAsync(undercover, "vote", new { targetId = living.Id });
        await TestAssert.ErrorAsync(deadVoter, 409, "Eliminated players cannot vote.");
    }

    [Fact]
    public async Task Tie_StartsRevoteWithTiedCandidatesOnly()
    {
        using MrWhiteFactory factory = new MrWhiteFactory();
        TestApi api = MakeApi(factory);
        List<TestPlayer> players = await api.CreateGameAsync(4, 1, 0);
        await api.StartAndSeeCardsAsync(players);
        await OpenVotingAsync(api, players);

        // Votes: P1->P2, P2->P1, P3->P1, P4->P2 gives a 2-2 tie between P1 and P2.
        await api.CommandOkAsync(players[0], "vote", new { targetId = players[1].Id });
        await api.CommandOkAsync(players[1], "vote", new { targetId = players[0].Id });
        await api.CommandOkAsync(players[2], "vote", new { targetId = players[0].Id });
        await api.CommandOkAsync(players[3], "vote", new { targetId = players[1].Id });
        await api.RefreshAllAsync(players);

        Assert.Equal("voting", players[0].Phase);
        JsonArray candidates = TestJson.Array(players[0].State, "voting", "revoteCandidateIds")!;
        Assert.Equal(2, candidates.Count);
        Assert.Contains(candidates, item => item!.GetValue<string>() == players[0].Id);
        Assert.Contains(candidates, item => item!.GetValue<string>() == players[1].Id);

        // Votes were cleared for the revote.
        JsonArray voted = TestJson.Array(players[0].State, "voting", "votedPlayerIds")!;
        Assert.Empty(voted);
        Assert.False(TestJson.Bool(players[0].State, "you", "hasVoted"));
        Assert.Null(players[0].State["you"]!["votedFor"]);

        // A vote for someone outside the tied pair is rejected.
        HttpResponseMessage outside = await api.PostCommandAsync(players[2], "vote", new { targetId = players[3].Id });
        await TestAssert.ErrorAsync(outside, 400, "You can only vote for a tied candidate.");

        // Revote resolves: P1 votes P2, the other three vote P1.
        await api.CommandOkAsync(players[0], "vote", new { targetId = players[1].Id });
        await api.CommandOkAsync(players[1], "vote", new { targetId = players[0].Id });
        await api.CommandOkAsync(players[2], "vote", new { targetId = players[0].Id });
        await api.CommandOkAsync(players[3], "vote", new { targetId = players[0].Id });
        await api.RefreshAllAsync(players);

        Assert.Equal("elimination", players[0].Phase);
        Assert.Equal(players[0].Id, TestJson.Text(players[0].State, "elimination", "playerId"));
    }

    [Fact]
    public async Task FullGame_CiviliansWinAfterMrWhiteWrongGuess()
    {
        using MrWhiteFactory factory = new MrWhiteFactory();
        TestApi api = MakeApi(factory);
        List<TestPlayer> players = await api.CreateGameAsync(5, 1, 1);
        await api.StartAndSeeCardsAsync(players);

        TestPlayer host = players[0];
        TestPlayer undercover = TestAssert.FindByRole(players, "undercover");
        TestPlayer mrWhite = TestAssert.FindByRole(players, "mrwhite");

        // Round 1: vote out the Undercover, then continue to round 2.
        await EliminateAsync(api, players, undercover);
        await api.CommandOkAsync(host, "continue");
        await api.RefreshAllAsync(players);
        Assert.Equal("discussion", host.Phase);
        Assert.Equal(2, TestJson.Int(host.State, "roundNumber"));

        // Round 2: vote out Mr. White -> Mr. White gets a guess.
        await EliminateAsync(api, players, mrWhite);
        await api.CommandOkAsync(host, "continue");
        await api.RefreshAllAsync(players);

        Assert.Equal("mrwhite-guess", host.Phase);
        Assert.Equal(mrWhite.Id, TestJson.Text(host.State, "guess", "guesserId"));
        Assert.Equal("mrwhite", TestJson.Text(host.State, "elimination", "role"));
        Assert.True(TestJson.Bool(mrWhite.State, "you", "canGuess"));
        foreach (TestPlayer player in players)
        {
            if (player.Id != mrWhite.Id)
            {
                Assert.False(TestJson.Bool(player.State, "you", "canGuess"));
            }
        }

        // No words leak while waiting for the guess.
        string guessPhaseJson = host.State.ToJsonString();
        Assert.DoesNotContain("civilianWord", guessPhaseJson);
        Assert.DoesNotContain("undercoverWord", guessPhaseJson);

        // A wrong guess with no specials left gives the Civilians the win.
        await api.CommandOkAsync(mrWhite, "guess", new { guess = "definitely not the word" });
        await api.RefreshAllAsync(players);

        foreach (TestPlayer player in players)
        {
            Assert.Equal("results", player.Phase);
            Assert.Equal("civilians", TestJson.Text(player.State, "results", "outcome"));
            Assert.Equal("specials-eliminated", TestJson.Text(player.State, "results", "reason"));
            Assert.False(string.IsNullOrEmpty(TestJson.Text(player.State, "results", "civilianWord")));
            Assert.False(string.IsNullOrEmpty(TestJson.Text(player.State, "results", "undercoverWord")));
        }

        JsonArray entries = TestJson.Array(host.State, "results", "entries")!;
        Assert.Equal(5, entries.Count);
        string? revealedCivilianWord = TestJson.Text(host.State, "results", "civilianWord");
        string? revealedUndercoverWord = TestJson.Text(host.State, "results", "undercoverWord");
        int totalPoints = 0;
        foreach (JsonNode? node in entries)
        {
            string? playerId = TestJson.Text(node, "playerId");
            string role = TestJson.Text(node, "role")!;
            int points = TestJson.Int(node, "points")!.Value;
            totalPoints = totalPoints + points;

            // Every dealt player is listed with their real role.
            TestPlayer entryPlayer = players[0];
            foreach (TestPlayer candidate in players)
            {
                if (candidate.Id == playerId)
                {
                    entryPlayer = candidate;
                }
            }
            Assert.Equal(entryPlayer.Role, role);

            if (role == "civilian")
            {
                Assert.Equal(2, points);
                Assert.Equal(revealedCivilianWord, entryPlayer.Word);
            }
            else if (role == "undercover")
            {
                Assert.Equal(0, points);
                Assert.Equal(revealedUndercoverWord, entryPlayer.Word);
            }
            else
            {
                Assert.Equal(0, points);
                Assert.Null(entryPlayer.Word);
            }
        }
        Assert.Equal(6, totalPoints);
    }

    [Fact]
    public async Task Privacy_HoldsInEveryPhaseBeforeResults()
    {
        using MrWhiteFactory factory = new MrWhiteFactory();
        TestApi api = MakeApi(factory);
        List<TestPlayer> players = await api.CreateGameAsync(5, 1, 1);
        await api.CommandOkAsync(players[0], "start");
        await api.RefreshAllAsync(players);

        TestPlayer host = players[0];
        TestPlayer undercover = TestAssert.FindByRole(players, "undercover");
        TestPlayer mrWhite = TestAssert.FindByRole(players, "mrwhite");
        string civilianWord = TestAssert.FindByRole(players, "civilian").Word!;
        string undercoverWord = undercover.Word!;

        AssertNoWordLeak(players, "dealing", civilianWord, undercoverWord);

        foreach (TestPlayer player in players)
        {
            await api.CommandOkAsync(player, "card-seen");
        }
        await api.RefreshAllAsync(players);
        AssertNoWordLeak(players, "discussion", civilianWord, undercoverWord);

        await api.CommandOkAsync(host, "open-voting");
        await api.RefreshAllAsync(players);
        AssertNoWordLeak(players, "voting", civilianWord, undercoverWord);

        await api.VoteAllAliveAsync(players, undercover.Id);
        await api.RefreshAllAsync(players);
        AssertNoWordLeak(players, "elimination", civilianWord, undercoverWord);
        Assert.Equal("undercover", TestJson.Text(host.State, "elimination", "role"));

        await api.CommandOkAsync(host, "continue");
        await api.RefreshAllAsync(players);
        AssertNoWordLeak(players, "discussion", civilianWord, undercoverWord);

        await OpenVotingAsync(api, players);
        AssertNoWordLeak(players, "voting", civilianWord, undercoverWord);

        await api.VoteAllAliveAsync(players, mrWhite.Id);
        await api.RefreshAllAsync(players);
        AssertNoWordLeak(players, "elimination", civilianWord, undercoverWord);
        Assert.Equal("mrwhite", TestJson.Text(host.State, "elimination", "role"));

        await api.CommandOkAsync(host, "continue");
        await api.RefreshAllAsync(players);
        AssertNoWordLeak(players, "mrwhite-guess", civilianWord, undercoverWord);
        Assert.Null(mrWhite.State["results"]);

        // Only at results do the words and all roles become public.
        await api.CommandOkAsync(mrWhite, "guess", new { guess = "wrong" });
        await api.RefreshAllAsync(players);
        Assert.Equal("results", host.Phase);
        Assert.Equal(civilianWord, TestJson.Text(host.State, "results", "civilianWord"));
        Assert.Equal(undercoverWord, TestJson.Text(host.State, "results", "undercoverWord"));
    }

    private static void AssertNoWordLeak(
        List<TestPlayer> players, string expectedPhase, string civilianWord, string undercoverWord)
    {
        foreach (TestPlayer player in players)
        {
            Assert.Equal(expectedPhase, player.Phase);
            string json = player.State.ToJsonString();

            Assert.DoesNotContain("civilianWord", json);
            Assert.DoesNotContain("undercoverWord", json);
            Assert.DoesNotContain("outcome", json);

            JsonArray playerList = TestJson.Array(player.State, "players")!;
            foreach (JsonNode? entry in playerList)
            {
                JsonObject item = entry!.AsObject();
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
                Assert.Equal(civilianWord, player.Word);
                Assert.DoesNotContain(JsonSerializer.Serialize(undercoverWord), json);
            }
            else if (player.Role == "undercover")
            {
                Assert.Equal(undercoverWord, player.Word);
                Assert.DoesNotContain(JsonSerializer.Serialize(civilianWord), json);
            }
        }
    }

    [Fact]
    public async Task MrWhite_CorrectGuessWinsWithSixPoints()
    {
        using MrWhiteFactory factory = new MrWhiteFactory();
        TestApi api = MakeApi(factory);
        List<TestPlayer> players = await api.CreateGameAsync(5, 1, 1);
        await api.StartAndSeeCardsAsync(players);

        TestPlayer host = players[0];
        TestPlayer mrWhite = TestAssert.FindByRole(players, "mrwhite");
        TestPlayer civilian = TestAssert.FindByRole(players, "civilian");
        string civilianWord = civilian.Word!;

        // Vote out Mr. White in round 1.
        await EliminateAsync(api, players, mrWhite);
        await api.CommandOkAsync(host, "continue");
        await api.RefreshAllAsync(players);

        Assert.Equal("mrwhite-guess", host.Phase);

        // Only the eliminated Mr. White may guess, and the guess must not be empty.
        TestPlayer alivePlayer = TestAssert.FindByRole(players, "civilian");
        if (alivePlayer.Id == mrWhite.Id)
        {
            alivePlayer = host;
        }

        HttpResponseMessage notGuesser = await api.PostCommandAsync(alivePlayer, "guess", new { guess = civilianWord });
        await TestAssert.ErrorAsync(notGuesser, 403, "Only the eliminated Mr. White can guess.");

        HttpResponseMessage emptyGuess = await api.PostCommandAsync(mrWhite, "guess", new { guess = "   " });
        await TestAssert.ErrorAsync(emptyGuess, 400, "Enter a guess.");

        // Case and surrounding spaces are ignored.
        await api.CommandOkAsync(mrWhite, "guess", new { guess = "  " + civilianWord.ToUpperInvariant() + "  " });
        await api.RefreshAllAsync(players);

        foreach (TestPlayer player in players)
        {
            Assert.Equal("results", player.Phase);
            Assert.Equal("mrwhite", TestJson.Text(player.State, "results", "outcome"));
            Assert.Equal("mrwhite-guess", TestJson.Text(player.State, "results", "reason"));
        }

        JsonArray entries = TestJson.Array(host.State, "results", "entries")!;
        int mrWhitePoints = 0;
        int otherPoints = 0;
        foreach (JsonNode? node in entries)
        {
            string? playerId = TestJson.Text(node, "playerId");
            int points = TestJson.Int(node, "points")!.Value;
            if (playerId == mrWhite.Id)
            {
                mrWhitePoints = points;
            }
            else
            {
                otherPoints = otherPoints + points;
            }
        }

        Assert.Equal(6, mrWhitePoints);
        Assert.Equal(0, otherPoints);
        Assert.Null(mrWhite.Word);
    }

    [Fact]
    public async Task MrWhite_WrongGuessContinuesToNextDiscussion()
    {
        using MrWhiteFactory factory = new MrWhiteFactory();
        TestApi api = MakeApi(factory);
        List<TestPlayer> players = await api.CreateGameAsync(5, 1, 1);
        await api.StartAndSeeCardsAsync(players);

        TestPlayer host = players[0];
        TestPlayer mrWhite = TestAssert.FindByRole(players, "mrwhite");

        await EliminateAsync(api, players, mrWhite);
        await api.CommandOkAsync(host, "continue");
        await api.RefreshAllAsync(players);
        Assert.Equal("mrwhite-guess", host.Phase);

        // One Undercover and three Civilians remain, so a wrong guess continues play.
        await api.CommandOkAsync(mrWhite, "guess", new { guess = "wrong" });
        await api.RefreshAllAsync(players);

        Assert.Equal("discussion", host.Phase);
        Assert.Equal(2, TestJson.Int(host.State, "roundNumber"));
        Assert.NotNull(TestJson.Text(host.State, "starterId"));
        Assert.Null(host.State["results"]);
        Assert.Null(host.State["elimination"]);
        Assert.True(TestJson.Bool(host.State, "you", "canOpenVoting"));
        Assert.False(TestJson.Bool(mrWhite.State, "you", "isAlive"));
    }

    [Fact]
    public async Task ParityWin_UndercoverOutcomeAndRestartBackToLobby()
    {
        using MrWhiteFactory factory = new MrWhiteFactory();
        TestApi api = MakeApi(factory);
        List<TestPlayer> players = await api.CreateGameAsync(5, 1, 1);
        await api.StartAndSeeCardsAsync(players);

        TestPlayer host = players[0];
        TestPlayer civilian = TestAssert.FindByRole(players, "civilian");
        TestPlayer undercover = TestAssert.FindByRole(players, "undercover");
        TestPlayer mrWhite = TestAssert.FindByRole(players, "mrwhite");

        // Round 1: vote out a civilian. Two specials vs two civilians is parity.
        await EliminateAsync(api, players, civilian);
        await api.CommandOkAsync(host, "continue");
        await api.RefreshAllAsync(players);

        Assert.Equal("results", host.Phase);
        Assert.Equal("undercover", TestJson.Text(host.State, "results", "outcome"));
        Assert.Equal("parity", TestJson.Text(host.State, "results", "reason"));

        JsonArray entries = TestJson.Array(host.State, "results", "entries")!;
        foreach (JsonNode? node in entries)
        {
            string? playerId = TestJson.Text(node, "playerId");
            string role = TestJson.Text(node, "role")!;
            int points = TestJson.Int(node, "points")!.Value;

            if (role == "undercover")
            {
                Assert.Equal(4, points);
                Assert.Equal(undercover.Id, playerId);
            }
            else if (role == "mrwhite")
            {
                Assert.Equal(6, points);
                Assert.Equal(mrWhite.Id, playerId);
            }
            else
            {
                Assert.Equal(0, points);
            }
        }

        string oldPair = JsonSerializer.Serialize(
            TestJson.Text(host.State, "results", "civilianWord") + "::" + TestJson.Text(host.State, "results", "undercoverWord"));

        // Only the host can restart.
        HttpResponseMessage guestRestart = await api.PostCommandAsync(players[1], "restart");
        await TestAssert.ErrorAsync(guestRestart, 403, "Only the host can do that.");

        await api.CommandOkAsync(host, "restart");
        await api.RefreshAllAsync(players);

        foreach (TestPlayer player in players)
        {
            Assert.Equal("lobby", player.Phase);
            Assert.Equal(0, TestJson.Int(player.State, "roundNumber"));
            Assert.Null(TestJson.Text(player.State, "you", "role"));
            Assert.Null(player.State["you"]!["word"]);
            Assert.Null(player.State["results"]);
            Assert.Null(player.State["elimination"]);
            Assert.True(TestJson.Bool(player.State, "you", "isAlive"));
            Assert.False(TestJson.Bool(player.State, "you", "hasSeenCard"));
            Assert.Equal(5, TestJson.Array(player.State, "players")!.Count);
            Assert.Equal(5, TestJson.Int(player.State, "settings", "playerCount"));
        }

        // The same lobby can immediately start a fresh game.
        await api.CommandOkAsync(host, "start");
        await api.RefreshAllAsync(players);
        Assert.Equal("dealing", host.Phase);
        Assert.Equal(1, TestJson.Int(host.State, "roundNumber"));

        // The old word pair should not be repeated (UsedKeys is kept per room).
        TestPlayer nextCivilian = TestAssert.FindByRole(players, "civilian");
        string newPair = JsonSerializer.Serialize(nextCivilian.Word + "::" + TestAssert.FindByRole(players, "undercover").Word);
        Assert.NotEqual(oldPair, newPair);
    }
}
