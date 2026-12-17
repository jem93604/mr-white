using MrWhite.GameCore;

namespace MrWhite.GameCore.Tests;

public class DealTests
{
    private static Settings MakeSettings(int playerCount, int undercoverCount, int mrWhiteCount, string category = Limits.AllCategory)
    {
        return new Settings
        {
            PlayerCount = playerCount,
            UndercoverCount = undercoverCount,
            MrWhiteCount = mrWhiteCount,
            Category = category
        };
    }

    private static List<string> Ids(int n)
    {
        List<string> ids = new List<string>();
        for (int i = 1; i <= n; i++)
        {
            ids.Add("player-" + i);
        }
        return ids;
    }

    private static List<WordPair> SamplePool()
    {
        return new List<WordPair>
        {
            new WordPair { Category = "X", A = "a1", B = "b1" },
            new WordPair { Category = "X", A = "a2", B = "b2" },
            new WordPair { Category = "X", A = "a3", B = "b3" },
            new WordPair { Category = "Y", A = "a4", B = "b4" }
        };
    }

    private static int CountRole(List<RoleAssignment> roles, Role role)
    {
        int count = 0;
        foreach (RoleAssignment assignment in roles)
        {
            if (assignment.Role == role)
            {
                count++;
            }
        }
        return count;
    }

    private static int[][] Presets()
    {
        return new int[][]
        {
            new int[] { 3, 1, 0 },
            new int[] { 3, 0, 1 },
            new int[] { 5, 1, 1 },
            new int[] { 6, 1, 1 },
            new int[] { 7, 2, 1 },
            new int[] { 9, 3, 1 },
            new int[] { 11, 3, 2 },
            new int[] { 12, 3, 2 }
        };
    }

    // A fake Random that always returns the same value, so tests can control picks.
    private sealed class FixedRandom : Random
    {
        private readonly double value;

        public FixedRandom(double value)
        {
            this.value = value;
        }

        public override double NextDouble()
        {
            return value;
        }
    }

    [Theory]
    [InlineData(2, 1, 0)]
    [InlineData(13, 1, 0)]
    [InlineData(6, -1, 1)]
    [InlineData(6, 4, 1)]
    [InlineData(6, 1, -1)]
    [InlineData(6, 1, 3)]
    [InlineData(5, 0, 0)]
    [InlineData(4, 1, 1)]
    [InlineData(3, 2, 0)]
    [InlineData(6, 2, 1)]
    [InlineData(10, 3, 2)]
    public void ValidateSettings_RejectsInvalidSettings(int players, int undercover, int mrWhite)
    {
        string? error = DealRules.ValidateSettings(MakeSettings(players, undercover, mrWhite));
        Assert.NotNull(error);
    }

    [Theory]
    [InlineData(3, 1, 0)]
    [InlineData(3, 0, 1)]
    [InlineData(5, 2, 0)]
    [InlineData(6, 1, 1)]
    [InlineData(11, 3, 2)]
    [InlineData(12, 3, 2)]
    [InlineData(12, 3, 1)]
    [InlineData(5, 0, 2)]
    public void ValidateSettings_AcceptsValidSettings(int players, int undercover, int mrWhite)
    {
        Assert.Null(DealRules.ValidateSettings(MakeSettings(players, undercover, mrWhite)));
    }

    [Fact]
    public void ValidateSettings_ChecksCategoryOnlyWhenListIsSupplied()
    {
        List<string> categories = new List<string> { "Food", "Places" };

        Assert.Null(DealRules.ValidateSettings(MakeSettings(6, 1, 1, "Food"), categories));
        Assert.Null(DealRules.ValidateSettings(MakeSettings(6, 1, 1, Limits.AllCategory), categories));
        Assert.NotNull(DealRules.ValidateSettings(MakeSettings(6, 1, 1, "Nope"), categories));

        // Without a list, any category is accepted.
        Assert.Null(DealRules.ValidateSettings(MakeSettings(6, 1, 1, "Nope")));
    }

    [Fact]
    public void ValidateSettings_NeverAcceptsSettingsWhereCiviliansDoNotOutnumberSpecials()
    {
        foreach (int[] preset in Presets())
        {
            int p = preset[0];
            int u = preset[1];
            int m = preset[2];
            Assert.True(u + m >= Limits.MinSpecial);
            Assert.True(p - (u + m) > u + m);
            Assert.Null(DealRules.ValidateSettings(MakeSettings(p, u, m)));
        }
    }

