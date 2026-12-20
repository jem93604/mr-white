// The in-memory store of rooms plus the small amount of wiring between
// REST commands, the SignalR hub, and the cleanup service.

using System.Collections.Concurrent;
using System.Security.Cryptography;
using MrWhite.GameCore;

namespace MrWhite.Server;

// Returned by CreateRoom and Join so the endpoint can build its JSON response.
public class RoomJoinResult
{
    public GameRoom Room { get; }
    public RoomPlayer Player { get; }
    public PlayerView View { get; }

    public RoomJoinResult(GameRoom room, RoomPlayer player, PlayerView view)
    {
        Room = room;
        Player = player;
        View = view;
    }
}

// Returned by Kick so the endpoint can notify evicted connections and publish the room.
public class KickResult
{
    public GameRoom Room { get; }
    public List<string> KickedConnectionIds { get; }

    public KickResult(GameRoom room, List<string> kickedConnectionIds)
    {
        Room = room;
        KickedConnectionIds = kickedConnectionIds;
    }
}

// Returned by Leave so the endpoint knows whether any room remains to publish.
public class LeaveResult
{
    public GameRoom? Room { get; }
    public bool RoomRemoved { get; }

    public LeaveResult(GameRoom? room, bool roomRemoved)
    {
        Room = room;
        RoomRemoved = roomRemoved;
    }
}

// The hub uses this to turn a join attempt into { ok, error } without exceptions.
public class HubConnectionResult
{
    public bool Ok { get; set; }
    public string? Error { get; set; }
    public GameRoom? Room { get; set; }

    public static HubConnectionResult Success(GameRoom room)
    {
        HubConnectionResult result = new HubConnectionResult();
        result.Ok = true;
        result.Room = room;
        return result;
    }

    public static HubConnectionResult Fail(string error)
    {
        HubConnectionResult result = new HubConnectionResult();
        result.Ok = false;
        result.Error = error;
        return result;
    }
}

// Which room and player a SignalR connection belongs to.
public class RoomConnection
{
    public string RoomCode { get; }
    public string PlayerId { get; }

    public RoomConnection(string roomCode, string playerId)
    {
        RoomCode = roomCode;
        PlayerId = playerId;
    }
}

public class RoomManager
{
    private static readonly string CodeCharacters = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";

    private readonly ConcurrentDictionary<string, GameRoom> _rooms = new ConcurrentDictionary<string, GameRoom>();
    private readonly ConcurrentDictionary<string, RoomConnection> _connections = new ConcurrentDictionary<string, RoomConnection>();
    private readonly int? _randomSeed;
    private readonly WordCatalogService? _wordCatalog;

    // The optional seed lets tests build a RoomManager with repeatable word picks.
    public RoomManager(int? randomSeed = null, WordCatalogService? wordCatalog = null)
    {
        _randomSeed = randomSeed;
        _wordCatalog = wordCatalog;
    }

    public RoomJoinResult CreateRoom(string? name, Settings? settings, string? accountId = null)
    {
        string cleanName = ValidateName(name);
        Settings chosenSettings = settings == null ? Defaults.CreateSettings() : settings;
        SettingsValidator.Validate(chosenSettings, _wordCatalog?.GetActiveCategories());

        string code = CreateUniqueCode();
        Random random = _randomSeed == null ? new Random() : new Random(_randomSeed.Value);
        GameRoom room = new GameRoom(code, chosenSettings, random, DateTimeOffset.UtcNow, _wordCatalog);

        RoomPlayer host = room.AddPlayer(cleanName, true, accountId);
        room.HostPlayerId = host.Id;
        room.MarkChanged();

        _rooms[code] = room;

        PlayerView view;
        lock (room.SyncRoot)
        {
            view = room.BuildView(host);
        }

        return new RoomJoinResult(room, host, view);
    }

    public RoomJoinResult Join(string? code, string? name, string? accountId = null)
    {
        GameRoom room = RequireRoom(code);
        string cleanName = ValidateName(name);

        lock (room.SyncRoot)
        {
            if (room.Phase != Phases.Lobby)
            {
                throw new GameException(409, "Room is not in the lobby.");
            }
            if (room.Players.Count >= room.Settings.PlayerCount)
            {
                throw new GameException(409, "Room is full.");
            }

            RoomPlayer player = room.AddPlayer(cleanName, false, accountId);
            room.MarkChanged();
            PlayerView view = room.BuildView(player);
            return new RoomJoinResult(room, player, view);
        }
    }

