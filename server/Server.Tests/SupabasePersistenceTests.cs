// Tests for Supabase persistence: options loading, snapshot round-trip, completed match
// emission, SupabasePersistenceStore HTTP contract, RoomRestoreService, and API endpoints.

using System.Net;
using System.Net.Http.Headers;
using System.Net.Http.Json;
using System.Text;
using System.Text.Json;
using System.Text.Json.Nodes;
using Microsoft.AspNetCore.Hosting;
using Microsoft.AspNetCore.TestHost;
using Microsoft.Extensions.Configuration;
using Microsoft.Extensions.DependencyInjection;
using Microsoft.Extensions.DependencyInjection.Extensions;
using Microsoft.Extensions.Logging.Abstractions;
using MrWhite.GameCore;

namespace MrWhite.Server.Tests;

public class SupabasePersistenceTests
{
    [Fact]
    public void SupabaseOptions_ReadsConfigAndNormalizesUrl()
    {
        IConfiguration config = new ConfigurationBuilder()
            .AddInMemoryCollection(new Dictionary<string, string?>
            {
                ["Supabase:Enabled"] = "true",
                ["Supabase:Url"] = "https://example.supabase.co///",
                ["Supabase:ServiceRoleKey"] = "srv-key",
                ["Supabase:AnonKey"] = "",
            })
            .Build();

        SupabaseOptions options = SupabaseOptions.LoadFrom(config);
        Assert.True(options.IsConfigured);
        Assert.Equal("https://example.supabase.co", options.NormalizedUrl);
        Assert.Equal("srv-key", options.AuthApiKey);
    }

    [Fact]
    public void RoomSnapshot_RoundTripsFullGameStateAndAccountIds()
    {
        Random random = new Random(42);
        Settings settings = new Settings
        {
            PlayerCount = 4,
            UndercoverCount = 1,
            MrWhiteCount = 0,
            Category = Limits.AllCategory,
        };
        GameRoom room = new GameRoom("ABCD", settings, random, DateTimeOffset.UtcNow);
        RoomPlayer p1 = room.AddPlayer("Alice", true, "acct-1");
        room.HostPlayerId = p1.Id;
        RoomPlayer p2 = room.AddPlayer("Bob", false, "acct-2");
        RoomPlayer p3 = room.AddPlayer("Cara", false);
        RoomPlayer p4 = room.AddPlayer("Dan", false);
        room.Start(p1);
        room.MarkCardSeen(p1);
        room.MarkCardSeen(p2);
        room.MarkCardSeen(p3);
        room.MarkCardSeen(p4);
        room.OpenVoting(p1);
        room.Vote(p1, p2.Id);

        RoomSnapshot snapshot = room.ToSnapshot();
        string json = JsonSerializer.Serialize(snapshot);
        RoomSnapshot decoded = JsonSerializer.Deserialize<RoomSnapshot>(json)!;
        GameRoom restored = GameRoom.FromSnapshot(decoded, new Random(99));

        Assert.Equal(room.Code, restored.Code);
        Assert.Equal(room.Phase, restored.Phase);
        Assert.Equal(room.Version, restored.Version);
        Assert.Equal(room.RoundNumber, restored.RoundNumber);
        Assert.Equal(room.HostPlayerId, restored.HostPlayerId);
        Assert.Equal(room.Deal!.CivilianWord, restored.Deal!.CivilianWord);
        Assert.Equal(room.Votes[p1.Id], restored.Votes[p1.Id]);
        Assert.Equal("acct-1", restored.FindPlayerById(p1.Id)!.AccountId);
        Assert.Equal("acct-2", restored.FindPlayerById(p2.Id)!.AccountId);
        Assert.Equal(p1.Token, restored.FindPlayerById(p1.Id)!.Token);
        Assert.Empty(restored.FindPlayerById(p1.Id)!.Connections);
    }

