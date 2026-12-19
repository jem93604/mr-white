// Unit tests for the idle-room cleanup logic with fixed clock times.

using MrWhite.Server;

namespace MrWhite.Server.Tests;

public class CleanupTests
{
    [Fact]
    public void RemoveIdleRooms_KeepsActiveAndRemovesExpiredRooms()
    {
        RoomManager rooms = new RoomManager(42);
        DateTimeOffset now = new DateTimeOffset(2026, 12, 17, 12, 0, 0, TimeSpan.Zero);

        // Empty but still inside the 10-minute grace period: keep.
        RoomJoinResult fresh = rooms.CreateRoom("Fresh", null);
        fresh.Room.LastActivityAt = now.AddMinutes(-5);

        // Empty and past the grace period: remove.
        RoomJoinResult oldEmpty = rooms.CreateRoom("OldEmpty", null);
        oldEmpty.Room.LastActivityAt = now.AddMinutes(-11);

        // Someone is connected, but the room has been idle past 60 minutes: remove.
        RoomJoinResult idleOccupied = rooms.CreateRoom("IdleOccupied", null);
        idleOccupied.Room.Players[0].Connections.Add("connection-1");
        idleOccupied.Room.LastActivityAt = now.AddMinutes(-61);

        // Someone is connected and the room is recently active: keep.
        RoomJoinResult activeOccupied = rooms.CreateRoom("ActiveOccupied", null);
        activeOccupied.Room.Players[0].Connections.Add("connection-2");
        activeOccupied.Room.LastActivityAt = now.AddMinutes(-30);

        // Empty and touched just now: keep.
        RoomJoinResult touched = rooms.CreateRoom("Touched", null);
        touched.Room.LastActivityAt = now.AddSeconds(-1);

        int removed = rooms.RemoveIdleRooms(now, TimeSpan.FromMinutes(10), TimeSpan.FromMinutes(60));

        Assert.Equal(2, removed);
        Assert.Null(rooms.FindRoom(oldEmpty.Room.Code));
        Assert.Null(rooms.FindRoom(idleOccupied.Room.Code));
        Assert.NotNull(rooms.FindRoom(fresh.Room.Code));
        Assert.NotNull(rooms.FindRoom(activeOccupied.Room.Code));
        Assert.NotNull(rooms.FindRoom(touched.Room.Code));

        // Room codes are looked up case-insensitively.
        Assert.NotNull(rooms.FindRoom(fresh.Room.Code.ToLowerInvariant()));
    }

    [Fact]
    public void RemoveIdleRooms_RemovesConnectionMappings()
    {
        RoomManager rooms = new RoomManager(7);
        DateTimeOffset now = new DateTimeOffset(2026, 12, 17, 12, 0, 0, TimeSpan.Zero);

        RoomJoinResult result = rooms.CreateRoom("Host", null);
        HubConnectionResult attached = rooms.AttachConnection(result.Room.Code, result.Player.Token, "conn-1");
        Assert.True(attached.Ok);

        // Make the room look old enough for the idle limit.
        result.Room.LastActivityAt = now.AddMinutes(-120);

        int removed = rooms.RemoveIdleRooms(now, TimeSpan.FromMinutes(10), TimeSpan.FromMinutes(60));
        Assert.Equal(1, removed);

        // Detaching the old connection must be harmless now.
        GameRoom? detached = rooms.DetachConnection("conn-1");
        Assert.Null(detached);
    }
}
