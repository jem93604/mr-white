using System.Text.Json.Nodes;
using MrWhite.GameCore;
using MrWhite.Server;

namespace MrWhite.Server.Tests;

public class MrWhiteHintsTests
{
    [Fact]
    public async Task HintsDisabled_NobodyReceivesHintOrHintCategory()
    {
        using MrWhiteFactory factory = new MrWhiteFactory();
        TestApi api = new TestApi(factory.CreateClient());

        TestPlayer host = await api.CreateRoomAsync(
            "Host",
            new { playerCount = 5, undercoverCount = 1, mrWhiteCount = 1, category = "All", mrWhiteHints = false });
        TestPlayer p2 = await api.JoinAsync(host.RoomCode, "P2");
        TestPlayer p3 = await api.JoinAsync(host.RoomCode, "P3");
        TestPlayer p4 = await api.JoinAsync(host.RoomCode, "P4");
        TestPlayer p5 = await api.JoinAsync(host.RoomCode, "P5");

        await api.CommandOkAsync(host, "start");

        foreach (TestPlayer player in new[] { host, p2, p3, p4, p5 })
        {
            JsonNode state = await api.GetStateAsync(player);
            Assert.False(TestJson.Bool(state, "settings", "mrWhiteHints"));
            Assert.Null(TestJson.Text(state, "you", "hint"));
            Assert.Null(TestJson.Text(state, "you", "hintCategory"));
        }
    }

    [Fact]
    public async Task HintsEnabled_OnlyMrWhiteReceivesHintAndCategory()
    {
        using MrWhiteFactory factory = new MrWhiteFactory();
        TestApi api = new TestApi(factory.CreateClient());

        TestPlayer host = await api.CreateRoomAsync(
            "Host",
            new { playerCount = 5, undercoverCount = 1, mrWhiteCount = 1, category = "All", mrWhiteHints = true });
        TestPlayer p2 = await api.JoinAsync(host.RoomCode, "P2");
        TestPlayer p3 = await api.JoinAsync(host.RoomCode, "P3");
        TestPlayer p4 = await api.JoinAsync(host.RoomCode, "P4");
        TestPlayer p5 = await api.JoinAsync(host.RoomCode, "P5");

        await api.CommandOkAsync(host, "start");

        int mrWhiteCount = 0;
        int undercoverCount = 0;
        int civilianCount = 0;
        string? mrWhiteHint = null;
        List<string> otherRawJson = new List<string>();

        foreach (TestPlayer player in new[] { host, p2, p3, p4, p5 })
        {
            JsonNode state = await api.GetStateAsync(player);
            Assert.True(TestJson.Bool(state, "settings", "mrWhiteHints"));
            string? role = TestJson.Text(state, "you", "role");

            if (role == "mrwhite")
            {
                mrWhiteCount++;
                mrWhiteHint = TestJson.Text(state, "you", "hint");
                string? hintCategory = TestJson.Text(state, "you", "hintCategory");
                Assert.False(string.IsNullOrWhiteSpace(mrWhiteHint));
                Assert.False(string.IsNullOrWhiteSpace(hintCategory));
                Assert.Contains(hintCategory!, Words.Categories);
                Assert.Null(TestJson.Text(state, "you", "word"));
            }
            else
            {
                if (role == "undercover")
                {
                    undercoverCount++;
                }
                else if (role == "civilian")
                {
                    civilianCount++;
                }
                Assert.Null(TestJson.Text(state, "you", "hint"));
                Assert.Null(TestJson.Text(state, "you", "hintCategory"));
                otherRawJson.Add(state.ToJsonString());
            }
        }

        Assert.Equal(1, mrWhiteCount);
        Assert.Equal(1, undercoverCount);
        Assert.Equal(3, civilianCount);
        Assert.NotNull(mrWhiteHint);
        foreach (string raw in otherRawJson)
        {
            Assert.DoesNotContain(mrWhiteHint!, raw, StringComparison.OrdinalIgnoreCase);
        }
    }

    [Fact]
    public void SnapshotRoundTrip_PreservesMrWhiteHintsAndDealHint()
    {
        Settings settings = Defaults.CreateSettings();
        settings.PlayerCount = 5;
        settings.UndercoverCount = 1;
        settings.MrWhiteCount = 1;
        settings.MrWhiteHints = true;

        GameRoom room = new GameRoom("HINT", settings, new Random(42), DateTimeOffset.UtcNow);
        RoomPlayer host = room.AddPlayer("Host", true);
        room.HostPlayerId = host.Id;
        room.AddPlayer("P2", false);
        room.AddPlayer("P3", false);
        room.AddPlayer("P4", false);
        room.AddPlayer("P5", false);

        room.Start(host);
        Assert.NotNull(room.Deal);
        Assert.False(string.IsNullOrWhiteSpace(room.Deal!.Hint));

        RoomSnapshot snapshot = room.ToSnapshot();
        GameRoom restored = GameRoom.FromSnapshot(snapshot, new Random(42));

        Assert.True(restored.Settings.MrWhiteHints);
        Assert.NotNull(restored.Deal);
        Assert.Equal(room.Deal.Hint, restored.Deal!.Hint);

        foreach (RoomPlayer player in restored.Players)
        {
            Role? role = DealRules.RoleOf(restored.Deal, player.Id);
            PlayerView view = restored.BuildView(player);
            if (role == Role.MrWhite)
            {
                Assert.Equal(room.Deal.Hint, view.You.Hint);
                Assert.Equal(room.Deal.Category, view.You.HintCategory);
            }
            else
            {
                Assert.Null(view.You.Hint);
                Assert.Null(view.You.HintCategory);
            }
        }
    }
}