    [Fact]
    public async Task TakeCompletedMatch_EmitsOnceWithPlayerAccountsAndPoints()
    {
        using MrWhiteFactory factory = new MrWhiteFactory();
        FakePersistenceStore fake = new FakePersistenceStore();
        using var configuredFactory = factory.WithWebHostBuilder(builder =>
        {
            builder.ConfigureTestServices(services =>
            {
                services.RemoveAll<IPersistenceStore>();
                services.AddSingleton<IPersistenceStore>(fake);
            });
        });

        HttpClient http = configuredFactory.CreateClient();
        http.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", "tok-alice");
        TestApi api = new TestApi(http);

        List<TestPlayer> players = await api.CreateGameAsync(3, 1, 0);
        await api.StartAndSeeCardsAsync(players);
        await api.CommandOkAsync(players[0], "open-voting");

        TestPlayer undercover = TestAssert.FindByRole(players, "undercover");
        await api.VoteAllAliveAsync(players, undercover.Id);
        await api.CommandOkAsync(players[0], "continue");

        Assert.Single(fake.RecordedMatches);
        CompletedMatchRecord match = fake.RecordedMatches[0];
        Assert.Equal("civilians", match.Outcome);
        Assert.Equal(3, match.PlayerCount);
        Assert.Equal(3, match.Entries.Count);
        Assert.Contains(match.Entries, entry => entry.AccountId == "acct-alice");
        Assert.True(fake.Snapshots.ContainsKey(players[0].RoomCode));
    }

    [Fact]
    public async Task UnconfiguredServer_ReturnsDisabledStatusAndFriendly503()
    {
        using MrWhiteFactory factory = new MrWhiteFactory(new Dictionary<string, string?>
        {
            ["Supabase:Enabled"] = "false",
        });
        TestApi api = new TestApi(factory.CreateClient());

        (HttpResponseMessage statusResp, JsonNode? statusBody) = await api.SendAsync(HttpMethod.Get, "/api/persistence/status");
        Assert.Equal(HttpStatusCode.OK, statusResp.StatusCode);
        Assert.False(TestJson.Bool(statusBody, "enabled"));

        (HttpResponseMessage lbResp, JsonNode? lbBody) = await api.SendAsync(HttpMethod.Get, "/api/leaderboard");
        Assert.Equal(HttpStatusCode.OK, lbResp.StatusCode);
        Assert.False(TestJson.Bool(lbBody, "enabled"));
        Assert.Empty(TestJson.Array(lbBody, "entries")!);

        (HttpResponseMessage matchResp, JsonNode? matchBody) = await api.SendAsync(HttpMethod.Get, "/api/matches");
        Assert.Equal(HttpStatusCode.OK, matchResp.StatusCode);
        Assert.False(TestJson.Bool(matchBody, "enabled"));
        Assert.Empty(TestJson.Array(matchBody, "matches")!);

        (HttpResponseMessage authResp, _) = await api.SendAsync(HttpMethod.Post, "/api/auth/anonymous", new { displayName = "Alice" });
        await TestAssert.ErrorAsync(authResp, 503, "Cloud persistence is not configured on this server.");

        (HttpResponseMessage backupResp, _) = await api.SendAsync(HttpMethod.Get, "/api/backup");
        await TestAssert.ErrorAsync(backupResp, 503, "Cloud persistence is not configured on this server.");
    }

    [Fact]
    public async Task ConfiguredEndpoints_AuthLeaderboardMatchesAndBackupWork()
    {
        FakePersistenceStore fake = new FakePersistenceStore();
        fake.Leaderboard.Add(new LeaderboardEntryView
        {
            Rank = 1,
            PlayerKey = "acct-alice",
            AccountId = "acct-alice",
            DisplayName = "Alice",
            TotalPoints = 14,
            Wins = 3,
            RoundsPlayed = 4,
            CivilianWins = 2,
            UndercoverWins = 1,
        });

        using MrWhiteFactory factory = new MrWhiteFactory();
        using var configuredFactory = factory.WithWebHostBuilder(builder =>
        {
            builder.ConfigureTestServices(services =>
            {
                services.RemoveAll<IPersistenceStore>();
                services.AddSingleton<IPersistenceStore>(fake);
            });
        });

        HttpClient http = configuredFactory.CreateClient();
        TestApi api = new TestApi(http);

        (HttpResponseMessage authResp, JsonNode? authBody) = await api.SendAsync(
            HttpMethod.Post, "/api/auth/anonymous", new { displayName = "Alice" });
        Assert.Equal(HttpStatusCode.OK, authResp.StatusCode);
        Assert.Equal("tok-alice", TestJson.Text(authBody, "accessToken"));
        Assert.Equal("Alice", TestJson.Text(authBody, "profile", "displayName"));

        (HttpResponseMessage lbResp, JsonNode? lbBody) = await api.SendAsync(HttpMethod.Get, "/api/leaderboard?limit=10");
        Assert.Equal(HttpStatusCode.OK, lbResp.StatusCode);
        Assert.True(TestJson.Bool(lbBody, "enabled"));
        Assert.Equal("Alice", TestJson.Array(lbBody, "entries")![0]!["displayName"]!.GetValue<string>());

        http.DefaultRequestHeaders.Authorization = new AuthenticationHeaderValue("Bearer", "tok-alice");
        (HttpResponseMessage putResp, JsonNode? putBody) = await api.SendAsync(
            HttpMethod.Put,
            "/api/backup",
            new
            {
                schemaVersion = 1,
                players = new[] { new { id = "p1", name = "Alice" } },
                settings = new { playerCount = 6, undercoverCount = 1, mrWhiteCount = 1, category = "All" },
                rounds = Array.Empty<object>(),
                usedWords = new[] { "cat:dog" },
            });
        Assert.Equal(HttpStatusCode.OK, putResp.StatusCode);
        Assert.True(TestJson.Bool(putBody, "exists"));

        (HttpResponseMessage getResp, JsonNode? getBody) = await api.SendAsync(HttpMethod.Get, "/api/backup");
        Assert.Equal(HttpStatusCode.OK, getResp.StatusCode);
        Assert.True(TestJson.Bool(getBody, "exists"));
        Assert.Equal("Alice", TestJson.Array(getBody, "players")![0]!["name"]!.GetValue<string>());
    }