    [Fact]
    public void DealRound_DealsExactlyTheRequestedRoleCounts()
    {
        Random rng = new Random(0xc0ffee);
        List<string> all = Ids(12);

        foreach (int[] preset in Presets())
        {
            int p = preset[0];
            int u = preset[1];
            int m = preset[2];

            for (int run = 0; run < 500; run++)
            {
                List<string> players = new List<string>();
                for (int i = 0; i < p; i++)
                {
                    players.Add(all[i]);
                }

                Deal deal = DealRules.DealRound(players, MakeSettings(p, u, m), Words.All, new List<string>(), rng);

                Assert.Equal(p, deal.Roles.Count);
                Assert.Equal(p, deal.PlayerIds.Count);

                HashSet<string> uniquePlayers = new HashSet<string>(deal.PlayerIds);
                Assert.Equal(p, uniquePlayers.Count);

                HashSet<string> rolePlayers = new HashSet<string>();
                foreach (RoleAssignment assignment in deal.Roles)
                {
                    rolePlayers.Add(assignment.PlayerId);
                }
                Assert.True(uniquePlayers.SetEquals(rolePlayers));

                int undercover = CountRole(deal.Roles, Role.Undercover);
                int mrWhite = CountRole(deal.Roles, Role.MrWhite);
                int civilians = CountRole(deal.Roles, Role.Civilian);

                Assert.Equal(u, undercover);
                Assert.Equal(m, mrWhite);
                Assert.Equal(p - u - m, civilians);
                Assert.True(undercover <= Limits.MaxUndercover);
                Assert.True(mrWhite <= Limits.MaxMrWhite);
                Assert.True(civilians > undercover + mrWhite);
            }
        }
    }

    [Fact]
    public void DealRound_AlsoWorksWithDefaultRandomAcrossAllPresets()
    {
        List<string> all = Ids(12);

        foreach (int[] preset in Presets())
        {
            int p = preset[0];
            int u = preset[1];
            int m = preset[2];

            for (int run = 0; run < 500; run++)
            {
                List<string> players = new List<string>();
                for (int i = 0; i < p; i++)
                {
                    players.Add(all[i]);
                }

                Deal deal = DealRules.DealRound(players, MakeSettings(p, u, m), Words.All, new List<string>());

                Assert.Equal(u, CountRole(deal.Roles, Role.Undercover));
                Assert.Equal(m, CountRole(deal.Roles, Role.MrWhite));
                Assert.Equal(p - u - m, CountRole(deal.Roles, Role.Civilian));

                HashSet<string> rolePlayers = new HashSet<string>();
                foreach (RoleAssignment assignment in deal.Roles)
                {
                    rolePlayers.Add(assignment.PlayerId);
                }
                Assert.Equal(p, rolePlayers.Count);
            }
        }
    }

    [Fact]
    public void DealRound_OnlyDealsToFirstUniqueIds()
    {
        Random rng = new Random(7);
        List<string> players = new List<string> { "a", "b", "a", "c", "d", "e" };

        Deal deal = DealRules.DealRound(players, MakeSettings(3, 1, 0), Words.All, new List<string>(), rng);

        Assert.Equal(new List<string> { "a", "b", "c" }, deal.PlayerIds);

        HashSet<string> rolePlayers = new HashSet<string>();
        foreach (RoleAssignment assignment in deal.Roles)
        {
            rolePlayers.Add(assignment.PlayerId);
        }
        Assert.Equal(new HashSet<string> { "a", "b", "c" }, rolePlayers);

        Assert.Null(DealRules.RoleOf(deal, "d"));
        Assert.Null(DealRules.RoleOf(deal, "e"));

        foreach (string active in deal.PlayerIds)
        {
            Assert.NotNull(DealRules.RoleOf(deal, active));
        }
    }

    [Fact]
    public void DealRound_ThrowsWhenNotEnoughUniquePlayers()
    {
        Assert.Throws<InvalidOperationException>(() =>
            DealRules.DealRound(new List<string> { "a", "b" }, MakeSettings(3, 1, 0), Words.All, new List<string>()));

        Assert.Throws<InvalidOperationException>(() =>
            DealRules.DealRound(new List<string> { "a", "b", "b" }, MakeSettings(3, 1, 0), Words.All, new List<string>()));
    }

