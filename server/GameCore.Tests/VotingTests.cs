using MrWhite.GameCore;

namespace MrWhite.GameCore.Tests;

public class VotingTests
{
    // Build a deal whose roles are given in player-id order.
    private static Deal MakeDeal(List<Role> roles)
    {
        Deal deal = new Deal
        {
            CivilianWord = "apple",
            UndercoverWord = "pear",
            Category = "Fruit",
            StarterId = "p1",
            PairKey = "Fruit::apple::pear",
            UsedKeys = new List<string> { "Fruit::apple::pear" }
        };

        for (int i = 0; i < roles.Count; i++)
        {
            string playerId = "p" + (i + 1);
            deal.PlayerIds.Add(playerId);
            deal.Roles.Add(new RoleAssignment { PlayerId = playerId, Role = roles[i] });
        }

        return deal;
    }

    private static Dictionary<string, int> PointsOf(List<RoundEntry> entries)
    {
        Dictionary<string, int> points = new Dictionary<string, int>();
        foreach (RoundEntry entry in entries)
        {
            points[entry.PlayerId] = entry.Points;
        }
        return points;
    }

    [Fact]
    public void Survivors_RemovesEliminatedPlayersAndKeepsOrder()
    {
        Deal deal = MakeDeal(new List<Role> { Role.Civilian, Role.Civilian, Role.Undercover, Role.MrWhite });
        List<string> result = VotingRules.Survivors(deal, new List<string> { "p2", "p4" });
        Assert.Equal(new List<string> { "p1", "p3" }, result);
    }

    [Fact]
    public void CheckWin_ReturnsNullWhileBothSidesCanStillWin()
    {
        Deal deal = MakeDeal(new List<Role> { Role.Civilian, Role.Civilian, Role.Civilian, Role.Civilian, Role.Undercover, Role.MrWhite });
        Assert.Null(VotingRules.CheckWin(deal, new List<string> { "p1" }));
    }

    [Fact]
    public void CheckWin_CiviliansWinWhenEverySpecialIsEliminated()
    {
        Deal deal = MakeDeal(new List<Role> { Role.Civilian, Role.Civilian, Role.Civilian, Role.Civilian, Role.Undercover, Role.MrWhite });
        WinState? win = VotingRules.CheckWin(deal, new List<string> { "p5", "p6" });
        Assert.NotNull(win);
        Assert.Equal(Outcome.Civilians, win!.Outcome);
        Assert.Equal(WinReason.SpecialsEliminated, win.Reason);
    }

    [Fact]
    public void CheckWin_OnlySurvivingCiviliansScore()
    {
        Deal deal = MakeDeal(new List<Role> { Role.Civilian, Role.Civilian, Role.Civilian, Role.Civilian, Role.Undercover, Role.MrWhite });
        WinState? win = VotingRules.CheckWin(deal, new List<string> { "p1", "p2", "p5", "p6" });
        Assert.NotNull(win);
        Assert.Equal(Outcome.Civilians, win!.Outcome);

        Dictionary<string, int> points = PointsOf(VotingRules.WinEntries(deal, win));
        Assert.Equal(0, points["p1"]);
        Assert.Equal(0, points["p2"]);
        Assert.Equal(2, points["p3"]);
        Assert.Equal(2, points["p4"]);
        Assert.Equal(0, points["p5"]);
        Assert.Equal(0, points["p6"]);
    }

    [Fact]
    public void CheckWin_SpecialsWinAtParityScoringByRole()
    {
        Deal deal = MakeDeal(new List<Role> { Role.Civilian, Role.Civilian, Role.Civilian, Role.Civilian, Role.Undercover, Role.MrWhite });
        WinState? win = VotingRules.CheckWin(deal, new List<string> { "p1", "p2" });
        Assert.NotNull(win);
        Assert.Equal(Outcome.Undercover, win!.Outcome);
        Assert.Equal(WinReason.Parity, win.Reason);

        Dictionary<string, int> points = PointsOf(VotingRules.WinEntries(deal, win));
        Assert.Equal(0, points["p1"]);
        Assert.Equal(0, points["p2"]);
        Assert.Equal(0, points["p3"]);
        Assert.Equal(0, points["p4"]);
        Assert.Equal(4, points["p5"]);
        Assert.Equal(6, points["p6"]);
    }

    [Fact]
    public void CheckWin_MrWhiteWinsWhenOnlyMrWhiteSurvivesAtParity()
    {
        Deal deal = MakeDeal(new List<Role> { Role.Civilian, Role.Civilian, Role.Civilian, Role.MrWhite });
        WinState? win = VotingRules.CheckWin(deal, new List<string> { "p1", "p2" });
        Assert.NotNull(win);
        Assert.Equal(Outcome.MrWhite, win!.Outcome);
        Assert.Equal(WinReason.Parity, win.Reason);

        Dictionary<string, int> points = PointsOf(VotingRules.WinEntries(deal, win));
        Assert.Equal(0, points["p1"]);
        Assert.Equal(0, points["p2"]);
        Assert.Equal(0, points["p3"]);
        Assert.Equal(6, points["p4"]);
    }

    [Fact]
    public void CheckWin_MrWhiteWinsWhenUndercoverIsOutAtParity()
    {
        Deal deal = MakeDeal(new List<Role> { Role.Civilian, Role.Civilian, Role.Civilian, Role.Civilian, Role.Undercover, Role.MrWhite });

        // Three Civilians and the Undercover are out: one Civilian faces one Mr. White.
        WinState? win = VotingRules.CheckWin(deal, new List<string> { "p1", "p2", "p3", "p5" });
        Assert.NotNull(win);
        Assert.Equal(Outcome.MrWhite, win!.Outcome);

        Dictionary<string, int> points = PointsOf(VotingRules.WinEntries(deal, win));
        Assert.Equal(0, points["p4"]);
        Assert.Equal(0, points["p5"]);
        Assert.Equal(6, points["p6"]);
    }

