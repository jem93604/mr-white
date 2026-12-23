// Small shared types used across the game rules.
// These are plain classes with public properties so they are easy to read and serialize.

namespace MrWhite.GameCore;

public enum Role
{
    Civilian,
    Undercover,
    MrWhite
}

public enum Outcome
{
    Civilians,
    Undercover,
    MrWhite
}

public enum WinReason
{
    SpecialsEliminated,
    Parity,
    MrWhiteGuess
}

public class Settings
{
    public int PlayerCount { get; set; }
    public int UndercoverCount { get; set; }
    public int MrWhiteCount { get; set; }
    public string Category { get; set; } = Limits.AllCategory;
    public bool MrWhiteHints { get; set; }

    // Returns a fresh copy so callers can edit without changing the original.
    public Settings Clone()
    {
        return new Settings
        {
            PlayerCount = PlayerCount,
            UndercoverCount = UndercoverCount,
            MrWhiteCount = MrWhiteCount,
            Category = Category,
            MrWhiteHints = MrWhiteHints
        };
    }
}

public class WordPair
{
    public string Category { get; set; } = string.Empty;
    public string A { get; set; } = string.Empty;
    public string B { get; set; } = string.Empty;
    public string Hint { get; set; } = string.Empty;
}

public class RoleAssignment
{
    public string PlayerId { get; set; } = string.Empty;
    public Role Role { get; set; }
}

public class RoundEntry
{
    public string PlayerId { get; set; } = string.Empty;
    public Role Role { get; set; }
    public int Points { get; set; }
}

public class WinState
{
    public Outcome Outcome { get; set; }
    public WinReason Reason { get; set; }

    // Player id -> points earned by that player when the game ends this way.
    public Dictionary<string, int> Points { get; set; } = new Dictionary<string, int>();
}

public class WordChoice
{
    public WordPair Pair { get; set; } = new WordPair();
    public string CivilianWord { get; set; } = string.Empty;
    public string UndercoverWord { get; set; } = string.Empty;
    public string PairKey { get; set; } = string.Empty;

    // The used-pair list after this pick.
    public List<string> UsedKeys { get; set; } = new List<string>();
}

public class Deal
{
    // Active players in pass-the-phone (roster) order.
    public List<string> PlayerIds { get; set; } = new List<string>();
    public List<RoleAssignment> Roles { get; set; } = new List<RoleAssignment>();
    public string CivilianWord { get; set; } = string.Empty;
    public string UndercoverWord { get; set; } = string.Empty;
    public string Category { get; set; } = string.Empty;
    public string Hint { get; set; } = string.Empty;

    // Player who gives the first clue. Never Mr. White.
    public string StarterId { get; set; } = string.Empty;
    public string PairKey { get; set; } = string.Empty;

    // Updated used-pair list after this deal.
    public List<string> UsedKeys { get; set; } = new List<string>();
}
