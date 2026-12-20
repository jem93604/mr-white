// Fallback store used when Supabase environment variables are not configured.
// Keeps local dev and unit tests working with zero external dependencies.

namespace MrWhite.Server;

public class NullPersistenceStore : IPersistenceStore
{
    public bool IsEnabled
    {
        get { return false; }
    }

    public Task<AuthSessionResponse> CreateAnonymousAccountAsync(string displayName, CancellationToken cancellationToken = default)
    {
        throw new GameException(503, "Cloud persistence is not configured on this server.");
    }

    public Task<AuthSessionResponse> RefreshSessionAsync(string refreshToken, CancellationToken cancellationToken = default)
    {
        throw new GameException(503, "Cloud persistence is not configured on this server.");
    }

    public Task<ProfileView?> GetProfileFromTokenAsync(string accessToken, CancellationToken cancellationToken = default)
    {
        return Task.FromResult<ProfileView?>(null);
    }

    public Task<ProfileView> UpdateDisplayNameAsync(string accessToken, string displayName, CancellationToken cancellationToken = default)
    {
        throw new GameException(503, "Cloud persistence is not configured on this server.");
    }

    public Task RecordMatchAsync(CompletedMatchRecord match, CancellationToken cancellationToken = default)
    {
        return Task.CompletedTask;
    }

    public Task<List<LeaderboardEntryView>> GetLeaderboardAsync(int limit, CancellationToken cancellationToken = default)
    {
        return Task.FromResult(new List<LeaderboardEntryView>());
    }

    public Task<List<MatchHistoryItemView>> GetRecentMatchesAsync(int limit, CancellationToken cancellationToken = default)
    {
        return Task.FromResult(new List<MatchHistoryItemView>());
    }

    public Task SaveRoomSnapshotAsync(RoomSnapshot snapshot, CancellationToken cancellationToken = default)
    {
        return Task.CompletedTask;
    }

    public Task DeleteRoomSnapshotAsync(string roomCode, CancellationToken cancellationToken = default)
    {
        return Task.CompletedTask;
    }

    public Task<List<RoomSnapshot>> LoadAllRoomSnapshotsAsync(CancellationToken cancellationToken = default)
    {
        return Task.FromResult(new List<RoomSnapshot>());
    }

    public Task<OfflineBackupResponse> SaveOfflineBackupAsync(string accountId, OfflineBackupPayload payload, CancellationToken cancellationToken = default)
    {
        throw new GameException(503, "Cloud persistence is not configured on this server.");
    }

    public Task<OfflineBackupResponse> LoadOfflineBackupAsync(string accountId, CancellationToken cancellationToken = default)
    {
        throw new GameException(503, "Cloud persistence is not configured on this server.");
    }

    public Task<List<ManagedWordPair>> LoadWordCatalogAsync(CancellationToken cancellationToken = default)
    {
        return Task.FromResult(new List<ManagedWordPair>());
    }

    public Task UpsertWordPairAsync(ManagedWordPair pair, CancellationToken cancellationToken = default)
    {
        return Task.CompletedTask;
    }

    public Task UpsertWordPairsBulkAsync(List<ManagedWordPair> pairs, CancellationToken cancellationToken = default)
    {
        return Task.CompletedTask;
    }

    public Task DeleteWordPairAsync(string id, CancellationToken cancellationToken = default)
    {
        return Task.CompletedTask;
    }

    public Task<List<ThemeDefinition>> LoadThemesAsync(CancellationToken cancellationToken = default)
    {
        return Task.FromResult(new List<ThemeDefinition>());
    }

    public Task UpsertThemeAsync(ThemeDefinition theme, CancellationToken cancellationToken = default)
    {
        return Task.CompletedTask;
    }

    public Task DeleteThemeAsync(string id, CancellationToken cancellationToken = default)
    {
        return Task.CompletedTask;
    }

    public Task<List<SpecialPack>> LoadSpecialPacksAsync(CancellationToken cancellationToken = default)
    {
        return Task.FromResult(new List<SpecialPack>());
    }

    public Task UpsertSpecialPackAsync(SpecialPack pack, CancellationToken cancellationToken = default)
    {
        return Task.CompletedTask;
    }

    public Task DeleteSpecialPackAsync(string id, CancellationToken cancellationToken = default)
    {
        return Task.CompletedTask;
    }
}