    [Fact]
    public void GuessWin_AwardsPointsToEliminatedGuesserEvenThoughOut()
    {
        Deal deal = MakeDeal(new List<Role> { Role.Civilian, Role.Civilian, Role.Civilian, Role.Civilian, Role.Undercover, Role.MrWhite });
        WinState win = VotingRules.GuessWin(deal, "p6", new List<string> { "p6" });
        Assert.Equal(Outcome.MrWhite, win.Outcome);
        Assert.Equal(WinReason.MrWhiteGuess, win.Reason);

        Dictionary<string, int> points = PointsOf(VotingRules.WinEntries(deal, win));
        Assert.Equal(0, points["p1"]);
        Assert.Equal(0, points["p2"]);
        Assert.Equal(0, points["p3"]);
        Assert.Equal(0, points["p4"]);
        Assert.Equal(0, points["p5"]);
        Assert.Equal(6, points["p6"]);
    }

    [Fact]
    public void GuessWin_AlsoScoresAnyOtherMrWhiteStillAlive()
    {
        Deal deal = MakeDeal(new List<Role> { Role.Civilian, Role.Civilian, Role.Civilian, Role.Civilian, Role.MrWhite, Role.MrWhite });
        WinState win = VotingRules.GuessWin(deal, "p5", new List<string> { "p5" });

        Dictionary<string, int> points = PointsOf(VotingRules.WinEntries(deal, win));
        Assert.Equal(6, points["p5"]);
        Assert.Equal(6, points["p6"]);
    }

    [Fact]
    public void ActiveStarter_KeepsDealtStarterWhileStillInGame()
    {
        Deal deal = MakeDeal(new List<Role> { Role.Civilian, Role.Undercover, Role.MrWhite });
        Assert.Equal("p1", VotingRules.ActiveStarter(deal, new List<string> { "p3" }));
    }

    [Fact]
    public void ActiveStarter_MovesToNextSurvivingPlayerAfterStarterIsOut()
    {
        Deal deal = MakeDeal(new List<Role> { Role.Civilian, Role.Undercover, Role.MrWhite });
        Assert.Equal("p2", VotingRules.ActiveStarter(deal, new List<string> { "p1" }));
        Assert.Equal("p3", VotingRules.ActiveStarter(deal, new List<string> { "p1", "p2" }));
    }

    [Theory]
    [InlineData("apple", true)]
    [InlineData("  apple  ", true)]
    [InlineData("APPLE", true)]
    [InlineData("ApPlE", true)]
    [InlineData("pear", false)]
    [InlineData("", false)]
    public void IsCorrectGuess_ComparesTrimmedAndCaseInsensitive(string guess, bool expected)
    {
        Deal deal = MakeDeal(new List<Role> { Role.Civilian, Role.Civilian, Role.Undercover });

        // Put spaces around the dealt word to prove both sides are trimmed.
        deal.CivilianWord = "  apple  ";
        Assert.Equal(expected, VotingRules.IsCorrectGuess(deal, guess));
    }

    [Fact]
    public void TallyVotes_UniqueTopEliminatesThatPlayer()
    {
        List<string> living = new List<string> { "p1", "p2", "p3", "p4" };
        Dictionary<string, string> votes = new Dictionary<string, string>
        {
            { "p1", "p3" },
            { "p2", "p3" },
            { "p3", "p4" },
            { "p4", "p2" }
        };

        VoteTally tally = VotingRules.TallyVotes(living, votes);

        Assert.False(tally.IsTie);
        Assert.Equal("p3", tally.EliminatedPlayerId);
        Assert.Equal(new List<string> { "p3" }, tally.TiedPlayerIds);
    }

    [Fact]
    public void TallyVotes_TieForTopReturnsTiedPlayersInLivingOrder()
    {
        List<string> living = new List<string> { "p1", "p2", "p3", "p4" };
        Dictionary<string, string> votes = new Dictionary<string, string>
        {
            { "p1", "p4" },
            { "p2", "p3" },
            { "p3", "p4" },
            { "p4", "p3" }
        };

        VoteTally tally = VotingRules.TallyVotes(living, votes);

        Assert.True(tally.IsTie);
        Assert.Null(tally.EliminatedPlayerId);
        Assert.Equal(new List<string> { "p3", "p4" }, tally.TiedPlayerIds);
    }

    [Fact]
    public void TallyVotes_EmptyLivingListIsTieWithNoCandidates()
    {
        VoteTally tally = VotingRules.TallyVotes(new List<string>(), new Dictionary<string, string>());

        Assert.True(tally.IsTie);
        Assert.Null(tally.EliminatedPlayerId);
        Assert.Empty(tally.TiedPlayerIds);
    }

    [Fact]
    public void TallyVotes_IgnoresVotesFromOrForNonLivingPlayers()
    {
        List<string> living = new List<string> { "p1", "p2", "p3" };
        Dictionary<string, string> votes = new Dictionary<string, string>
        {
            { "p1", "p2" },
            { "p2", "p3" },
            { "p3", "p2" },
            { "dead", "p3" } // ignored: voter is not living
        };

        VoteTally tally = VotingRules.TallyVotes(living, votes);

        // p1 and p3 voted for p2, so p2 has the unique top count (2).
        // The dead player's vote for p2 is ignored, and p3 has only 1.
        Assert.False(tally.IsTie);
        Assert.Equal("p2", tally.EliminatedPlayerId);
        Assert.Equal(new List<string> { "p2" }, tally.TiedPlayerIds);
    }
}
