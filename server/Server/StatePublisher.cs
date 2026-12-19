// Sends fresh personalized snapshots to every connected player in a room.
// Views are built while holding the room lock; network sends happen outside it.

using Microsoft.AspNetCore.SignalR;

namespace MrWhite.Server;

public class StatePublisher
{
    private readonly IHubContext<GameHub> _hub;
    private readonly ILogger<StatePublisher> _logger;

    public StatePublisher(IHubContext<GameHub> hub, ILogger<StatePublisher> logger)
    {
        _hub = hub;
        _logger = logger;
    }

    public async Task PublishRoom(GameRoom room)
    {
        List<StateMessage> messages = new List<StateMessage>();

        lock (room.SyncRoot)
        {
            foreach (RoomPlayer player in room.Players)
            {
                if (player.Connections.Count == 0)
                {
                    continue;
                }

                PlayerView view = room.BuildView(player);
                foreach (string connectionId in player.Connections)
                {
                    messages.Add(new StateMessage(connectionId, view));
                }
            }
        }

        foreach (StateMessage message in messages)
        {
            try
            {
                await _hub.Clients.Client(message.ConnectionId).SendAsync("StateMessage", message.View);
            }
            catch (Exception exception)
            {
                // One dead socket must not stop the other players from getting their state.
                _logger.LogWarning(exception, "Could not send state to connection {ConnectionId}.", message.ConnectionId);
            }
        }
    }

    public async Task NotifyKicked(IEnumerable<string> connectionIds, string message)
    {
        foreach (string connectionId in connectionIds)
        {
            try
            {
                await _hub.Clients.Client(connectionId).SendAsync("Kicked", new { message });
            }
            catch (Exception exception)
            {
                // One dead socket must not stop other evicted tabs from being notified.
                _logger.LogWarning(exception, "Could not send kicked notice to connection {ConnectionId}.", connectionId);
            }
        }
    }

    // A tiny pair of values so we can build all states before sending any.
    private class StateMessage
    {
        public string ConnectionId { get; }
        public PlayerView View { get; }

        public StateMessage(string connectionId, PlayerView view)
        {
            ConnectionId = connectionId;
            View = view;
        }
    }
}
