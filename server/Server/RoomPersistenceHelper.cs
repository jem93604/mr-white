// Best-effort persistence coordinator for active room snapshots and completed matches.
// Snapshots and match writes never throw out of room endpoints so a transient cloud
// hiccup cannot interrupt a live game.

namespace MrWhite.Server;

public class RoomPersistenceHelper
{
    private readonly IPersistenceStore _store;
    private readonly ILogger<RoomPersistenceHelper> _logger;

    public RoomPersistenceHelper(IPersistenceStore store, ILogger<RoomPersistenceHelper> logger)
    {
        _store = store;
        _logger = logger;
    }

    public async Task PersistRoomAsync(GameRoom room, CancellationToken cancellationToken = default)
    {
        if (!_store.IsEnabled)
        {
            return;
        }

        RoomSnapshot snapshot;
        CompletedMatchRecord? completedMatch;
        lock (room.SyncRoot)
        {
            snapshot = room.ToSnapshot();
            completedMatch = room.TakeCompletedMatch();
        }

        try
        {
            await _store.SaveRoomSnapshotAsync(snapshot, cancellationToken);
        }
        catch (Exception ex)
        {
            _logger.LogWarning(ex, "Failed to persist room snapshot for {RoomCode}.", snapshot.Code);
        }

        if (completedMatch != null)
        {
            try
            {
                await _store.RecordMatchAsync(completedMatch, cancellationToken);
            }
            catch (Exception ex)
            {
                _logger.LogWarning(ex, "Failed to record completed match {MatchId} for room {RoomCode}.", completedMatch.Id, completedMatch.RoomCode);
            }
        }
    }

    public async Task DeleteRoomAsync(string roomCode, CancellationToken cancellationToken = default)
    {
        if (!_store.IsEnabled)
        {
            return;
        }

        try
        {
            await _store.DeleteRoomSnapshotAsync(roomCode, cancellationToken);
        }
        catch (Exception ex)
        {
            _logger.LogWarning(ex, "Failed to delete room snapshot for {RoomCode}.", roomCode);
        }
    }
}