    [Fact]
    public async Task SupabasePersistenceStore_SendsExpectedPostgRestAndGoTrueRequests()
    {
        List<(HttpMethod Method, string PathAndQuery, string? Prefer, string Body)> calls = new List<(HttpMethod, string, string?, string)>();
        FakeHttpHandler handler = new FakeHttpHandler(async (req, _) =>
        {
            string body = req.Content == null ? string.Empty : await req.Content.ReadAsStringAsync();
            string? prefer = req.Headers.Contains("Prefer") ? string.Join(",", req.Headers.GetValues("Prefer")) : null;
            calls.Add((req.Method, req.RequestUri!.PathAndQuery, prefer, body));

            Assert.True(req.Headers.Contains("apikey"));

            if (req.RequestUri.AbsolutePath == "/auth/v1/signup")
            {
                return JsonResponse("""{"access_token":"at-1","refresh_token":"rt-1","expires_in":3600,"user":{"id":"u-1","is_anonymous":true}}""");
            }
            if (req.RequestUri.AbsolutePath == "/rest/v1/profiles")
            {
                return JsonResponse("""[{"id":"u-1","display_name":"Agent X","is_anonymous":true}]""");
            }
            if (req.RequestUri.AbsolutePath == "/rest/v1/player_leaderboard")
            {
                return JsonResponse("""[{"player_key":"u-1","account_id":"u-1","display_name":"Agent X","total_points":10,"wins":2,"rounds_played":3,"civilian_wins":1,"undercover_wins":1,"mrwhite_wins":0}]""");
            }
            if (req.RequestUri.AbsolutePath == "/rest/v1/online_matches" && req.Method == HttpMethod.Get)
            {
                return JsonResponse("""[{"id":"m-1","room_code":"W7WC","played_at":"2026-12-20T10:00:00Z","outcome":"civilians","reason":"specials-eliminated","civilian_word":"Cat","undercover_word":"Dog","category":"Animals","player_count":4,"online_match_entries":[{"account_id":"u-1","player_name":"Agent X","role":"civilian","points":2,"won":true}]}]""");
            }
            return new HttpResponseMessage(HttpStatusCode.Created) { Content = new StringContent(string.Empty) };
        });

        SupabaseOptions options = new SupabaseOptions
        {
            Enabled = true,
            Url = "https://proj.supabase.co",
            ServiceRoleKey = "service-key",
            AnonKey = "anon-key",
        };
        SupabasePersistenceStore store = new SupabasePersistenceStore(
            new HttpClient(handler), options, NullLogger<SupabasePersistenceStore>.Instance);

        AuthSessionResponse session = await store.CreateAnonymousAccountAsync("Agent X");
        Assert.Equal("at-1", session.AccessToken);
        Assert.Equal("u-1", session.Profile.Id);
        Assert.Equal("Agent X", session.Profile.DisplayName);

        List<LeaderboardEntryView> lb = await store.GetLeaderboardAsync(25);
        Assert.Single(lb);
        Assert.Equal(1, lb[0].Rank);
        Assert.Equal(10, lb[0].TotalPoints);

        List<MatchHistoryItemView> matches = await store.GetRecentMatchesAsync(10);
        Assert.Single(matches);
        Assert.Equal("W7WC", matches[0].RoomCode);
        Assert.Single(matches[0].Entries);

        await store.RecordMatchAsync(new CompletedMatchRecord
        {
            Id = "m-2",
            RoomCode = "ABCD",
            Outcome = "mrwhite",
            Reason = "mrwhite-guess",
            CivilianWord = "Sun",
            UndercoverWord = "Moon",
            Category = "Nature",
            PlayerCount = 3,
            Entries = new List<CompletedMatchEntryRecord>
            {
                new CompletedMatchEntryRecord { Id = "e-1", AccountId = "u-1", PlayerName = "Agent X", Role = "mrwhite", Points = 6, Won = true },
            },
        });

        Assert.Contains(calls, call => call.Method == HttpMethod.Post && call.PathAndQuery == "/rest/v1/online_matches");
        Assert.Contains(calls, call => call.Method == HttpMethod.Post && call.PathAndQuery == "/rest/v1/online_match_entries");
    }

