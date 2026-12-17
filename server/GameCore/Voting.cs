// Voting and win rules: who is left, who starts, who won, and online vote tallies.

namespace MrWhite.GameCore;

public class VoteTally
{
    public bool IsTie { get; set; }
    public string? EliminatedPlayerId { get; set; }
    public List<string> TiedPlayerIds { get; set; } = new List<string>();
}

public static class VotingRules
{
    // Player ids still in the game, in the original roster order.
    public static List<string> Survivors(Deal deal, List<string> eliminatedIds)
    {
        HashSet<string> gone = new HashSet<string>(eliminatedIds);
        List<string> alive = new List<string>();
        foreach (string playerId in deal.PlayerIds)
        {
            if (!gone.Contains(playerId))
            {
                alive.Add(playerId);
            }
        }
        return alive;
    }

    // Role lookup that treats an unknown player id as a Civilian (same as the TS rules).
    private static Role RoleOfOrDefault(Deal deal, string playerId)
    {
        Role? role = DealRules.RoleOf(deal, playerId);
        if (role == null)
        {
            return Role.Civilian;
        }
        return role.Value;
    }

    // Who gives the first clue this round: the dealt starter while still in the game,
    // otherwise the next surviving player in roster order.
    public static string ActiveStarter(Deal deal, List<string> eliminatedIds)
    {
        List<string> aliveList = Survivors(deal, eliminatedIds);
        HashSet<string> alive = new HashSet<string>(aliveList);
        if (alive.Contains(deal.StarterId))
        {
            return deal.StarterId;
        }

        int start = deal.PlayerIds.IndexOf(deal.StarterId);
        for (int offset = 1; offset <= deal.PlayerIds.Count; offset++)
        {
            int index = (start + offset) % deal.PlayerIds.Count;
            string playerId = deal.PlayerIds[index];
            if (alive.Contains(playerId))
            {
                return playerId;
            }
        }
        return deal.PlayerIds[0];
    }

    // Decide whether the game is over after the given players have been voted out.
    // Returns null while play continues.
    public static WinState? CheckWin(Deal deal, List<string> eliminatedIds)
    {
        List<string> alive = Survivors(deal, eliminatedIds);
        List<string> civilians = new List<string>();
        List<string> specials = new List<string>();

        foreach (string playerId in alive)
        {
            if (RoleOfOrDefault(deal, playerId) == Role.Civilian)
            {
                civilians.Add(playerId);
            }
            else
            {
                specials.Add(playerId);
            }
        }

        // No specials left -> Civilians win.
        if (specials.Count == 0)
        {
            Dictionary<string, int> points = new Dictionary<string, int>();
            foreach (string playerId in civilians)
            {
                points[playerId] = Scoring.CivilianPoints;
            }

            return new WinState
            {
                Outcome = Outcome.Civilians,
                Reason = WinReason.SpecialsEliminated,
                Points = points
            };
        }

        // As many specials as Civilians (or more) -> the specials win.
        if (specials.Count >= civilians.Count)
        {
            bool undercoverAlive = false;
            foreach (string playerId in specials)
            {
                if (RoleOfOrDefault(deal, playerId) == Role.Undercover)
                {
                    undercoverAlive = true;
                    break;
                }
            }

            Dictionary<string, int> points = new Dictionary<string, int>();
            foreach (string playerId in specials)
            {
                if (RoleOfOrDefault(deal, playerId) == Role.Undercover)
                {
                    points[playerId] = Scoring.UndercoverPoints;
                }
                else
                {
                    points[playerId] = Scoring.MrWhitePoints;
                }
            }

            Outcome outcome = Outcome.MrWhite;
            if (undercoverAlive)
            {
                outcome = Outcome.Undercover;
            }

            return new WinState
            {
                Outcome = outcome,
                Reason = WinReason.Parity,
                Points = points
            };
        }

        return null;
    }

    // Mr. White was voted out and guessed the Civilians' word. The guesser scores
    // even though he is out; any Mr. White still in the game also scores.
    public static WinState GuessWin(Deal deal, string guesserId, List<string> eliminatedIds)
    {
        Dictionary<string, int> points = new Dictionary<string, int>();
        points[guesserId] = Scoring.MrWhitePoints;

        foreach (string playerId in Survivors(deal, eliminatedIds))
        {
            if (RoleOfOrDefault(deal, playerId) == Role.MrWhite)
            {
                points[playerId] = Scoring.MrWhitePoints;
            }
        }

        return new WinState
        {
            Outcome = Outcome.MrWhite,
            Reason = WinReason.MrWhiteGuess,
            Points = points
        };
    }

    // One entry per dealt player, in assignment order, with 0 for anyone who did not score.
    public static List<RoundEntry> WinEntries(Deal deal, WinState win)
    {
        List<RoundEntry> entries = new List<RoundEntry>();
        foreach (RoleAssignment assignment in deal.Roles)
        {
            int points = 0;
            if (win.Points.ContainsKey(assignment.PlayerId))
            {
                points = win.Points[assignment.PlayerId];
            }

            entries.Add(new RoundEntry
            {
                PlayerId = assignment.PlayerId,
                Role = assignment.Role,
                Points = points
            });
        }
        return entries;
    }

    // Compare the guess with the Civilian word, ignoring surrounding spaces and letter case.
    public static bool IsCorrectGuess(Deal deal, string guess)
    {
        return string.Equals(guess.Trim(), deal.CivilianWord.Trim(), StringComparison.OrdinalIgnoreCase);
    }

    // Online voting: count votes for living players. Votes from dead voters or for
    // dead targets are ignored. A unique top count eliminates that player; a tie
    // for the top count is reported so the server can run a revote.
    public static VoteTally TallyVotes(List<string> livingPlayerIds, Dictionary<string, string> votes)
    {
        VoteTally tally = new VoteTally();

        if (livingPlayerIds.Count == 0)
        {
            tally.IsTie = true;
            tally.EliminatedPlayerId = null;
            tally.TiedPlayerIds = new List<string>();
            return tally;
        }

        HashSet<string> living = new HashSet<string>(livingPlayerIds);
        Dictionary<string, int> counts = new Dictionary<string, int>();
        foreach (string playerId in livingPlayerIds)
        {
            counts[playerId] = 0;
        }

        foreach (KeyValuePair<string, string> vote in votes)
        {
            string voterId = vote.Key;
            string targetId = vote.Value;
            if (living.Contains(voterId) && living.Contains(targetId))
            {
                counts[targetId] = counts[targetId] + 1;
            }
        }

        int highest = 0;
        foreach (string playerId in livingPlayerIds)
        {
            if (counts[playerId] > highest)
            {
                highest = counts[playerId];
            }
        }

        List<string> tied = new List<string>();
        foreach (string playerId in livingPlayerIds)
        {
            if (counts[playerId] == highest)
            {
                tied.Add(playerId);
            }
        }

        if (tied.Count == 1)
        {
            tally.IsTie = false;
            tally.EliminatedPlayerId = tied[0];
            tally.TiedPlayerIds = tied;
        }
        else
        {
            tally.IsTie = true;
            tally.EliminatedPlayerId = null;
            tally.TiedPlayerIds = tied;
        }

        return tally;
    }
}
