// Supabase REST implementation using built-in HttpClient (no extra NuGet packages).
// Talks directly to PostgREST (/rest/v1/*) and GoTrue (/auth/v1/*).

using System.Net;
using System.Net.Http.Headers;
using System.Text;
using System.Text.Json;
using System.Text.Json.Serialization;

namespace MrWhite.Server;

public class SupabasePersistenceStore : IPersistenceStore
{
    private static readonly JsonSerializerOptions SnakeJson = new JsonSerializerOptions
    {
        PropertyNamingPolicy = JsonNamingPolicy.SnakeCaseLower,
        PropertyNameCaseInsensitive = true,
        DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull,
    };

    private static readonly JsonSerializerOptions SnapshotJson = new JsonSerializerOptions
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        PropertyNameCaseInsensitive = true,
    };

    private readonly HttpClient _http;
    private readonly SupabaseOptions _options;
    private readonly ILogger<SupabasePersistenceStore> _logger;

    public bool IsEnabled
    {
        get { return _options.IsConfigured; }
    }

    public SupabasePersistenceStore(
        HttpClient http,
        SupabaseOptions options,
        ILogger<SupabasePersistenceStore> logger)
    {
        _http = http;
        _options = options;
        _logger = logger;
        _http.Timeout = TimeSpan.FromSeconds(options.RequestTimeoutSeconds);
    }

    // ---- Auth & profiles ---------------------------------------------------

    public async Task<AuthSessionResponse> CreateAnonymousAccountAsync(
        string displayName,
        CancellationToken cancellationToken = default)
    {
        string url = _options.NormalizedUrl + "/auth/v1/signup";
        var body = new
        {
            data = new { display_name = displayName },
        };

        using HttpRequestMessage request = CreateAuthRequest(HttpMethod.Post, url, _options.AuthApiKey, body);
        using HttpResponseMessage response = await SendAsync(request, cancellationToken);
        string text = await response.Content.ReadAsStringAsync(cancellationToken);

        if (!response.IsSuccessStatusCode)
        {
            _logger.LogWarning("Supabase anonymous signup failed: {Status} {Body}", (int)response.StatusCode, Truncate(text));
            throw new GameException(502, "Could not create cloud account. Make sure anonymous sign-ins are enabled in Supabase.");
        }

        GoTrueSessionPayload? session = Deserialize<GoTrueSessionPayload>(text);
        if (session == null || string.IsNullOrWhiteSpace(session.AccessToken) || session.User == null || string.IsNullOrWhiteSpace(session.User.Id))
        {
            throw new GameException(502, "Unexpected auth response from Supabase.");
        }

        ProfileView profile = await UpsertProfileAsync(session.User.Id, displayName, session.User.IsAnonymous, cancellationToken);

        return new AuthSessionResponse
        {
            AccessToken = session.AccessToken,
            RefreshToken = session.RefreshToken ?? string.Empty,
            ExpiresIn = session.ExpiresIn,
            Profile = profile,
        };
    }

    public async Task<AuthSessionResponse> RefreshSessionAsync(
        string refreshToken,
        CancellationToken cancellationToken = default)
    {
        string url = _options.NormalizedUrl + "/auth/v1/token?grant_type=refresh_token";
        var body = new { refresh_token = refreshToken };

        using HttpRequestMessage request = CreateAuthRequest(HttpMethod.Post, url, _options.AuthApiKey, body);
        using HttpResponseMessage response = await SendAsync(request, cancellationToken);
        string text = await response.Content.ReadAsStringAsync(cancellationToken);

        if (response.StatusCode == HttpStatusCode.BadRequest || response.StatusCode == HttpStatusCode.Unauthorized)
        {
            throw new GameException(401, "Cloud session expired. Sign in again.");
        }
        if (!response.IsSuccessStatusCode)
        {
            _logger.LogWarning("Supabase token refresh failed: {Status} {Body}", (int)response.StatusCode, Truncate(text));
            throw new GameException(502, "Could not refresh cloud session.");
        }

        GoTrueSessionPayload? session = Deserialize<GoTrueSessionPayload>(text);
        if (session == null || string.IsNullOrWhiteSpace(session.AccessToken) || session.User == null || string.IsNullOrWhiteSpace(session.User.Id))
        {
            throw new GameException(502, "Unexpected refresh response from Supabase.");
        }

        ProfileView? profile = await FetchProfileByIdAsync(session.User.Id, cancellationToken);
        if (profile == null)
        {
            string fallbackName = ExtractMetadataDisplayName(session.User) ?? "Agent";
            profile = await UpsertProfileAsync(session.User.Id, fallbackName, session.User.IsAnonymous, cancellationToken);
        }

        return new AuthSessionResponse
        {
            AccessToken = session.AccessToken,
            RefreshToken = session.RefreshToken ?? refreshToken,
            ExpiresIn = session.ExpiresIn,
            Profile = profile,
        };
    }

    public async Task<ProfileView?> GetProfileFromTokenAsync(
        string accessToken,
        CancellationToken cancellationToken = default)
    {
        if (string.IsNullOrWhiteSpace(accessToken))
        {
            return null;
        }

        string url = _options.NormalizedUrl + "/auth/v1/user";
        using HttpRequestMessage request = new HttpRequestMessage(HttpMethod.Get, url);
        request.Headers.TryAddWithoutValidation("apikey", _options.AuthApiKey);
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", accessToken.Trim());

        using HttpResponseMessage response = await SendAsync(request, cancellationToken);
        if (response.StatusCode == HttpStatusCode.Unauthorized || response.StatusCode == HttpStatusCode.Forbidden)
        {
            return null;
        }
        if (!response.IsSuccessStatusCode)
        {
            string errText = await response.Content.ReadAsStringAsync(cancellationToken);
            _logger.LogWarning("Supabase user lookup failed: {Status} {Body}", (int)response.StatusCode, Truncate(errText));
            return null;
        }

        string text = await response.Content.ReadAsStringAsync(cancellationToken);
        GoTrueUserPayload? user = Deserialize<GoTrueUserPayload>(text);
        if (user == null || string.IsNullOrWhiteSpace(user.Id))
        {
            return null;
        }

        ProfileView? profile = await FetchProfileByIdAsync(user.Id, cancellationToken);
        if (profile != null)
        {
            return profile;
        }

        return new ProfileView
        {
            Id = user.Id,
            DisplayName = ExtractMetadataDisplayName(user) ?? "Agent",
            IsAnonymous = user.IsAnonymous,
        };
    }

    public async Task<ProfileView> UpdateDisplayNameAsync(
        string accessToken,
        string displayName,
        CancellationToken cancellationToken = default)
    {
        ProfileView? current = await GetProfileFromTokenAsync(accessToken, cancellationToken);
        if (current == null)
        {
            throw new GameException(401, "Invalid or expired cloud session.");
        }

        return await UpsertProfileAsync(current.Id, displayName, current.IsAnonymous, cancellationToken);
    }

    private async Task<ProfileView?> FetchProfileByIdAsync(string accountId, CancellationToken cancellationToken)
    {
        string url = _options.NormalizedUrl
            + "/rest/v1/profiles?id=eq." + Uri.EscapeDataString(accountId)
            + "&select=id,display_name,is_anonymous&limit=1";

        using HttpRequestMessage request = CreateRestRequest(HttpMethod.Get, url);
        using HttpResponseMessage response = await SendAsync(request, cancellationToken);
        if (!response.IsSuccessStatusCode)
        {
            string errText = await response.Content.ReadAsStringAsync(cancellationToken);
            _logger.LogWarning("Supabase profile lookup failed: {Status} {Body}", (int)response.StatusCode, Truncate(errText));
            return null;
        }

        string text = await response.Content.ReadAsStringAsync(cancellationToken);
        List<ProfileRow>? rows = Deserialize<List<ProfileRow>>(text);
        if (rows == null || rows.Count == 0)
        {
            return null;
        }

        return new ProfileView
        {
            Id = rows[0].Id,
            DisplayName = rows[0].DisplayName,
            IsAnonymous = rows[0].IsAnonymous,
        };
    }

    private async Task<ProfileView> UpsertProfileAsync(
        string accountId,
        string displayName,
        bool isAnonymous,
        CancellationToken cancellationToken)
    {
        string url = _options.NormalizedUrl + "/rest/v1/profiles?on_conflict=id";
        ProfileRow row = new ProfileRow
        {
            Id = accountId,
            DisplayName = displayName,
            IsAnonymous = isAnonymous,
            UpdatedAt = DateTimeOffset.UtcNow,
        };

        using HttpRequestMessage request = CreateRestRequest(HttpMethod.Post, url, row);
        request.Headers.TryAddWithoutValidation("Prefer", "resolution=merge-duplicates,return=representation");

        using HttpResponseMessage response = await SendAsync(request, cancellationToken);
        string text = await response.Content.ReadAsStringAsync(cancellationToken);
        if (!response.IsSuccessStatusCode)
        {
            _logger.LogWarning("Supabase profile upsert failed: {Status} {Body}", (int)response.StatusCode, Truncate(text));
            throw new GameException(502, "Could not save profile.");
        }

        List<ProfileRow>? rows = Deserialize<List<ProfileRow>>(text);
        if (rows != null && rows.Count > 0)
        {
            return new ProfileView
            {
                Id = rows[0].Id,
                DisplayName = rows[0].DisplayName,
                IsAnonymous = rows[0].IsAnonymous,
            };
        }

        return new ProfileView
        {
            Id = accountId,
            DisplayName = displayName,
            IsAnonymous = isAnonymous,
        };
    }

    // ---- Leaderboard & match history ---------------------------------------

    public async Task RecordMatchAsync(CompletedMatchRecord match, CancellationToken cancellationToken = default)
    {
        string matchUrl = _options.NormalizedUrl + "/rest/v1/online_matches";
        MatchRow matchRow = new MatchRow
        {
            Id = match.Id,
            RoomCode = match.RoomCode,
            PlayedAt = match.PlayedAt,
            Outcome = match.Outcome,
            Reason = match.Reason,
            CivilianWord = match.CivilianWord,
            UndercoverWord = match.UndercoverWord,
            Category = match.Category,
            PlayerCount = match.PlayerCount,
        };

        using (HttpRequestMessage matchReq = CreateRestRequest(HttpMethod.Post, matchUrl, matchRow))
        {
            matchReq.Headers.TryAddWithoutValidation("Prefer", "return=minimal");
            using HttpResponseMessage matchResp = await SendAsync(matchReq, cancellationToken);
            if (!matchResp.IsSuccessStatusCode)
            {
                string err = await matchResp.Content.ReadAsStringAsync(cancellationToken);
                throw new InvalidOperationException("Failed to insert online_matches row: " + (int)matchResp.StatusCode + " " + Truncate(err));
            }
        }

        if (match.Entries.Count == 0)
        {
            return;
        }

        List<MatchEntryRow> entryRows = new List<MatchEntryRow>();
        foreach (CompletedMatchEntryRecord entry in match.Entries)
        {
            entryRows.Add(new MatchEntryRow
            {
                Id = entry.Id,
                MatchId = match.Id,
                AccountId = string.IsNullOrWhiteSpace(entry.AccountId) ? null : entry.AccountId,
                PlayerName = entry.PlayerName,
                Role = entry.Role,
                Points = entry.Points,
                Won = entry.Won,
            });
        }

        string entriesUrl = _options.NormalizedUrl + "/rest/v1/online_match_entries";
        using HttpRequestMessage entriesReq = CreateRestRequest(HttpMethod.Post, entriesUrl, entryRows);
        entriesReq.Headers.TryAddWithoutValidation("Prefer", "return=minimal");
        using HttpResponseMessage entriesResp = await SendAsync(entriesReq, cancellationToken);
        if (!entriesResp.IsSuccessStatusCode)
        {
            string err = await entriesResp.Content.ReadAsStringAsync(cancellationToken);
            throw new InvalidOperationException("Failed to insert online_match_entries rows: " + (int)entriesResp.StatusCode + " " + Truncate(err));
        }
    }

    public async Task<List<LeaderboardEntryView>> GetLeaderboardAsync(int limit, CancellationToken cancellationToken = default)
    {
        int clamped = Math.Clamp(limit, 1, 200);
        string url = _options.NormalizedUrl
            + "/rest/v1/player_leaderboard?select=*&limit=" + clamped;

        using HttpRequestMessage request = CreateRestRequest(HttpMethod.Get, url);
        using HttpResponseMessage response = await SendAsync(request, cancellationToken);
        string text = await response.Content.ReadAsStringAsync(cancellationToken);

        if (!response.IsSuccessStatusCode)
        {
            _logger.LogWarning("Supabase leaderboard query failed: {Status} {Body}", (int)response.StatusCode, Truncate(text));
            throw new GameException(502, "Could not load global leaderboard.");
        }

        List<LeaderboardRow>? rows = Deserialize<List<LeaderboardRow>>(text);
        List<LeaderboardEntryView> result = new List<LeaderboardEntryView>();
        if (rows == null)
        {
            return result;
        }

        for (int i = 0; i < rows.Count; i++)
        {
            LeaderboardRow row = rows[i];
            result.Add(new LeaderboardEntryView
            {
                Rank = i + 1,
                PlayerKey = row.PlayerKey,
                AccountId = row.AccountId,
                DisplayName = row.DisplayName,
                TotalPoints = row.TotalPoints,
                Wins = row.Wins,
                RoundsPlayed = row.RoundsPlayed,
                CivilianWins = row.CivilianWins,
                UndercoverWins = row.UndercoverWins,
                MrWhiteWins = row.MrWhiteWins,
                LastPlayedAt = row.LastPlayedAt,
            });
        }
        return result;
    }

    public async Task<List<MatchHistoryItemView>> GetRecentMatchesAsync(int limit, CancellationToken cancellationToken = default)
    {
        int clamped = Math.Clamp(limit, 1, 100);
        string url = _options.NormalizedUrl
            + "/rest/v1/online_matches?select=id,room_code,played_at,outcome,reason,civilian_word,undercover_word,category,player_count,"
            + "online_match_entries(account_id,player_name,role,points,won)"
            + "&order=played_at.desc&limit=" + clamped;

        using HttpRequestMessage request = CreateRestRequest(HttpMethod.Get, url);
        using HttpResponseMessage response = await SendAsync(request, cancellationToken);
        string text = await response.Content.ReadAsStringAsync(cancellationToken);

        if (!response.IsSuccessStatusCode)
        {
            _logger.LogWarning("Supabase match history query failed: {Status} {Body}", (int)response.StatusCode, Truncate(text));
            throw new GameException(502, "Could not load online match history.");
        }

        List<MatchWithEntriesRow>? rows = Deserialize<List<MatchWithEntriesRow>>(text);
        List<MatchHistoryItemView> result = new List<MatchHistoryItemView>();
        if (rows == null)
        {
            return result;
        }

        foreach (MatchWithEntriesRow row in rows)
        {
            List<MatchEntryView> entries = new List<MatchEntryView>();
            if (row.OnlineMatchEntries != null)
            {
                foreach (MatchEntryNestedRow entry in row.OnlineMatchEntries)
                {
                    entries.Add(new MatchEntryView
                    {
                        AccountId = entry.AccountId,
                        PlayerName = entry.PlayerName,
                        Role = entry.Role,
                        Points = entry.Points,
                        Won = entry.Won,
                    });
                }
            }

            result.Add(new MatchHistoryItemView
            {
                Id = row.Id,
                RoomCode = row.RoomCode,
                PlayedAt = row.PlayedAt,
                Outcome = row.Outcome,
                Reason = row.Reason,
                CivilianWord = row.CivilianWord,
                UndercoverWord = row.UndercoverWord,
                Category = row.Category,
                PlayerCount = row.PlayerCount,
                Entries = entries,
            });
        }
        return result;
    }

    // ---- Active room snapshots ---------------------------------------------

    public async Task SaveRoomSnapshotAsync(RoomSnapshot snapshot, CancellationToken cancellationToken = default)
    {
        string url = _options.NormalizedUrl + "/rest/v1/active_rooms?on_conflict=code";
        JsonElement stateElement = JsonSerializer.SerializeToElement(snapshot, SnapshotJson);

        ActiveRoomRow row = new ActiveRoomRow
        {
            Code = snapshot.Code,
            Version = snapshot.Version,
            StateJson = stateElement,
            LastActivityAt = snapshot.LastActivityAt,
            UpdatedAt = DateTimeOffset.UtcNow,
        };

        using HttpRequestMessage request = CreateRestRequest(HttpMethod.Post, url, row);
        request.Headers.TryAddWithoutValidation("Prefer", "resolution=merge-duplicates,return=minimal");

        using HttpResponseMessage response = await SendAsync(request, cancellationToken);
        if (!response.IsSuccessStatusCode)
        {
            string err = await response.Content.ReadAsStringAsync(cancellationToken);
            throw new InvalidOperationException("Failed to save room snapshot " + snapshot.Code + ": " + (int)response.StatusCode + " " + Truncate(err));
        }
    }

    public async Task DeleteRoomSnapshotAsync(string roomCode, CancellationToken cancellationToken = default)
    {
        string url = _options.NormalizedUrl + "/rest/v1/active_rooms?code=eq." + Uri.EscapeDataString(roomCode);
        using HttpRequestMessage request = CreateRestRequest(HttpMethod.Delete, url);
        using HttpResponseMessage response = await SendAsync(request, cancellationToken);
        if (!response.IsSuccessStatusCode)
        {
            string err = await response.Content.ReadAsStringAsync(cancellationToken);
            throw new InvalidOperationException("Failed to delete room snapshot " + roomCode + ": " + (int)response.StatusCode + " " + Truncate(err));
        }
    }

    public async Task<List<RoomSnapshot>> LoadAllRoomSnapshotsAsync(CancellationToken cancellationToken = default)
    {
        string url = _options.NormalizedUrl + "/rest/v1/active_rooms?select=code,version,state_json,last_activity_at";
        using HttpRequestMessage request = CreateRestRequest(HttpMethod.Get, url);
        using HttpResponseMessage response = await SendAsync(request, cancellationToken);
        string text = await response.Content.ReadAsStringAsync(cancellationToken);

        if (!response.IsSuccessStatusCode)
        {
            throw new InvalidOperationException("Failed to load room snapshots: " + (int)response.StatusCode + " " + Truncate(text));
        }

        List<ActiveRoomRow>? rows = Deserialize<List<ActiveRoomRow>>(text);
        List<RoomSnapshot> snapshots = new List<RoomSnapshot>();
        if (rows == null)
        {
            return snapshots;
        }

        foreach (ActiveRoomRow row in rows)
        {
            try
            {
                RoomSnapshot? snapshot = row.StateJson.Deserialize<RoomSnapshot>(SnapshotJson);
                if (snapshot != null && !string.IsNullOrWhiteSpace(snapshot.Code))
                {
                    snapshots.Add(snapshot);
                }
            }
            catch (JsonException ex)
            {
                _logger.LogWarning(ex, "Skipping corrupt room snapshot for {Code}.", row.Code);
            }
        }
        return snapshots;
    }

    // ---- Offline pass-and-play cloud backups -------------------------------

    public async Task<OfflineBackupResponse> SaveOfflineBackupAsync(
        string accountId,
        OfflineBackupPayload payload,
        CancellationToken cancellationToken = default)
    {
        string url = _options.NormalizedUrl + "/rest/v1/offline_backups?on_conflict=account_id";
        DateTimeOffset now = DateTimeOffset.UtcNow;

        OfflineBackupRow row = new OfflineBackupRow
        {
            AccountId = accountId,
            SchemaVersion = payload.SchemaVersion > 0 ? payload.SchemaVersion : 1,
            RosterJson = EnsureArrayElement(payload.Players),
            SettingsJson = EnsureObjectElement(payload.Settings),
            RoundsJson = EnsureArrayElement(payload.Rounds),
            UsedWordsJson = EnsureArrayElement(payload.UsedWords),
            UpdatedAt = now,
        };

        using HttpRequestMessage request = CreateRestRequest(HttpMethod.Post, url, row);
        request.Headers.TryAddWithoutValidation("Prefer", "resolution=merge-duplicates,return=representation");

        using HttpResponseMessage response = await SendAsync(request, cancellationToken);
        string text = await response.Content.ReadAsStringAsync(cancellationToken);
        if (!response.IsSuccessStatusCode)
        {
            _logger.LogWarning("Supabase backup upsert failed: {Status} {Body}", (int)response.StatusCode, Truncate(text));
            throw new GameException(502, "Could not save cloud backup.");
        }

        List<OfflineBackupRow>? rows = Deserialize<List<OfflineBackupRow>>(text);
        OfflineBackupRow saved = rows != null && rows.Count > 0 ? rows[0] : row;
        return ToBackupResponse(saved);
    }

    public async Task<OfflineBackupResponse> LoadOfflineBackupAsync(
        string accountId,
        CancellationToken cancellationToken = default)
    {
        string url = _options.NormalizedUrl
            + "/rest/v1/offline_backups?account_id=eq." + Uri.EscapeDataString(accountId)
            + "&select=account_id,schema_version,roster_json,settings_json,rounds_json,used_words_json,updated_at&limit=1";

        using HttpRequestMessage request = CreateRestRequest(HttpMethod.Get, url);
        using HttpResponseMessage response = await SendAsync(request, cancellationToken);
        string text = await response.Content.ReadAsStringAsync(cancellationToken);
        if (!response.IsSuccessStatusCode)
        {
            _logger.LogWarning("Supabase backup fetch failed: {Status} {Body}", (int)response.StatusCode, Truncate(text));
            throw new GameException(502, "Could not load cloud backup.");
        }

        List<OfflineBackupRow>? rows = Deserialize<List<OfflineBackupRow>>(text);
        if (rows == null || rows.Count == 0)
        {
            return new OfflineBackupResponse { Exists = false };
        }

        return ToBackupResponse(rows[0]);
    }

    // ---- Helpers -----------------------------------------------------------

    private HttpRequestMessage CreateRestRequest(HttpMethod method, string url, object? body = null)
    {
        HttpRequestMessage request = new HttpRequestMessage(method, url);
        request.Headers.TryAddWithoutValidation("apikey", _options.ServiceRoleKey);
        request.Headers.Authorization = new AuthenticationHeaderValue("Bearer", _options.ServiceRoleKey);
        if (body != null)
        {
            string json = JsonSerializer.Serialize(body, SnakeJson);
            request.Content = new StringContent(json, Encoding.UTF8, "application/json");
        }
        return request;
    }

    private static HttpRequestMessage CreateAuthRequest(HttpMethod method, string url, string apiKey, object? body = null)
    {
        HttpRequestMessage request = new HttpRequestMessage(method, url);
        request.Headers.TryAddWithoutValidation("apikey", apiKey);
        if (body != null)
        {
            string json = JsonSerializer.Serialize(body, SnakeJson);
            request.Content = new StringContent(json, Encoding.UTF8, "application/json");
        }
        return request;
    }

    private async Task<HttpResponseMessage> SendAsync(HttpRequestMessage request, CancellationToken cancellationToken)
    {
        try
        {
            return await _http.SendAsync(request, cancellationToken);
        }
        catch (TaskCanceledException ex) when (!cancellationToken.IsCancellationRequested)
        {
            _logger.LogWarning(ex, "Supabase request timed out: {Method} {Url}", request.Method, request.RequestUri);
            throw new GameException(504, "Cloud service timed out. Please try again.");
        }
        catch (HttpRequestException ex)
        {
            _logger.LogWarning(ex, "Supabase request failed: {Method} {Url}", request.Method, request.RequestUri);
            throw new GameException(502, "Could not reach cloud service.");
        }
    }

    private static T? Deserialize<T>(string text)
    {
        if (string.IsNullOrWhiteSpace(text))
        {
            return default;
        }
        return JsonSerializer.Deserialize<T>(text, SnakeJson);
    }

    private static OfflineBackupResponse ToBackupResponse(OfflineBackupRow row)
    {
        return new OfflineBackupResponse
        {
            Exists = true,
            SchemaVersion = row.SchemaVersion,
            Players = row.RosterJson,
            Settings = row.SettingsJson,
            Rounds = row.RoundsJson,
            UsedWords = row.UsedWordsJson,
            UpdatedAt = row.UpdatedAt,
        };
    }

    private static JsonElement EnsureArrayElement(JsonElement value)
    {
        if (value.ValueKind == JsonValueKind.Array)
        {
            return value;
        }
        return JsonSerializer.SerializeToElement(Array.Empty<object>());
    }

    private static JsonElement EnsureObjectElement(JsonElement value)
    {
        if (value.ValueKind == JsonValueKind.Object)
        {
            return value;
        }
        return JsonSerializer.SerializeToElement(new { });
    }

    private static string? ExtractMetadataDisplayName(GoTrueUserPayload user)
    {
        if (user.UserMetadata.HasValue && user.UserMetadata.Value.ValueKind == JsonValueKind.Object)
        {
            if (user.UserMetadata.Value.TryGetProperty("display_name", out JsonElement prop)
                && prop.ValueKind == JsonValueKind.String)
            {
                string? value = prop.GetString()?.Trim();
                if (!string.IsNullOrWhiteSpace(value))
                {
                    return value;
                }
            }
        }
        return null;
    }

    private static string Truncate(string value)
    {
        if (value.Length <= 240)
        {
            return value;
        }
        return value.Substring(0, 240) + "...";
    }

    // ---- Admin word catalog ------------------------------------------------

    public async Task<List<ManagedWordPair>> LoadWordCatalogAsync(CancellationToken cancellationToken = default)
    {
        string url = _options.NormalizedUrl + "/rest/v1/word_pairs?select=id,category,word_a,word_b,is_builtin,is_active,pack_id,created_at,updated_at&order=created_at.asc&limit=5000";
        using HttpRequestMessage request = CreateRestRequest(HttpMethod.Get, url);
        using HttpResponseMessage response = await SendAsync(request, cancellationToken);
        string text = await response.Content.ReadAsStringAsync(cancellationToken);

        if (!response.IsSuccessStatusCode)
        {
            _logger.LogWarning("Supabase word catalog read failed: {Status} {Body}", (int)response.StatusCode, Truncate(text));
            throw new GameException(502, "Could not load word catalog from Supabase.");
        }

        List<WordPairRow> rows = Deserialize<List<WordPairRow>>(text) ?? new List<WordPairRow>();
        return rows.Select(ToManagedWordPair).ToList();
    }

    public async Task UpsertWordPairAsync(ManagedWordPair pair, CancellationToken cancellationToken = default)
    {
        await UpsertWordPairsBulkAsync(new List<ManagedWordPair> { pair }, cancellationToken);
    }

    public async Task UpsertWordPairsBulkAsync(List<ManagedWordPair> pairs, CancellationToken cancellationToken = default)
    {
        if (pairs.Count == 0)
        {
            return;
        }

        string url = _options.NormalizedUrl + "/rest/v1/word_pairs?on_conflict=id";
        List<WordPairRow> rows = pairs.Select(ToWordPairRow).ToList();

        using HttpRequestMessage request = CreateRestRequest(HttpMethod.Post, url, rows);
        request.Headers.TryAddWithoutValidation("Prefer", "resolution=merge-duplicates,return=minimal");

        using HttpResponseMessage response = await SendAsync(request, cancellationToken);
        if (!response.IsSuccessStatusCode)
        {
            string text = await response.Content.ReadAsStringAsync(cancellationToken);
            _logger.LogWarning("Supabase word upsert failed: {Status} {Body}", (int)response.StatusCode, Truncate(text));
            throw new GameException(502, "Could not save word pairs to Supabase.");
        }
    }

    public async Task DeleteWordPairAsync(string id, CancellationToken cancellationToken = default)
    {
        string url = _options.NormalizedUrl + "/rest/v1/word_pairs?id=eq." + Uri.EscapeDataString(id);
        using HttpRequestMessage request = CreateRestRequest(HttpMethod.Delete, url);
        request.Headers.TryAddWithoutValidation("Prefer", "return=minimal");

        using HttpResponseMessage response = await SendAsync(request, cancellationToken);
        if (!response.IsSuccessStatusCode)
        {
            string text = await response.Content.ReadAsStringAsync(cancellationToken);
            _logger.LogWarning("Supabase word delete failed: {Status} {Body}", (int)response.StatusCode, Truncate(text));
            throw new GameException(502, "Could not delete word pair from Supabase.");
        }
    }

    private static ManagedWordPair ToManagedWordPair(WordPairRow row)
    {
        return new ManagedWordPair
        {
            Id = row.Id,
            Category = row.Category,
            A = row.WordA,
            B = row.WordB,
            IsBuiltin = row.IsBuiltin,
            IsActive = row.IsActive,
            PackId = row.PackId,
            CreatedAt = row.CreatedAt,
            UpdatedAt = row.UpdatedAt,
        };
    }

    private static WordPairRow ToWordPairRow(ManagedWordPair pair)
    {
        return new WordPairRow
        {
            Id = pair.Id,
            Category = pair.Category,
            WordA = pair.A,
            WordB = pair.B,
            IsBuiltin = pair.IsBuiltin,
            IsActive = pair.IsActive,
            PackId = pair.PackId,
            CreatedAt = pair.CreatedAt,
            UpdatedAt = pair.UpdatedAt,
        };
    }

    // ---- Phase 2: Themes & festival special packs --------------------------

    public async Task<List<ThemeDefinition>> LoadThemesAsync(CancellationToken cancellationToken = default)
    {
        string url = _options.NormalizedUrl + "/rest/v1/themes?select=id,name,slug,description,mode,tokens_json,particle_style,banner_text,accent_emoji,is_builtin,is_active,priority,starts_at,ends_at,created_at,updated_at&order=priority.desc&limit=200";
        using HttpRequestMessage request = CreateRestRequest(HttpMethod.Get, url);
        using HttpResponseMessage response = await SendAsync(request, cancellationToken);
        string text = await response.Content.ReadAsStringAsync(cancellationToken);

        if (!response.IsSuccessStatusCode)
        {
            _logger.LogWarning("Supabase themes read failed: {Status} {Body}", (int)response.StatusCode, Truncate(text));
            throw new GameException(502, "Could not load themes from Supabase.");
        }

        List<ThemeRow> rows = Deserialize<List<ThemeRow>>(text) ?? new List<ThemeRow>();
        return rows.Select(ToThemeDefinition).ToList();
    }

    public async Task UpsertThemeAsync(ThemeDefinition theme, CancellationToken cancellationToken = default)
    {
        string url = _options.NormalizedUrl + "/rest/v1/themes?on_conflict=id";
        ThemeRow row = ToThemeRow(theme);
        using HttpRequestMessage request = CreateRestRequest(HttpMethod.Post, url, new[] { row });
        request.Headers.TryAddWithoutValidation("Prefer", "resolution=merge-duplicates,return=minimal");
        using HttpResponseMessage response = await SendAsync(request, cancellationToken);
        if (!response.IsSuccessStatusCode)
        {
            string text = await response.Content.ReadAsStringAsync(cancellationToken);
            _logger.LogWarning("Supabase theme upsert failed: {Status} {Body}", (int)response.StatusCode, Truncate(text));
            throw new GameException(502, "Could not save theme to Supabase.");
        }
    }

    public async Task DeleteThemeAsync(string id, CancellationToken cancellationToken = default)
    {
        string url = _options.NormalizedUrl + "/rest/v1/themes?id=eq." + Uri.EscapeDataString(id);
        using HttpRequestMessage request = CreateRestRequest(HttpMethod.Delete, url);
        request.Headers.TryAddWithoutValidation("Prefer", "return=minimal");
        using HttpResponseMessage response = await SendAsync(request, cancellationToken);
        if (!response.IsSuccessStatusCode)
        {
            string text = await response.Content.ReadAsStringAsync(cancellationToken);
            _logger.LogWarning("Supabase theme delete failed: {Status} {Body}", (int)response.StatusCode, Truncate(text));
            throw new GameException(502, "Could not delete theme from Supabase.");
        }
    }

    public async Task<List<SpecialPack>> LoadSpecialPacksAsync(CancellationToken cancellationToken = default)
    {
        string url = _options.NormalizedUrl + "/rest/v1/special_packs?select=id,title,slug,category,badge_label,description,emoji,accent_color,theme_id,is_builtin,is_active,is_featured,starts_at,ends_at,created_at,updated_at&order=is_featured.desc&limit=200";
        using HttpRequestMessage request = CreateRestRequest(HttpMethod.Get, url);
        using HttpResponseMessage response = await SendAsync(request, cancellationToken);
        string text = await response.Content.ReadAsStringAsync(cancellationToken);

        if (!response.IsSuccessStatusCode)
        {
            _logger.LogWarning("Supabase special packs read failed: {Status} {Body}", (int)response.StatusCode, Truncate(text));
            throw new GameException(502, "Could not load special packs from Supabase.");
        }

        List<SpecialPackRow> rows = Deserialize<List<SpecialPackRow>>(text) ?? new List<SpecialPackRow>();
        return rows.Select(ToSpecialPack).ToList();
    }

    public async Task UpsertSpecialPackAsync(SpecialPack pack, CancellationToken cancellationToken = default)
    {
        string url = _options.NormalizedUrl + "/rest/v1/special_packs?on_conflict=id";
        SpecialPackRow row = ToSpecialPackRow(pack);
        using HttpRequestMessage request = CreateRestRequest(HttpMethod.Post, url, new[] { row });
        request.Headers.TryAddWithoutValidation("Prefer", "resolution=merge-duplicates,return=minimal");
        using HttpResponseMessage response = await SendAsync(request, cancellationToken);
        if (!response.IsSuccessStatusCode)
        {
            string text = await response.Content.ReadAsStringAsync(cancellationToken);
            _logger.LogWarning("Supabase special pack upsert failed: {Status} {Body}", (int)response.StatusCode, Truncate(text));
            throw new GameException(502, "Could not save special pack to Supabase.");
        }
    }

    public async Task DeleteSpecialPackAsync(string id, CancellationToken cancellationToken = default)
    {
        string url = _options.NormalizedUrl + "/rest/v1/special_packs?id=eq." + Uri.EscapeDataString(id);
        using HttpRequestMessage request = CreateRestRequest(HttpMethod.Delete, url);
        request.Headers.TryAddWithoutValidation("Prefer", "return=minimal");
        using HttpResponseMessage response = await SendAsync(request, cancellationToken);
        if (!response.IsSuccessStatusCode)
        {
            string text = await response.Content.ReadAsStringAsync(cancellationToken);
            _logger.LogWarning("Supabase special pack delete failed: {Status} {Body}", (int)response.StatusCode, Truncate(text));
            throw new GameException(502, "Could not delete special pack from Supabase.");
        }
    }

    private static ThemeDefinition ToThemeDefinition(ThemeRow row)
    {
        ThemeTokens tokens = new ThemeTokens();
        if (row.TokensJson.ValueKind == JsonValueKind.Object)
        {
            ThemeTokens? parsed = JsonSerializer.Deserialize<ThemeTokens>(row.TokensJson.GetRawText(), SnapshotJson);
            if (parsed != null) tokens = parsed;
        }
        return new ThemeDefinition
        {
            Id = row.Id,
            Name = row.Name,
            Slug = row.Slug,
            Description = row.Description,
            Mode = row.Mode,
            Tokens = tokens,
            ParticleStyle = row.ParticleStyle,
            BannerText = row.BannerText,
            AccentEmoji = row.AccentEmoji,
            IsBuiltin = row.IsBuiltin,
            IsActive = row.IsActive,
            Priority = row.Priority,
            StartsAt = row.StartsAt,
            EndsAt = row.EndsAt,
            CreatedAt = row.CreatedAt,
            UpdatedAt = row.UpdatedAt,
        };
    }

    private static ThemeRow ToThemeRow(ThemeDefinition theme)
    {
        return new ThemeRow
        {
            Id = theme.Id,
            Name = theme.Name,
            Slug = theme.Slug,
            Description = theme.Description,
            Mode = theme.Mode,
            TokensJson = JsonSerializer.SerializeToElement(theme.Tokens, SnapshotJson),
            ParticleStyle = theme.ParticleStyle,
            BannerText = theme.BannerText,
            AccentEmoji = theme.AccentEmoji,
            IsBuiltin = theme.IsBuiltin,
            IsActive = theme.IsActive,
            Priority = theme.Priority,
            StartsAt = theme.StartsAt,
            EndsAt = theme.EndsAt,
            CreatedAt = theme.CreatedAt,
            UpdatedAt = theme.UpdatedAt,
        };
    }

    private static SpecialPack ToSpecialPack(SpecialPackRow row)
    {
        return new SpecialPack
        {
            Id = row.Id,
            Title = row.Title,
            Slug = row.Slug,
            Category = row.Category,
            BadgeLabel = row.BadgeLabel,
            Description = row.Description,
            Emoji = row.Emoji,
            AccentColor = row.AccentColor,
            ThemeId = row.ThemeId,
            IsBuiltin = row.IsBuiltin,
            IsActive = row.IsActive,
            IsFeatured = row.IsFeatured,
            StartsAt = row.StartsAt,
            EndsAt = row.EndsAt,
            CreatedAt = row.CreatedAt,
            UpdatedAt = row.UpdatedAt,
        };
    }

    private static SpecialPackRow ToSpecialPackRow(SpecialPack pack)
    {
        return new SpecialPackRow
        {
            Id = pack.Id,
            Title = pack.Title,
            Slug = pack.Slug,
            Category = pack.Category,
            BadgeLabel = pack.BadgeLabel,
            Description = pack.Description,
            Emoji = pack.Emoji,
            AccentColor = pack.AccentColor,
            ThemeId = pack.ThemeId,
            IsBuiltin = pack.IsBuiltin,
            IsActive = pack.IsActive,
            IsFeatured = pack.IsFeatured,
            StartsAt = pack.StartsAt,
            EndsAt = pack.EndsAt,
            CreatedAt = pack.CreatedAt,
            UpdatedAt = pack.UpdatedAt,
        };
    }

    // ---- PostgREST / GoTrue wire models ------------------------------------

    private class GoTrueSessionPayload
    {
        public string? AccessToken { get; set; }
        public string? RefreshToken { get; set; }
        public int ExpiresIn { get; set; }
        public GoTrueUserPayload? User { get; set; }
    }

    private class GoTrueUserPayload
    {
        public string Id { get; set; } = string.Empty;
        public bool IsAnonymous { get; set; }
        public JsonElement? UserMetadata { get; set; }
    }

    private class ProfileRow
    {
        public string Id { get; set; } = string.Empty;
        public string DisplayName { get; set; } = string.Empty;
        public bool IsAnonymous { get; set; }
        public DateTimeOffset? UpdatedAt { get; set; }
    }

    private class MatchRow
    {
        public string Id { get; set; } = string.Empty;
        public string RoomCode { get; set; } = string.Empty;
        public DateTimeOffset PlayedAt { get; set; }
        public string Outcome { get; set; } = string.Empty;
        public string Reason { get; set; } = string.Empty;
        public string CivilianWord { get; set; } = string.Empty;
        public string UndercoverWord { get; set; } = string.Empty;
        public string Category { get; set; } = string.Empty;
        public int PlayerCount { get; set; }
    }

    private class MatchEntryRow
    {
        public string Id { get; set; } = string.Empty;
        public string MatchId { get; set; } = string.Empty;
        public string? AccountId { get; set; }
        public string PlayerName { get; set; } = string.Empty;
        public string Role { get; set; } = string.Empty;
        public int Points { get; set; }
        public bool Won { get; set; }
    }

    private class MatchEntryNestedRow
    {
        public string? AccountId { get; set; }
        public string PlayerName { get; set; } = string.Empty;
        public string Role { get; set; } = string.Empty;
        public int Points { get; set; }
        public bool Won { get; set; }
    }

    private class MatchWithEntriesRow : MatchRow
    {
        public List<MatchEntryNestedRow>? OnlineMatchEntries { get; set; }
    }

    private class LeaderboardRow
    {
        public string PlayerKey { get; set; } = string.Empty;
        public string? AccountId { get; set; }
        public string DisplayName { get; set; } = string.Empty;
        public int TotalPoints { get; set; }
        public int Wins { get; set; }
        public int RoundsPlayed { get; set; }
        public int CivilianWins { get; set; }
        public int UndercoverWins { get; set; }
        public int MrWhiteWins { get; set; }
        public DateTimeOffset? LastPlayedAt { get; set; }
    }

    private class ActiveRoomRow
    {
        public string Code { get; set; } = string.Empty;
        public int Version { get; set; }
        public JsonElement StateJson { get; set; }
        public DateTimeOffset LastActivityAt { get; set; }
        public DateTimeOffset? UpdatedAt { get; set; }
    }

    private class OfflineBackupRow
    {
        public string AccountId { get; set; } = string.Empty;
        public int SchemaVersion { get; set; }
        public JsonElement RosterJson { get; set; }
        public JsonElement SettingsJson { get; set; }
        public JsonElement RoundsJson { get; set; }
        public JsonElement UsedWordsJson { get; set; }
        public DateTimeOffset UpdatedAt { get; set; }
    }

    private class WordPairRow
    {
        public string Id { get; set; } = string.Empty;
        public string Category { get; set; } = string.Empty;
        public string WordA { get; set; } = string.Empty;
        public string WordB { get; set; } = string.Empty;
        public bool IsBuiltin { get; set; }
        public bool IsActive { get; set; } = true;
        public string? PackId { get; set; }
        public DateTimeOffset CreatedAt { get; set; }
        public DateTimeOffset UpdatedAt { get; set; }
    }

    private class ThemeRow
    {
        public string Id { get; set; } = string.Empty;
        public string Name { get; set; } = string.Empty;
        public string Slug { get; set; } = string.Empty;
        public string Description { get; set; } = string.Empty;
        public string Mode { get; set; } = "standard";
        public JsonElement TokensJson { get; set; }
        public string ParticleStyle { get; set; } = "none";
        public string BannerText { get; set; } = string.Empty;
        public string AccentEmoji { get; set; } = string.Empty;
        public bool IsBuiltin { get; set; }
        public bool IsActive { get; set; }
        public int Priority { get; set; }
        public DateTimeOffset? StartsAt { get; set; }
        public DateTimeOffset? EndsAt { get; set; }
        public DateTimeOffset CreatedAt { get; set; }
        public DateTimeOffset UpdatedAt { get; set; }
    }

    private class SpecialPackRow
    {
        public string Id { get; set; } = string.Empty;
        public string Title { get; set; } = string.Empty;
        public string Slug { get; set; } = string.Empty;
        public string Category { get; set; } = string.Empty;
        public string BadgeLabel { get; set; } = "Special";
        public string Description { get; set; } = string.Empty;
        public string Emoji { get; set; } = string.Empty;
        public string AccentColor { get; set; } = "#ffc93c";
        public string? ThemeId { get; set; }
        public bool IsBuiltin { get; set; }
        public bool IsActive { get; set; } = true;
        public bool IsFeatured { get; set; }
        public DateTimeOffset? StartsAt { get; set; }
        public DateTimeOffset? EndsAt { get; set; }
        public DateTimeOffset CreatedAt { get; set; }
        public DateTimeOffset UpdatedAt { get; set; }
    }
}