    public bool RestoreRoom(RoomSnapshot snapshot)
    {
        if (string.IsNullOrWhiteSpace(snapshot.Code) || snapshot.Players.Count == 0)
        {
            return false;
        }
        string code = snapshot.Code.Trim().ToUpperInvariant();
        Random random = _randomSeed == null ? new Random() : new Random(_randomSeed.Value);
        GameRoom room = GameRoom.FromSnapshot(snapshot, random, _wordCatalog);
        return _rooms.TryAdd(code, room);
    }

    public PlayerView GetState(string? code, string? token)
    {
        GameRoom room = RequireRoom(code);
        lock (room.SyncRoot)
        {
            RoomPlayer actor = ResolvePlayer(room, token);
            return room.BuildView(actor);
        }
    }

    public GameRoom UpdateSettings(string? code, string? token, Settings settings)
    {
        GameRoom room = RequireRoom(code);
        lock (room.SyncRoot)
        {
            RoomPlayer actor = ResolvePlayer(room, token);
            room.UpdateSettings(actor, settings);
        }
        return room;
    }

    public GameRoom Start(string? code, string? token)
    {
        GameRoom room = RequireRoom(code);
        lock (room.SyncRoot)
        {
            RoomPlayer actor = ResolvePlayer(room, token);
            room.Start(actor);
        }
        return room;
    }

    public GameRoom MarkCardSeen(string? code, string? token)
    {
        GameRoom room = RequireRoom(code);
        lock (room.SyncRoot)
        {
            RoomPlayer actor = ResolvePlayer(room, token);
            room.MarkCardSeen(actor);
        }
        return room;
    }

    public GameRoom OpenVoting(string? code, string? token)
    {
        GameRoom room = RequireRoom(code);
        lock (room.SyncRoot)
        {
            RoomPlayer actor = ResolvePlayer(room, token);
            room.OpenVoting(actor);
        }
        return room;
    }

    public GameRoom Vote(string? code, string? token, string? targetId)
    {
        GameRoom room = RequireRoom(code);
        lock (room.SyncRoot)
        {
            RoomPlayer actor = ResolvePlayer(room, token);
            room.Vote(actor, targetId);
        }
        return room;
    }

    public GameRoom Continue(string? code, string? token)
    {
        GameRoom room = RequireRoom(code);
        lock (room.SyncRoot)
        {
            RoomPlayer actor = ResolvePlayer(room, token);
            room.Continue(actor);
        }
        return room;
    }

    public GameRoom Guess(string? code, string? token, string? guess)
    {
        GameRoom room = RequireRoom(code);
        lock (room.SyncRoot)
        {
            RoomPlayer actor = ResolvePlayer(room, token);
            room.Guess(actor, guess);
        }
        return room;
    }

    public LeaveResult Leave(string? code, string? token)
    {
        GameRoom room = RequireRoom(code);
        bool roomRemoved = false;

        lock (room.SyncRoot)
        {
            RoomPlayer actor = ResolvePlayer(room, token);
            List<string> removedConnectionIds = room.Leave(actor);
            foreach (string connectionId in removedConnectionIds)
            {
                _connections.TryRemove(connectionId, out _);
            }

            if (room.Players.Count == 0)
            {
                roomRemoved = true;
            }
        }

        if (roomRemoved)
        {
            _rooms.TryRemove(room.Code, out _);
            foreach (KeyValuePair<string, RoomConnection> connection in _connections)
            {
                if (connection.Value.RoomCode == room.Code)
                {
                    _connections.TryRemove(connection.Key, out _);
                }
            }
            return new LeaveResult(null, true);
        }

        return new LeaveResult(room, false);
    }

    public KickResult Kick(string? code, string? token, string? targetId)
    {
        GameRoom room = RequireRoom(code);
        List<string> kickedIds;
        lock (room.SyncRoot)
        {
            RoomPlayer actor = ResolvePlayer(room, token);
            kickedIds = room.Kick(actor, targetId);
            foreach (string connectionId in kickedIds)
            {
                _connections.TryRemove(connectionId, out _);
            }
        }
        return new KickResult(room, kickedIds);
    }

    public GameRoom Restart(string? code, string? token)
    {
        GameRoom room = RequireRoom(code);
        lock (room.SyncRoot)
        {
            RoomPlayer actor = ResolvePlayer(room, token);
            room.Restart(actor);
        }
        return room;
    }

