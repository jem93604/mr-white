// The SignalR hub. Clients connect, then call JoinRoom(roomCode, token).
// After that the server pushes StateMessage events to them.

using Microsoft.AspNetCore.SignalR;

namespace MrWhite.Server;

public class GameHub : Hub
{
    private readonly RoomManager _rooms;
    private readonly StatePublisher _publisher;

    public GameHub(RoomManager rooms, StatePublisher publisher)
    {
        _rooms = rooms;
        _publisher = publisher;
    }

    // Returns { ok, error }. A failed join does not attach the connection to anything.
    public async Task<HubJoinResponse> JoinRoom(string roomCode, string token)
    {
        HubConnectionResult result = _rooms.AttachConnection(roomCode, token, Context.ConnectionId);

        if (!result.Ok)
        {
            return new HubJoinResponse { Ok = false, Error = result.Error };
        }

        await _publisher.PublishRoom(result.Room!);
        return new HubJoinResponse { Ok = true, Error = null };
    }

    public override async Task OnDisconnectedAsync(Exception? exception)
    {
        GameRoom? room = _rooms.DetachConnection(Context.ConnectionId);
        if (room != null)
        {
            await _publisher.PublishRoom(room);
        }

        await base.OnDisconnectedAsync(exception);
    }
}