    [Fact]
    public void DealRound_ThrowsOnInvalidSettings()
    {
        List<int[]> invalid = new List<int[]>
        {
            new int[] { 2, 1, 0 },
            new int[] { 13, 1, 0 },
            new int[] { 6, 4, 0 },
            new int[] { 6, 0, 3 },
            new int[] { 5, 0, 0 },
            new int[] { 4, 1, 1 },
            new int[] { 3, 2, 0 },
            new int[] { 6, 2, 1 },
            new int[] { 10, 3, 2 }
        };

        foreach (int[] preset in invalid)
        {
            Assert.Throws<ArgumentException>(() =>
                DealRules.DealRound(Ids(12), MakeSettings(preset[0], preset[1], preset[2]), Words.All, new List<string>()));
        }
    }

    [Fact]
    public void DealRound_StarterIsActiveAndNeverMrWhite()
    {
        Random rng = new Random(1234);
        List<string> all = Ids(12);
        bool sawUndercoverStarter = false;
        bool sawCivilianStarter = false;

        foreach (int[] preset in Presets())
        {
            int p = preset[0];
            int u = preset[1];
            int m = preset[2];
            if (m == 0)
            {
                continue;
            }

            for (int run = 0; run < 500; run++)
            {
                List<string> players = new List<string>();
                for (int i = 0; i < p; i++)
                {
                    players.Add(all[i]);
                }

                Deal deal = DealRules.DealRound(players, MakeSettings(p, u, m), Words.All, new List<string>(), rng);

                Assert.Contains(deal.StarterId, deal.PlayerIds);
                Role? starterRole = DealRules.RoleOf(deal, deal.StarterId);
                Assert.NotNull(starterRole);
                Assert.True(starterRole != Role.MrWhite);

                if (starterRole == Role.Undercover)
                {
                    sawUndercoverStarter = true;
                }
                if (starterRole == Role.Civilian)
                {
                    sawCivilianStarter = true;
                }
            }
        }

        // Both civilian and undercover starters are possible, not a fixed side.
        Assert.True(sawUndercoverStarter);
        Assert.True(sawCivilianStarter);
    }

    [Fact]
    public void DealRound_GivesDifferingWordsFromARealPair()
    {
        Random rng = new Random(99);
        Dictionary<string, WordPair> pairLookup = new Dictionary<string, WordPair>();
        foreach (WordPair pair in Words.All)
        {
            pairLookup[pair.A + "\0" + pair.B] = pair;
        }

        int orientationA = 0;
        int orientationB = 0;
        List<string> categories = new List<string> { Limits.AllCategory, "Food", "Animals" };

        foreach (string category in categories)
        {
            for (int run = 0; run < 300; run++)
            {
                Deal deal = DealRules.DealRound(Ids(6), MakeSettings(6, 1, 1, category), Words.All, new List<string>(), rng);

                Assert.NotEqual(deal.CivilianWord, deal.UndercoverWord);
                Assert.True(deal.CivilianWord.Trim().Length > 0);
                Assert.True(deal.UndercoverWord.Trim().Length > 0);

                WordPair? pair = null;
                if (pairLookup.ContainsKey(deal.CivilianWord + "\0" + deal.UndercoverWord))
                {
                    pair = pairLookup[deal.CivilianWord + "\0" + deal.UndercoverWord];
                }
                else if (pairLookup.ContainsKey(deal.UndercoverWord + "\0" + deal.CivilianWord))
                {
                    pair = pairLookup[deal.UndercoverWord + "\0" + deal.CivilianWord];
                }

                Assert.NotNull(pair);
                Assert.Equal(DealRules.PairKey(pair), deal.PairKey);

                if (category != Limits.AllCategory)
                {
                    Assert.Equal(category, deal.Category);
                    Assert.Equal(category, pair!.Category);
                }
                else
                {
                    Assert.Equal(pair!.Category, deal.Category);
                }

                if (deal.CivilianWord == pair.A)
                {
                    orientationA++;
                }
                if (deal.CivilianWord == pair.B)
                {
                    orientationB++;
                }
            }
        }

        // Both a→civilian and b→civilian occur across runs.
        Assert.True(orientationA > 0);
        Assert.True(orientationB > 0);
    }

