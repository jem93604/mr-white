// Real SignalR client tests using the test server's in-memory HTTP handler
// and the LongPolling transport (no network ports needed).

using System.Collections.Concurrent;
using System.Text.Json;
using Microsoft.AspNetCore.Http.Connections;
using Microsoft.AspNetCore.SignalR.Client;

namespace MrWhite.Server.Tests;

public class HubTests
{
    private static HubConnection CreateConnection(MrWhiteFactory factory, ConcurrentQueue<JsonElement> messages)
    {
        Uri hubUrl = new Uri(factory.Server.BaseAddress, "hubs/game");

        HubConnection connection = new HubConnectionBuilder()
            .WithUrl(hubUrl, options =>
            {
                options.Transports = HttpTransportType.LongPolling;
                options.HttpMessageHandlerFactory = _ => factory.Server.CreateHandler();
            })
            .Build();

        connection.On<JsonElement>("StateMessage", message => messages.Enqueue(message));
        return connection;
    }

    private static bool IsConnected(JsonElement state, string playerId)
    {
        foreach (JsonElement player in state.GetProperty("players").EnumerateArray())
        {
            if (player.GetProperty("id").GetString() == playerId)
            {
                return player.GetProperty("isConnected").GetBoolean();
            }
        }
        return false;
    }

    private static async Task<JsonElement> WaitForStateAsync(
        ConcurrentQueue<JsonElement> queue, Func<JsonElement, bool> matches)
    {
        DateTime deadline = DateTime.UtcNow.AddSeconds(10);

        while (DateTime.UtcNow < deadline)
        {
            JsonElement candidate;
            while (queue.TryDequeue(out candidate))
            {
                if (matches(candidate))
                {
                    return candidate;
                }
            }
            await Task.Delay(25);
        }

        throw new TimeoutException("Timed out waiting for a matching StateMessage.");
    }

    [Fact]
    public async Task Hub_JoinPushDisconnectReconnectAndInvalidToken()
    {
        using MrWhiteFactory factory = new MrWhiteFactory();
        TestApi api = new TestApi(factory.CreateClient());

        List<TestPlayer> players = await api.CreateGameAsync(4, 1, 0);
        await api.StartAndSeeCardsAsync(players);
        await api.CommandOkAsync(players[0], "open-voting");
        await api.RefreshAllAsync(players);

        TestPlayer host = players[0];
        TestPlayer second = players[1];

        // 1. Host connects and joins; receives a state showing themselves connected.
        ConcurrentQueue<JsonElement> hostMessages = new ConcurrentQueue<JsonElement>();
        HubConnection hostConnection = CreateConnection(factory, hostMessages);
        await hostConnection.StartAsync();

        JsonElement hostJoin = await hostConnection.InvokeAsync<JsonElement>("JoinRoom", host.RoomCode, host.Token);
        Assert.True(hostJoin.GetProperty("ok").GetBoolean());

        JsonElement hostState = await WaitForStateAsync(hostMessages, state => IsConnected(state, host.Id));
        Assert.Equal("voting", hostState.GetProperty("phase").GetString());
        Assert.True(hostState.GetProperty("you").GetProperty("canVote").GetBoolean());

        // 2. Second player connects and joins; both receive the updated state.
        ConcurrentQueue<JsonElement> secondMessages = new ConcurrentQueue<JsonElement>();
        HubConnection secondConnection = CreateConnection(factory, secondMessages);
        await secondConnection.StartAsync();

        JsonElement secondJoin = await secondConnection.InvokeAsync<JsonElement>("JoinRoom", second.RoomCode, second.Token);
        Assert.True(secondJoin.GetProperty("ok").GetBoolean());

        JsonElement hostSeesBoth = await WaitForStateAsync(
            hostMessages, state => IsConnected(state, host.Id) && IsConnected(state, second.Id));
        JsonElement secondSeesBoth = await WaitForStateAsync(
            secondMessages, state => IsConnected(state, host.Id) && IsConnected(state, second.Id));
        Assert.Equal(hostSeesBoth.GetProperty("version").GetInt32(), secondSeesBoth.GetProperty("version").GetInt32());

        // 3. Host disconnects; the second player is told the host is no longer connected.
        await hostConnection.DisposeAsync();
        JsonElement afterDisconnect = await WaitForStateAsync(secondMessages, state => !IsConnected(state, host.Id));
        Assert.False(IsConnected(afterDisconnect, host.Id));
        Assert.True(IsConnected(afterDisconnect, second.Id));

        // 4. Host reconnects with the same token from a new connection and gets full state.
        ConcurrentQueue<JsonElement> reconnectMessages = new ConcurrentQueue<JsonElement>();
        HubConnection reconnect = CreateConnection(factory, reconnectMessages);
        await reconnect.StartAsync();

        JsonElement rejoin = await reconnect.InvokeAsync<JsonElement>("JoinRoom", host.RoomCode, host.Token);
        Assert.True(rejoin.GetProperty("ok").GetBoolean());

        JsonElement fullState = await WaitForStateAsync(reconnectMessages, state => IsConnected(state, host.Id));
        Assert.Equal("voting", fullState.GetProperty("phase").GetString());
        Assert.Equal(4, fullState.GetProperty("players").GetArrayLength());
        int versionBeforeVote = fullState.GetProperty("version").GetInt32();

        // The reconnected player can still act: vote over REST and get the push.
        HttpResponseMessage vote = await api.PostCommandAsync(host, "vote", new { targetId = second.Id });
        Assert.True(vote.IsSuccessStatusCode);

        JsonElement afterVote = await WaitForStateAsync(
            reconnectMessages, state => state.GetProperty("you").GetProperty("hasVoted").GetBoolean());
        Assert.True(afterVote.GetProperty("version").GetInt32() > versionBeforeVote);
        Assert.Equal(second.Id, afterVote.GetProperty("you").GetProperty("votedFor").GetString());

        // 5. An invalid token returns ok=false and an error message.
        ConcurrentQueue<JsonElement> badMessages = new ConcurrentQueue<JsonElement>();
        HubConnection badConnection = CreateConnection(factory, badMessages);
        await badConnection.StartAsync();

        JsonElement badJoin = await badConnection.InvokeAsync<JsonElement>("JoinRoom", host.RoomCode, "bad-token");
        Assert.False(badJoin.GetProperty("ok").GetBoolean());
        Assert.Equal("Invalid player token.", badJoin.GetProperty("error").GetString());

        JsonElement badRoomJoin = await badConnection.InvokeAsync<JsonElement>("JoinRoom", "ZZZZ", host.Token);
        Assert.False(badRoomJoin.GetProperty("ok").GetBoolean());
        Assert.Equal("Room not found.", badRoomJoin.GetProperty("error").GetString());

        await badConnection.DisposeAsync();
        await secondConnection.DisposeAsync();
        await reconnect.DisposeAsync();
    }
}