    // Used by tests and the cleanup service.
    public GameRoom? FindRoom(string? code)
    {
        if (string.IsNullOrWhiteSpace(code))
        {
            return null;
        }

        string normalized = code.Trim().ToUpperInvariant();
        GameRoom? room;
        _rooms.TryGetValue(normalized, out room);
        return room;
    }

    // Attach a SignalR connection after the client invokes JoinRoom.
    public HubConnectionResult AttachConnection(string? code, string? token, string connectionId)
    {
        GameRoom? room = FindRoom(code);
        if (room == null)
        {
            return HubConnectionResult.Fail("Room not found.");
        }

        lock (room.SyncRoot)
        {
            RoomPlayer? player = room.FindPlayerByToken(token);
            if (player == null)
            {
                return HubConnectionResult.Fail("Invalid player token.");
            }

            player.Connections.Add(connectionId);
            _connections[connectionId] = new RoomConnection(room.Code, player.Id);
            room.MarkChanged();
            return HubConnectionResult.Success(room);
        }
    }

    // Remove a closed connection. Returns the room so the hub can push a fresh state.
    public GameRoom? DetachConnection(string connectionId)
    {
        RoomConnection? entry;
        if (!_connections.TryRemove(connectionId, out entry))
        {
            return null;
        }
        if (entry == null)
        {
            return null;
        }

        GameRoom? room = FindRoom(entry.RoomCode);
        if (room == null)
        {
            return null;
        }

        lock (room.SyncRoot)
        {
            RoomPlayer? player = room.FindPlayerById(entry.PlayerId);
            if (player != null)
            {
                player.Connections.Remove(connectionId);
            }
            room.MarkChanged();
        }

        return room;
    }

    // Delete rooms that have been empty too long, or completely idle too long.
    // The time values are passed in so tests can use fixed clock times.
    public int RemoveIdleRooms(DateTimeOffset now, TimeSpan emptyGrace, TimeSpan idleLimit)
    {
        return RemoveIdleRoomCodes(now, emptyGrace, idleLimit).Count;
    }

    public List<string> RemoveIdleRoomCodes(DateTimeOffset now, TimeSpan emptyGrace, TimeSpan idleLimit)
    {
        List<string> removedCodes = new List<string>();

        foreach (KeyValuePair<string, GameRoom> pair in _rooms)
        {
            GameRoom room = pair.Value;
            bool shouldRemove = false;

            lock (room.SyncRoot)
            {
                bool empty = true;
                foreach (RoomPlayer player in room.Players)
                {
                    if (player.Connections.Count > 0)
                    {
                        empty = false;
                        break;
                    }
                }

                TimeSpan idle = now - room.LastActivityAt;
                if (empty && idle >= emptyGrace)
                {
                    shouldRemove = true;
                }
                else if (idle >= idleLimit)
                {
                    shouldRemove = true;
                }
            }

            if (shouldRemove && _rooms.TryRemove(pair.Key, out _))
            {
                removedCodes.Add(pair.Key);

                // Also forget any connection mappings that pointed at this room.
                foreach (KeyValuePair<string, RoomConnection> connection in _connections)
                {
                    if (connection.Value.RoomCode == pair.Key)
                    {
                        _connections.TryRemove(connection.Key, out _);
                    }
                }
            }
        }

        return removedCodes;
    }

    private GameRoom RequireRoom(string? code)
    {
        GameRoom? room = FindRoom(code);
        if (room == null)
        {
            throw new GameException(404, "Room not found.");
        }
        return room;
    }

    private static RoomPlayer ResolvePlayer(GameRoom room, string? token)
    {
        if (string.IsNullOrWhiteSpace(token))
        {
            throw new GameException(401, "Missing player token.");
        }

        RoomPlayer? player = room.FindPlayerByToken(token);
        if (player == null)
        {
            throw new GameException(401, "Invalid player token.");
        }
        return player;
    }

    private static string ValidateName(string? name)
    {
        string trimmed = (name ?? string.Empty).Trim();
        if (trimmed.Length < 1 || trimmed.Length > Limits.MaxNameLength)
        {
            throw new GameException(400, "Name must be 1-20 characters.");
        }
        return trimmed;
    }

    private string CreateUniqueCode()
    {
        while (true)
        {
            char[] letters = new char[4];
            for (int i = 0; i < letters.Length; i++)
            {
                int index = RandomNumberGenerator.GetInt32(CodeCharacters.Length);
                letters[i] = CodeCharacters[index];
            }

            string code = new string(letters);
            if (!_rooms.ContainsKey(code))
            {
                return code;
            }
        }
    }
}