    [Fact]
    public void ChooseWordPair_UsesEveryPairBeforeRepeating()
    {
        List<WordPair> pool = SamplePool();
        Random rng = new Random(42);
        List<string> picks = new List<string>();
        List<string> used = new List<string>();

        for (int i = 0; i < 12; i++)
        {
            WordChoice choice = DealRules.ChooseWordPair(pool, "X", used, rng);
            picks.Add(choice.PairKey);
            used = choice.UsedKeys;

            // Never grows unbounded: at most the whole word list.
            Assert.True(used.Count <= pool.Count);
        }

        // Every group of 3 consecutive picks is a complete permutation of X's 3 pairs.
        HashSet<string> expected = new HashSet<string> { "X::a1::b1", "X::a2::b2", "X::a3::b3" };
        for (int cycle = 0; cycle < 4; cycle++)
        {
            HashSet<string> slice = new HashSet<string>();
            for (int i = cycle * 3; i < cycle * 3 + 3; i++)
            {
                slice.Add(picks[i]);
            }
            Assert.Equal(3, slice.Count);
            Assert.True(slice.SetEquals(expected));
        }
    }

    [Fact]
    public void ChooseWordPair_RespectsCategoryFilter()
    {
        List<WordPair> pool = SamplePool();
        Random rng = new Random(5);
        List<string> used = new List<string>();

        for (int i = 0; i < 20; i++)
        {
            WordChoice choice = DealRules.ChooseWordPair(pool, "Y", used, rng);
            Assert.Equal("Y", choice.Pair.Category);
            Assert.Equal("Y::a4::b4", choice.PairKey);
            used = choice.UsedKeys;
        }
    }

    [Fact]
    public void ChooseWordPair_DropsUsedKeysNotInAllPairs()
    {
        Random rng = new Random(11);
        List<string> used = new List<string> { "Ghost::a::b" };

        WordChoice choice = DealRules.ChooseWordPair(SamplePool(), "X", used, rng);

        Assert.DoesNotContain("Ghost::a::b", choice.UsedKeys);
        Assert.Single(choice.UsedKeys);
    }

    [Fact]
    public void ChooseWordPair_ThrowsWhenCategoryHasNoPairs()
    {
        Assert.Throws<InvalidOperationException>(() =>
            DealRules.ChooseWordPair(SamplePool(), "Nope", new List<string>(), new Random(1)));
    }

    [Fact]
    public void ChooseWordPair_IgnoresPairsWithIdenticalWords()
    {
        Random rng = new Random(3);
        List<WordPair> withBad = new List<WordPair>
        {
            new WordPair { Category = "Z", A = "same", B = " SAME " },
            new WordPair { Category = "Z", A = "x", B = "y" }
        };

        for (int i = 0; i < 30; i++)
        {
            WordChoice choice = DealRules.ChooseWordPair(withBad, "Z", new List<string>(), rng);
            Assert.Equal("Z::x::y", choice.PairKey);
        }

        // A category made up only of identical-word pairs is not playable.
        List<WordPair> allBad = new List<WordPair>
        {
            new WordPair { Category = "Z", A = "same", B = "same" }
        };
        Assert.Throws<InvalidOperationException>(() =>
            DealRules.ChooseWordPair(allBad, "Z", new List<string>(), rng));
    }

    [Fact]
    public void PairKey_UsesDocumentedFormat()
    {
        WordPair pair = new WordPair { Category = "Food", A = "coffee", B = "tea" };
        Assert.Equal("Food::coffee::tea", DealRules.PairKey(pair));
    }

    [Fact]
    public void ChooseWordPair_InjectedRandomControlsSelection()
    {
        List<WordPair> pool = SamplePool();

        // Random always 0 -> first available pair, civilian gets A (since 0 < 0.5).
        WordChoice first = DealRules.ChooseWordPair(pool, "X", new List<string>(), new FixedRandom(0));
        Assert.Equal("X::a1::b1", first.PairKey);
        Assert.Equal("a1", first.CivilianWord);
        Assert.Equal("b1", first.UndercoverWord);

        // Random near 1 -> last available pair, civilian gets B.
        WordChoice last = DealRules.ChooseWordPair(pool, "X", new List<string>(), new FixedRandom(0.999999));
        Assert.Equal("X::a3::b3", last.PairKey);
        Assert.Equal("b3", last.CivilianWord);
        Assert.Equal("a3", last.UndercoverWord);
    }
}
