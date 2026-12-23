// Dealing rules: check settings, pick words, and assign roles.

namespace MrWhite.GameCore;

public static class DealRules
{
    // Stable identifier for a word pair, used to avoid repeats.
    public static string PairKey(WordPair pair)
    {
        return pair.Category + "::" + pair.A + "::" + pair.B;
    }

    // Returns null when the settings are playable, otherwise a short message
    // explaining what to fix.
    public static string? ValidateSettings(Settings settings, List<string>? validCategories = null)
    {
        int playerCount = settings.PlayerCount;
        int undercoverCount = settings.UndercoverCount;
        int mrWhiteCount = settings.MrWhiteCount;
        string category = settings.Category;

        if (playerCount < Limits.MinPlayers || playerCount > Limits.MaxPlayers)
        {
            return "Pick between " + Limits.MinPlayers + " and " + Limits.MaxPlayers + " players.";
        }

        if (undercoverCount < 0 || undercoverCount > Limits.MaxUndercover)
        {
            return "Undercover can be 0 to " + Limits.MaxUndercover + ".";
        }

        if (mrWhiteCount < 0 || mrWhiteCount > Limits.MaxMrWhite)
        {
            return "Mr. White can be 0 to " + Limits.MaxMrWhite + ".";
        }

        int specials = undercoverCount + mrWhiteCount;
        if (specials < Limits.MinSpecial)
        {
            return "Add at least one Undercover or Mr. White.";
        }

        int civilians = playerCount - specials;
        if (civilians <= specials)
        {
            return "Civilians must outnumber Undercover + Mr. White.";
        }

        if (validCategories != null && category != Limits.AllCategory)
        {
            bool found = false;
            foreach (string validCategory in validCategories)
            {
                if (validCategory == category)
                {
                    found = true;
                    break;
                }
            }

            if (!found)
            {
                return "Pick a word category.";
            }
        }

        return null;
    }

    // Pick a random integer from 0 up to (but not including) n.
    private static int RandomIndex(int n, Random rng)
    {
        int value = (int)Math.Floor(rng.NextDouble() * n);
        if (value < 0)
        {
            value = 0;
        }
        if (value > n - 1)
        {
            value = n - 1;
        }
        return value;
    }

    // Returns a shuffled copy of the list (Fisher-Yates shuffle).
    private static List<string> Shuffle(List<string> items, Random rng)
    {
        List<string> copy = new List<string>(items);
        for (int i = copy.Count - 1; i > 0; i--)
        {
            int j = RandomIndex(i + 1, rng);
            string temporary = copy[i];
            copy[i] = copy[j];
            copy[j] = temporary;
        }
        return copy;
    }

    // Pick a word pair from the chosen category. A pair is never repeated until
    // every pair in that category has been used; then the category starts a fresh cycle.
    public static WordChoice ChooseWordPair(List<WordPair> allPairs, string category, List<string> usedKeys, Random rng)
    {
        List<WordPair> pool = new List<WordPair>();
        foreach (WordPair pair in allPairs)
        {
            if (category == Limits.AllCategory || pair.Category == category)
            {
                pool.Add(pair);
            }
        }

        // Skip pairs where both words are the same (ignoring case and spaces).
        List<WordPair> validPool = new List<WordPair>();
        foreach (WordPair pair in pool)
        {
            string a = pair.A.Trim().ToLowerInvariant();
            string b = pair.B.Trim().ToLowerInvariant();
            if (a != b)
            {
                validPool.Add(pair);
            }
        }

        if (validPool.Count == 0)
        {
            throw new InvalidOperationException("No word pairs available for category \"" + category + "\".");
        }

        HashSet<string> used = new HashSet<string>();
        List<string> usedOrder = new List<string>();
        foreach (string key in usedKeys)
        {
            if (!used.Contains(key))
            {
                used.Add(key);
                usedOrder.Add(key);
            }
        }

        List<string> poolKeys = new List<string>();
        foreach (WordPair pair in validPool)
        {
            poolKeys.Add(PairKey(pair));
        }

        List<WordPair> available = new List<WordPair>();
        foreach (WordPair pair in validPool)
        {
            if (!used.Contains(PairKey(pair)))
            {
                available.Add(pair);
            }
        }

        // Every pair in this category has been used, so start a fresh cycle for it.
        if (available.Count == 0)
        {
            foreach (string key in poolKeys)
            {
                used.Remove(key);
                usedOrder.Remove(key);
            }
            available = new List<WordPair>(validPool);
        }

        WordPair chosen = available[RandomIndex(available.Count, rng)];
        string chosenKey = PairKey(chosen);
        if (!used.Contains(chosenKey))
        {
            used.Add(chosenKey);
            usedOrder.Add(chosenKey);
        }

        // Keep only keys that still belong to the current word list, in insertion order,
        // so the stored list never grows forever if the word list is edited later.
        HashSet<string> validKeys = new HashSet<string>();
        foreach (WordPair pair in allPairs)
        {
            validKeys.Add(PairKey(pair));
        }

        List<string> nextUsed = new List<string>();
        foreach (string key in usedOrder)
        {
            if (validKeys.Contains(key))
            {
                nextUsed.Add(key);
            }
        }

        bool civilianIsA = rng.NextDouble() < 0.5;
        string civilianWord = civilianIsA ? chosen.A : chosen.B;
        string undercoverWord = civilianIsA ? chosen.B : chosen.A;

        return new WordChoice
        {
            Pair = chosen,
            CivilianWord = civilianWord,
            UndercoverWord = undercoverWord,
            PairKey = chosenKey,
            UsedKeys = nextUsed
        };
    }

