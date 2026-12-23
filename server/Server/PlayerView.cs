// The personalized state that a single player is allowed to see.
// Every player gets their own copy: other players' roles, words and votes are never included.

using MrWhite.GameCore;

namespace MrWhite.Server;

public class PlayerView
{
    public string RoomCode { get; set; } = string.Empty;
    public int Version { get; set; }
    public string Phase { get; set; } = string.Empty;
    public string HostId { get; set; } = string.Empty;
    public int RoundNumber { get; set; }
    public string? StarterId { get; set; }
    public int GamesPlayed { get; set; }
    public SettingsView Settings { get; set; } = new SettingsView();
    public List<PlayerInfoView> Players { get; set; } = new List<PlayerInfoView>();
    public VotingView Voting { get; set; } = new VotingView();
    public EliminationView? Elimination { get; set; }
    public GuessView? Guess { get; set; }
    public ResultsView? Results { get; set; }
    public YouView You { get; set; } = new YouView();
}

public class SettingsView
{
    public int PlayerCount { get; set; }
    public int UndercoverCount { get; set; }
    public int MrWhiteCount { get; set; }
    public string Category { get; set; } = string.Empty;
    public bool MrWhiteHints { get; set; }
}

public class PlayerInfoView
{
    public string Id { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public bool IsHost { get; set; }
    public bool IsAlive { get; set; }
    public bool IsConnected { get; set; }
    public bool HasSeenCard { get; set; }
    public int Score { get; set; }
}

public class VotingView
{
    public List<string> VotedPlayerIds { get; set; } = new List<string>();
    public List<string> RevoteCandidateIds { get; set; } = new List<string>();
    public int TotalLivingPlayers { get; set; }
}

public class EliminationView
{
    public string PlayerId { get; set; } = string.Empty;
    public string Role { get; set; } = string.Empty;
}

public class GuessView
{
    public string GuesserId { get; set; } = string.Empty;
}

public class ResultsView
{
    public string Outcome { get; set; } = string.Empty;
    public string Reason { get; set; } = string.Empty;
    public string CivilianWord { get; set; } = string.Empty;
    public string UndercoverWord { get; set; } = string.Empty;
    public List<ResultEntryView> Entries { get; set; } = new List<ResultEntryView>();
}

public class ResultEntryView
{
    public string PlayerId { get; set; } = string.Empty;
    public string Role { get; set; } = string.Empty;
    public int Points { get; set; }
}

public class YouView
{
    public string PlayerId { get; set; } = string.Empty;
    public bool IsHost { get; set; }
    public bool IsAlive { get; set; }
    public bool HasSeenCard { get; set; }
    public bool HasVoted { get; set; }
    public string? VotedFor { get; set; }
    public string? Role { get; set; }
    public string? Word { get; set; }
    public string? Hint { get; set; }
    public string? HintCategory { get; set; }
    public bool CanEditSettings { get; set; }
    public bool CanStart { get; set; }
    public bool CanMarkCardSeen { get; set; }
    public bool CanOpenVoting { get; set; }
    public bool CanVote { get; set; }
    public bool CanContinue { get; set; }
    public bool CanGuess { get; set; }
    public bool CanRestart { get; set; }
}

// Turns the GameCore enums into the lowercase strings the clients expect.
// An explicit switch is used so enum names can never leak into JSON by accident.
public static class ViewText
{
    public static string RoleText(Role role)
    {
        if (role == Role.Civilian)
        {
            return "civilian";
        }
        if (role == Role.Undercover)
        {
            return "undercover";
        }
        return "mrwhite";
    }

    public static string? RoleTextOrNull(Role? role)
    {
        if (role == null)
        {
            return null;
        }
        return RoleText(role.Value);
    }

    public static string OutcomeText(Outcome outcome)
    {
        if (outcome == Outcome.Civilians)
        {
            return "civilians";
        }
        if (outcome == Outcome.Undercover)
        {
            return "undercover";
        }
        return "mrwhite";
    }

    public static string ReasonText(WinReason reason)
    {
        if (reason == WinReason.SpecialsEliminated)
        {
            return "specials-eliminated";
        }
        if (reason == WinReason.Parity)
        {
            return "parity";
        }
        return "mrwhite-guess";
    }
}