    [Fact]
    public async Task RoomRestoreService_RestoresActiveAndDropsExpiredSnapshots()
    {
        FakePersistenceStore fake = new FakePersistenceStore();
        GameRoom active = new GameRoom("LIVE", Defaults.CreateSettings(), new Random(1), DateTimeOffset.UtcNow);
        active.HostPlayerId = active.AddPlayer("Host", true).Id;
        GameRoom expired = new GameRoom("OLD1", Defaults.CreateSettings(), new Random(2), DateTimeOffset.UtcNow.AddHours(-5));
        expired.HostPlayerId = expired.AddPlayer("Old", true).Id;

        fake.Snapshots["LIVE"] = active.ToSnapshot();
        fake.Snapshots["OLD1"] = expired.ToSnapshot();

        RoomManager rooms = new RoomManager();
        var options = Microsoft.Extensions.Options.Options.Create(new RoomCleanupOptions { IdleRoomMinutes = 60 });
        RoomRestoreService service = new RoomRestoreService(fake, rooms, options, NullLogger<RoomRestoreService>.Instance);

        await service.StartAsync(CancellationToken.None);

        Assert.NotNull(rooms.FindRoom("LIVE"));
        Assert.Null(rooms.FindRoom("OLD1"));
        Assert.False(fake.Snapshots.ContainsKey("OLD1"));
    }

    [Fact]
    public async Task Leave_PersistsHostMigrationAndDeletesSnapshotWhenRoomEmpty()
    {
        FakePersistenceStore fake = new FakePersistenceStore();
        using MrWhiteFactory factory = new MrWhiteFactory();
        using var configuredFactory = factory.WithWebHostBuilder(builder =>
        {
            builder.ConfigureTestServices(services =>
            {
                services.RemoveAll<IPersistenceStore>();
                services.AddSingleton<IPersistenceStore>(fake);
            });
        });

        TestApi api = new TestApi(configuredFactory.CreateClient());
        TestPlayer host = await api.CreateRoomAsync("Host");
        TestPlayer guest = await api.JoinAsync(host.RoomCode, "Guest");
        Assert.True(fake.Snapshots.ContainsKey(host.RoomCode));

        // Host leaves: snapshot persists with migrated host.
        HttpResponseMessage hostLeave = await api.PostCommandAsync(host, "leave");
        Assert.Equal(HttpStatusCode.OK, hostLeave.StatusCode);
        Assert.True(fake.Snapshots.ContainsKey(host.RoomCode));
        RoomSnapshot afterHostLeft = fake.Snapshots[host.RoomCode];
        Assert.Equal(guest.Id, afterHostLeft.HostPlayerId);
        Assert.Single(afterHostLeft.Players);

        // Last player leaves: snapshot is deleted immediately.
        HttpResponseMessage guestLeave = await api.PostCommandAsync(guest, "leave");
        Assert.Equal(HttpStatusCode.OK, guestLeave.StatusCode);
        Assert.False(fake.Snapshots.ContainsKey(host.RoomCode));
    }