    // Deal one round: assign roles, pick the word pair, and pick a starter.
    public static Deal DealRound(List<string> playerIds, Settings settings, List<WordPair> allPairs, List<string> usedKeys, Random? rng = null)
    {
        if (rng == null)
        {
            rng = Random.Shared;
        }

        string? error = ValidateSettings(settings);
        if (error != null)
        {
            throw new ArgumentException(error);
        }

        // Remove duplicate player ids, keeping the first appearance of each.
        List<string> uniqueIds = new List<string>();
        HashSet<string> seenIds = new HashSet<string>();
        foreach (string playerId in playerIds)
        {
            if (!seenIds.Contains(playerId))
            {
                seenIds.Add(playerId);
                uniqueIds.Add(playerId);
            }
        }

        if (uniqueIds.Count < settings.PlayerCount)
        {
            throw new InvalidOperationException("Not enough players to deal.");
        }

        // Only the first PlayerCount unique ids are active this round.
        List<string> active = new List<string>();
        for (int i = 0; i < settings.PlayerCount; i++)
        {
            active.Add(uniqueIds[i]);
        }

        List<string> order = Shuffle(active, rng);
        List<RoleAssignment> roles = new List<RoleAssignment>();
        for (int i = 0; i < order.Count; i++)
        {
            Role role = Role.Civilian;
            if (i < settings.UndercoverCount)
            {
                role = Role.Undercover;
            }
            else if (i < settings.UndercoverCount + settings.MrWhiteCount)
            {
                role = Role.MrWhite;
            }

            roles.Add(new RoleAssignment
            {
                PlayerId = order[i],
                Role = role
            });
        }

        WordChoice choice = ChooseWordPair(allPairs, settings.Category, usedKeys, rng);

        // The starter is any non-Mr. White player (Civilian or Undercover).
        List<RoleAssignment> candidates = new List<RoleAssignment>();
        foreach (RoleAssignment assignment in roles)
        {
            if (assignment.Role != Role.MrWhite)
            {
                candidates.Add(assignment);
            }
        }

        string starterId = candidates[RandomIndex(candidates.Count, rng)].PlayerId;

        return new Deal
        {
            PlayerIds = active,
            Roles = roles,
            CivilianWord = choice.CivilianWord,
            UndercoverWord = choice.UndercoverWord,
            Category = choice.Pair.Category,
            Hint = choice.Pair.Hint,
            StarterId = starterId,
            PairKey = choice.PairKey,
            UsedKeys = choice.UsedKeys
        };
    }

    // The role a specific player was dealt, or null if they were not dealt in.
    public static Role? RoleOf(Deal deal, string playerId)
    {
        foreach (RoleAssignment assignment in deal.Roles)
        {
            if (assignment.PlayerId == playerId)
            {
                return assignment.Role;
            }
        }
        return null;
    }
}
