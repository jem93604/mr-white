// Abstraction for persistent storage (Supabase in production, NullPersistenceStore when disabled).

namespace MrWhite.Server;

public interface IPersistenceStore
{
    bool IsEnabled { get; }

    // Auth & profiles
    Task<AuthSessionResponse> CreateAnonymousAccountAsync(string displayName, CancellationToken cancellationToken = default);
    Task<AuthSessionResponse> RefreshSessionAsync(string refreshToken, CancellationToken cancellationToken = default);
    Task<ProfileView?> GetProfileFromTokenAsync(string accessToken, CancellationToken cancellationToken = default);
    Task<ProfileView> UpdateDisplayNameAsync(string accessToken, string displayName, CancellationToken cancellationToken = default);

    // Global leaderboard & completed match history
    Task RecordMatchAsync(CompletedMatchRecord match, CancellationToken cancellationToken = default);
    Task<List<LeaderboardEntryView>> GetLeaderboardAsync(int limit, CancellationToken cancellationToken = default);
    Task<List<MatchHistoryItemView>> GetRecentMatchesAsync(int limit, CancellationToken cancellationToken = default);

    // Active room snapshots (survive server restarts)
    Task SaveRoomSnapshotAsync(RoomSnapshot snapshot, CancellationToken cancellationToken = default);
    Task DeleteRoomSnapshotAsync(string roomCode, CancellationToken cancellationToken = default);
    Task<List<RoomSnapshot>> LoadAllRoomSnapshotsAsync(CancellationToken cancellationToken = default);

    // Offline pass-and-play cloud backups
    Task<OfflineBackupResponse> SaveOfflineBackupAsync(string accountId, OfflineBackupPayload payload, CancellationToken cancellationToken = default);
    Task<OfflineBackupResponse> LoadOfflineBackupAsync(string accountId, CancellationToken cancellationToken = default);

    // Admin word catalog
    Task<List<ManagedWordPair>> LoadWordCatalogAsync(CancellationToken cancellationToken = default);
    Task UpsertWordPairAsync(ManagedWordPair pair, CancellationToken cancellationToken = default);
    Task UpsertWordPairsBulkAsync(List<ManagedWordPair> pairs, CancellationToken cancellationToken = default);
    Task DeleteWordPairAsync(string id, CancellationToken cancellationToken = default);

    // Phase 2: Themes & festival special packs
    Task<List<ThemeDefinition>> LoadThemesAsync(CancellationToken cancellationToken = default);
    Task UpsertThemeAsync(ThemeDefinition theme, CancellationToken cancellationToken = default);
    Task DeleteThemeAsync(string id, CancellationToken cancellationToken = default);
    Task<List<SpecialPack>> LoadSpecialPacksAsync(CancellationToken cancellationToken = default);
    Task UpsertSpecialPackAsync(SpecialPack pack, CancellationToken cancellationToken = default);
    Task DeleteSpecialPackAsync(string id, CancellationToken cancellationToken = default);
}