    [Fact]
    public async Task MidGameKick_EndingGame_RecordsMatchWithoutKickedPlayer()
    {
        FakePersistenceStore fake = new FakePersistenceStore();
        using MrWhiteFactory factory = new MrWhiteFactory();
        using var configuredFactory = factory.WithWebHostBuilder(builder =>
        {
            builder.ConfigureTestServices(services =>
            {
                services.RemoveAll<IPersistenceStore>();
                services.AddSingleton<IPersistenceStore>(fake);
            });
        });

        TestApi api = new TestApi(configuredFactory.CreateClient());
        List<TestPlayer> players = await api.CreateGameAsync(3, 1, 0);
        await api.StartAndSeeCardsAsync(players);

        // Make sure the host is a civilian (otherwise test skips host self-kick case cleanly).
        TestPlayer undercover = TestAssert.FindByRole(players, "undercover");
        TestPlayer actor = players[0].Id == undercover.Id ? TestAssert.FindOther(players, undercover) : players[0];
        if (actor.Id != players[0].Id)
        {
            // Host is undercover; have host leave so a civilian becomes host, ending the game immediately.
            HttpResponseMessage leaveResp = await api.PostCommandAsync(players[0], "leave");
            Assert.Equal(HttpStatusCode.OK, leaveResp.StatusCode);
        }
        else
        {
            HttpResponseMessage kickResp = await api.PostCommandAsync(players[0], "kick", new { targetId = undercover.Id });
            Assert.Equal(HttpStatusCode.OK, kickResp.StatusCode);
        }

        Assert.Single(fake.RecordedMatches);
        CompletedMatchRecord match = fake.RecordedMatches[0];
        Assert.Equal("civilians", match.Outcome);
        Assert.Equal(2, match.PlayerCount);
        Assert.Equal(2, match.Entries.Count);
        Assert.DoesNotContain(match.Entries, entry => entry.Role == "undercover");
        Assert.Equal(Phases.Results, fake.Snapshots[players[0].RoomCode].Phase);
    }

    private static HttpResponseMessage JsonResponse(string json)
    {
        return new HttpResponseMessage(HttpStatusCode.OK)
        {
            Content = new StringContent(json, Encoding.UTF8, "application/json"),
        };
    }

    private class FakeHttpHandler : HttpMessageHandler
    {
        private readonly Func<HttpRequestMessage, CancellationToken, Task<HttpResponseMessage>> _handler;

        public FakeHttpHandler(Func<HttpRequestMessage, CancellationToken, Task<HttpResponseMessage>> handler)
        {
            _handler = handler;
        }

        protected override Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
        {
            return _handler(request, cancellationToken);
        }
    }

    private class FakePersistenceStore : IPersistenceStore
    {
        public bool IsEnabled => true;
        public List<CompletedMatchRecord> RecordedMatches { get; } = new List<CompletedMatchRecord>();
        public List<LeaderboardEntryView> Leaderboard { get; } = new List<LeaderboardEntryView>();
        public List<MatchHistoryItemView> Matches { get; } = new List<MatchHistoryItemView>();
        public Dictionary<string, RoomSnapshot> Snapshots { get; } = new Dictionary<string, RoomSnapshot>();
        public Dictionary<string, OfflineBackupResponse> Backups { get; } = new Dictionary<string, OfflineBackupResponse>();

        public Task<AuthSessionResponse> CreateAnonymousAccountAsync(string displayName, CancellationToken cancellationToken = default)
        {
            return Task.FromResult(new AuthSessionResponse
            {
                AccessToken = "tok-alice",
                RefreshToken = "ref-alice",
                ExpiresIn = 3600,
                Profile = new ProfileView { Id = "acct-alice", DisplayName = displayName, IsAnonymous = true },
            });
        }

        public Task<AuthSessionResponse> RefreshSessionAsync(string refreshToken, CancellationToken cancellationToken = default)
        {
            return CreateAnonymousAccountAsync("Alice", cancellationToken);
        }

        public Task<ProfileView?> GetProfileFromTokenAsync(string accessToken, CancellationToken cancellationToken = default)
        {
            if (accessToken == "tok-alice")
            {
                return Task.FromResult<ProfileView?>(new ProfileView { Id = "acct-alice", DisplayName = "Alice", IsAnonymous = true });
            }
            return Task.FromResult<ProfileView?>(null);
        }

        public Task<ProfileView> UpdateDisplayNameAsync(string accessToken, string displayName, CancellationToken cancellationToken = default)
        {
            return Task.FromResult(new ProfileView { Id = "acct-alice", DisplayName = displayName, IsAnonymous = true });
        }

        public Task RecordMatchAsync(CompletedMatchRecord match, CancellationToken cancellationToken = default)
        {
            RecordedMatches.Add(match);
            return Task.CompletedTask;
        }

        public Task<List<LeaderboardEntryView>> GetLeaderboardAsync(int limit, CancellationToken cancellationToken = default)
        {
            return Task.FromResult(new List<LeaderboardEntryView>(Leaderboard));
        }

