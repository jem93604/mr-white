// Request, response, and persistence DTOs for Supabase-backed features:
// auth/profiles, global leaderboard, match history, room snapshots, and offline backup.

using System.Text.Json;
using MrWhite.GameCore;

namespace MrWhite.Server;

public class PersistenceStatusResponse
{
    public bool Enabled { get; set; }
}

// ---- Auth & profiles -------------------------------------------------------

public class AnonymousAuthRequest
{
    public string? DisplayName { get; set; }
}

public class RefreshTokenRequest
{
    public string? RefreshToken { get; set; }
}

public class UpdateProfileRequest
{
    public string? DisplayName { get; set; }
}

public class ProfileView
{
    public string Id { get; set; } = string.Empty;
    public string DisplayName { get; set; } = string.Empty;
    public bool IsAnonymous { get; set; } = true;
}

public class AuthSessionResponse
{
    public string AccessToken { get; set; } = string.Empty;
    public string RefreshToken { get; set; } = string.Empty;
    public int ExpiresIn { get; set; }
    public ProfileView Profile { get; set; } = new ProfileView();
}

// ---- Leaderboard & match history -------------------------------------------

public class LeaderboardEntryView
{
    public int Rank { get; set; }
    public string PlayerKey { get; set; } = string.Empty;
    public string? AccountId { get; set; }
    public string DisplayName { get; set; } = string.Empty;
    public int TotalPoints { get; set; }
    public int Wins { get; set; }
    public int RoundsPlayed { get; set; }
    public int CivilianWins { get; set; }
    public int UndercoverWins { get; set; }
    public int MrWhiteWins { get; set; }
    public DateTimeOffset? LastPlayedAt { get; set; }
}

public class LeaderboardResponse
{
    public bool Enabled { get; set; }
    public List<LeaderboardEntryView> Entries { get; set; } = new List<LeaderboardEntryView>();
}

public class MatchEntryView
{
    public string? AccountId { get; set; }
    public string PlayerName { get; set; } = string.Empty;
    public string Role { get; set; } = string.Empty;
    public int Points { get; set; }
    public bool Won { get; set; }
}

public class MatchHistoryItemView
{
    public string Id { get; set; } = string.Empty;
    public string RoomCode { get; set; } = string.Empty;
    public DateTimeOffset PlayedAt { get; set; }
    public string Outcome { get; set; } = string.Empty;
    public string Reason { get; set; } = string.Empty;
    public string CivilianWord { get; set; } = string.Empty;
    public string UndercoverWord { get; set; } = string.Empty;
    public string Category { get; set; } = string.Empty;
    public int PlayerCount { get; set; }
    public List<MatchEntryView> Entries { get; set; } = new List<MatchEntryView>();
}

public class MatchHistoryResponse
{
    public bool Enabled { get; set; }
    public List<MatchHistoryItemView> Matches { get; set; } = new List<MatchHistoryItemView>();
}

// Internal record emitted by GameRoom when a game ends and enters Results.
public class CompletedMatchRecord
{
    public string Id { get; set; } = Guid.NewGuid().ToString();
    public string RoomCode { get; set; } = string.Empty;
    public DateTimeOffset PlayedAt { get; set; } = DateTimeOffset.UtcNow;
    public string Outcome { get; set; } = string.Empty;
    public string Reason { get; set; } = string.Empty;
    public string CivilianWord { get; set; } = string.Empty;
    public string UndercoverWord { get; set; } = string.Empty;
    public string Category { get; set; } = string.Empty;
    public int PlayerCount { get; set; }
    public List<CompletedMatchEntryRecord> Entries { get; set; } = new List<CompletedMatchEntryRecord>();
}

public class CompletedMatchEntryRecord
{
    public string Id { get; set; } = Guid.NewGuid().ToString();
    public string? AccountId { get; set; }
    public string PlayerName { get; set; } = string.Empty;
    public string Role { get; set; } = string.Empty;
    public int Points { get; set; }
    public bool Won { get; set; }
}

// ---- Offline pass-and-play cloud backup ------------------------------------

public class OfflineBackupPayload
{
    public int SchemaVersion { get; set; } = 1;
    public JsonElement Players { get; set; }
    public JsonElement Settings { get; set; }
    public JsonElement Rounds { get; set; }
    public JsonElement UsedWords { get; set; }
}

public class OfflineBackupResponse
{
    public bool Exists { get; set; }
    public int SchemaVersion { get; set; } = 1;
    public JsonElement? Players { get; set; }
    public JsonElement? Settings { get; set; }
    public JsonElement? Rounds { get; set; }
    public JsonElement? UsedWords { get; set; }
    public DateTimeOffset? UpdatedAt { get; set; }
}

// ---- Active room snapshots -------------------------------------------------

public class RoomSnapshot
{
    public string Code { get; set; } = string.Empty;
    public int Version { get; set; }
    public string HostPlayerId { get; set; } = string.Empty;
    public Settings Settings { get; set; } = new Settings();
    public List<RoomPlayerSnapshot> Players { get; set; } = new List<RoomPlayerSnapshot>();
    public string Phase { get; set; } = Phases.Lobby;
    public int RoundNumber { get; set; }
    public DealSnapshot? Deal { get; set; }
    public List<string> EliminatedIds { get; set; } = new List<string>();
    public string? StarterId { get; set; }
    public Dictionary<string, string> Votes { get; set; } = new Dictionary<string, string>();
    public List<string> RevoteCandidateIds { get; set; } = new List<string>();
    public string? EliminatedPlayerId { get; set; }
    public Role? EliminatedRole { get; set; }
    public WinSnapshot? Win { get; set; }
    public List<string> UsedKeys { get; set; } = new List<string>();
    public Dictionary<string, int> SessionScores { get; set; } = new Dictionary<string, int>();
    public int GamesPlayed { get; set; }
    public DateTimeOffset LastActivityAt { get; set; }
}

public class RoomPlayerSnapshot
{
    public string Id { get; set; } = string.Empty;
    public string Token { get; set; } = string.Empty;
    public string Name { get; set; } = string.Empty;
    public string? AccountId { get; set; }
    public bool IsHost { get; set; }
    public bool IsAlive { get; set; } = true;
    public bool HasSeenCard { get; set; }
}

public class DealSnapshot
{
    public List<string> PlayerIds { get; set; } = new List<string>();
    public List<RoleAssignmentSnapshot> Roles { get; set; } = new List<RoleAssignmentSnapshot>();
    public string CivilianWord { get; set; } = string.Empty;
    public string UndercoverWord { get; set; } = string.Empty;
    public string PairKey { get; set; } = string.Empty;
    public string Category { get; set; } = string.Empty;
    public string Hint { get; set; } = string.Empty;
    public string StarterId { get; set; } = string.Empty;
    public List<string> UsedKeys { get; set; } = new List<string>();
}

public class RoleAssignmentSnapshot
{
    public string PlayerId { get; set; } = string.Empty;
    public Role Role { get; set; }
}

public class WinSnapshot
{
    public Outcome Outcome { get; set; }
    public WinReason Reason { get; set; }
    public Dictionary<string, int> Points { get; set; } = new Dictionary<string, int>();
}