        public Task<List<MatchHistoryItemView>> GetRecentMatchesAsync(int limit, CancellationToken cancellationToken = default)
        {
            return Task.FromResult(new List<MatchHistoryItemView>(Matches));
        }

        public Task SaveRoomSnapshotAsync(RoomSnapshot snapshot, CancellationToken cancellationToken = default)
        {
            Snapshots[snapshot.Code] = snapshot;
            return Task.CompletedTask;
        }

        public Task DeleteRoomSnapshotAsync(string roomCode, CancellationToken cancellationToken = default)
        {
            Snapshots.Remove(roomCode);
            return Task.CompletedTask;
        }

        public Task<List<RoomSnapshot>> LoadAllRoomSnapshotsAsync(CancellationToken cancellationToken = default)
        {
            return Task.FromResult(Snapshots.Values.ToList());
        }

        public Task<OfflineBackupResponse> SaveOfflineBackupAsync(string accountId, OfflineBackupPayload payload, CancellationToken cancellationToken = default)
        {
            OfflineBackupResponse response = new OfflineBackupResponse
            {
                Exists = true,
                SchemaVersion = payload.SchemaVersion,
                Players = payload.Players,
                Settings = payload.Settings,
                Rounds = payload.Rounds,
                UsedWords = payload.UsedWords,
                UpdatedAt = DateTimeOffset.UtcNow,
            };
            Backups[accountId] = response;
            return Task.FromResult(response);
        }

        public Task<OfflineBackupResponse> LoadOfflineBackupAsync(string accountId, CancellationToken cancellationToken = default)
        {
            if (Backups.TryGetValue(accountId, out OfflineBackupResponse? backup))
            {
                return Task.FromResult(backup);
            }
            return Task.FromResult(new OfflineBackupResponse { Exists = false });
        }

        public Dictionary<string, ManagedWordPair> WordPairs { get; } = new Dictionary<string, ManagedWordPair>(StringComparer.OrdinalIgnoreCase);

        public Task<List<ManagedWordPair>> LoadWordCatalogAsync(CancellationToken cancellationToken = default)
        {
            return Task.FromResult(WordPairs.Values.Select(w => w.Clone()).ToList());
        }

        public Task UpsertWordPairAsync(ManagedWordPair pair, CancellationToken cancellationToken = default)
        {
            WordPairs[pair.Id] = pair.Clone();
            return Task.CompletedTask;
        }

        public Task UpsertWordPairsBulkAsync(List<ManagedWordPair> pairs, CancellationToken cancellationToken = default)
        {
            foreach (ManagedWordPair pair in pairs)
            {
                WordPairs[pair.Id] = pair.Clone();
            }
            return Task.CompletedTask;
        }

        public Task DeleteWordPairAsync(string id, CancellationToken cancellationToken = default)
        {
            WordPairs.Remove(id);
            return Task.CompletedTask;
        }

        public Dictionary<string, ThemeDefinition> Themes { get; } = new Dictionary<string, ThemeDefinition>(StringComparer.OrdinalIgnoreCase);
        public Dictionary<string, SpecialPack> Specials { get; } = new Dictionary<string, SpecialPack>(StringComparer.OrdinalIgnoreCase);

        public Task<List<ThemeDefinition>> LoadThemesAsync(CancellationToken cancellationToken = default)
        {
            return Task.FromResult(Themes.Values.Select(t => t.Clone()).ToList());
        }

        public Task UpsertThemeAsync(ThemeDefinition theme, CancellationToken cancellationToken = default)
        {
            Themes[theme.Id] = theme.Clone();
            return Task.CompletedTask;
        }

        public Task DeleteThemeAsync(string id, CancellationToken cancellationToken = default)
        {
            Themes.Remove(id);
            return Task.CompletedTask;
        }

        public Task<List<SpecialPack>> LoadSpecialPacksAsync(CancellationToken cancellationToken = default)
        {
            return Task.FromResult(Specials.Values.Select(s => s.Clone()).ToList());
        }

        public Task UpsertSpecialPackAsync(SpecialPack pack, CancellationToken cancellationToken = default)
        {
            Specials[pack.Id] = pack.Clone();
            return Task.CompletedTask;
        }

        public Task DeleteSpecialPackAsync(string id, CancellationToken cancellationToken = default)
        {
            Specials.Remove(id);
            return Task.CompletedTask;
        }
    }
}
