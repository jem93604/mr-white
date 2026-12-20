// Direct PostgreSQL implementation of IPersistenceStore using Npgsql.
// Used in local Development mode so the server talks straight to local `psql`
// (same schema as Supabase migrations) without needing hosted Supabase credentials.

using System.Text.Json;
using System.Text.Json.Serialization;
using Npgsql;
using NpgsqlTypes;

namespace MrWhite.Server;

public class PostgresPersistenceStore : IPersistenceStore, IDisposable
{
    private static readonly JsonSerializerOptions JsonOpts = new JsonSerializerOptions
    {
        PropertyNamingPolicy = JsonNamingPolicy.CamelCase,
        PropertyNameCaseInsensitive = true,
        DefaultIgnoreCondition = JsonIgnoreCondition.WhenWritingNull,
    };

    private readonly NpgsqlDataSource _dataSource;
    private readonly ILogger<PostgresPersistenceStore> _logger;

    public bool IsEnabled { get; }

    public PostgresPersistenceStore(PostgresOptions options, ILogger<PostgresPersistenceStore> logger)
    {
        _logger = logger;
        IsEnabled = options.IsConfigured;
        _dataSource = NpgsqlDataSource.Create(options.ConnectionString);
    }

    public void Dispose()
    {
        _dataSource.Dispose();
    }

    // ---- Auth & profiles (lightweight local dev profiles) ------------------

    public async Task<AuthSessionResponse> CreateAnonymousAccountAsync(string displayName, CancellationToken cancellationToken = default)
    {
        Guid userId = Guid.NewGuid();
        string token = "local-dev:" + userId.ToString("D");

        await using NpgsqlConnection conn = await _dataSource.OpenConnectionAsync(cancellationToken);
        await using NpgsqlCommand userCmd = new NpgsqlCommand(
            "insert into auth.users (id, is_anonymous) values (@id, true) on conflict (id) do nothing;",
            conn);
        userCmd.Parameters.AddWithValue("id", userId);
        await userCmd.ExecuteNonQueryAsync(cancellationToken);

        await using NpgsqlCommand profCmd = new NpgsqlCommand(
            """
            insert into public.profiles (id, display_name, is_anonymous, updated_at)
            values (@id, @name, true, now())
            on conflict (id) do update set display_name = excluded.display_name, updated_at = now();
            """,
            conn);
        profCmd.Parameters.AddWithValue("id", userId);
        profCmd.Parameters.AddWithValue("name", displayName);
        await profCmd.ExecuteNonQueryAsync(cancellationToken);

        return new AuthSessionResponse
        {
            AccessToken = token,
            RefreshToken = token,
            ExpiresIn = 86400 * 30,
            Profile = new ProfileView
            {
                Id = userId.ToString("D"),
                DisplayName = displayName,
                IsAnonymous = true,
            },
        };
    }

    public async Task<AuthSessionResponse> RefreshSessionAsync(string refreshToken, CancellationToken cancellationToken = default)
    {
        ProfileView? profile = await GetProfileFromTokenAsync(refreshToken, cancellationToken);
        if (profile == null)
        {
            throw new GameException(401, "Local dev session expired or invalid.");
        }
        return new AuthSessionResponse
        {
            AccessToken = refreshToken,
            RefreshToken = refreshToken,
            ExpiresIn = 86400 * 30,
            Profile = profile,
        };
    }

    public async Task<ProfileView?> GetProfileFromTokenAsync(string accessToken, CancellationToken cancellationToken = default)
    {
        Guid? userId = ParseLocalToken(accessToken);
        if (!userId.HasValue)
        {
            return null;
        }

        await using NpgsqlConnection conn = await _dataSource.OpenConnectionAsync(cancellationToken);
        await using NpgsqlCommand cmd = new NpgsqlCommand(
            "select id, display_name, is_anonymous from public.profiles where id = @id;",
            conn);
        cmd.Parameters.AddWithValue("id", userId.Value);
        await using NpgsqlDataReader reader = await cmd.ExecuteReaderAsync(cancellationToken);
        if (!await reader.ReadAsync(cancellationToken))
        {
            return null;
        }
        return new ProfileView
        {
            Id = reader.GetGuid(0).ToString("D"),
            DisplayName = reader.GetString(1),
            IsAnonymous = reader.GetBoolean(2),
        };
    }

    public async Task<ProfileView> UpdateDisplayNameAsync(string accessToken, string displayName, CancellationToken cancellationToken = default)
    {
        Guid? userId = ParseLocalToken(accessToken);
        if (!userId.HasValue)
        {
            throw new GameException(401, "Invalid or expired cloud session.");
        }

        await using NpgsqlConnection conn = await _dataSource.OpenConnectionAsync(cancellationToken);
        await using NpgsqlCommand cmd = new NpgsqlCommand(
            "update public.profiles set display_name = @name, updated_at = now() where id = @id returning id, display_name, is_anonymous;",
            conn);
        cmd.Parameters.AddWithValue("id", userId.Value);
        cmd.Parameters.AddWithValue("name", displayName);
        await using NpgsqlDataReader reader = await cmd.ExecuteReaderAsync(cancellationToken);
        if (!await reader.ReadAsync(cancellationToken))
        {
            throw new GameException(401, "Invalid or expired cloud session.");
        }
        return new ProfileView
        {
            Id = reader.GetGuid(0).ToString("D"),
            DisplayName = reader.GetString(1),
            IsAnonymous = reader.GetBoolean(2),
        };
    }

    // ---- Global leaderboard & completed match history ----------------------

    public async Task RecordMatchAsync(CompletedMatchRecord match, CancellationToken cancellationToken = default)
    {
        Guid matchId = Guid.TryParse(match.Id, out Guid parsed) ? parsed : Guid.NewGuid();
        await using NpgsqlConnection conn = await _dataSource.OpenConnectionAsync(cancellationToken);
        await using NpgsqlTransaction tx = await conn.BeginTransactionAsync(cancellationToken);

        await using (NpgsqlCommand mCmd = new NpgsqlCommand(
            """
            insert into public.online_matches
              (id, room_code, played_at, outcome, reason, civilian_word, undercover_word, category, player_count)
            values
              (@id, @room_code, @played_at, @outcome, @reason, @civilian_word, @undercover_word, @category, @player_count)
            on conflict (id) do nothing;
            """, conn, tx))
        {
            mCmd.Parameters.AddWithValue("id", matchId);
            mCmd.Parameters.AddWithValue("room_code", match.RoomCode);
            mCmd.Parameters.AddWithValue("played_at", match.PlayedAt);
            mCmd.Parameters.AddWithValue("outcome", match.Outcome);
            mCmd.Parameters.AddWithValue("reason", match.Reason);
            mCmd.Parameters.AddWithValue("civilian_word", match.CivilianWord);
            mCmd.Parameters.AddWithValue("undercover_word", match.UndercoverWord);
            mCmd.Parameters.AddWithValue("category", match.Category);
            mCmd.Parameters.AddWithValue("player_count", match.PlayerCount);
            await mCmd.ExecuteNonQueryAsync(cancellationToken);
        }

        foreach (CompletedMatchEntryRecord entry in match.Entries)
        {
            await using NpgsqlCommand eCmd = new NpgsqlCommand(
                """
                insert into public.online_match_entries
                  (id, match_id, account_id, player_name, role, points, won)
                values
                  (@id, @match_id, @account_id, @player_name, @role, @points, @won);
                """, conn, tx);
            eCmd.Parameters.AddWithValue("id", Guid.NewGuid());
            eCmd.Parameters.AddWithValue("match_id", matchId);
            eCmd.Parameters.AddWithValue("account_id", ParseOptionalGuid(entry.AccountId));
            eCmd.Parameters.AddWithValue("player_name", entry.PlayerName);
            eCmd.Parameters.AddWithValue("role", entry.Role);
            eCmd.Parameters.AddWithValue("points", entry.Points);
            eCmd.Parameters.AddWithValue("won", entry.Won);
            await eCmd.ExecuteNonQueryAsync(cancellationToken);
        }

        await tx.CommitAsync(cancellationToken);
    }

    public async Task<List<LeaderboardEntryView>> GetLeaderboardAsync(int limit, CancellationToken cancellationToken = default)
    {
        List<LeaderboardEntryView> list = new List<LeaderboardEntryView>();
        await using NpgsqlConnection conn = await _dataSource.OpenConnectionAsync(cancellationToken);
        await using NpgsqlCommand cmd = new NpgsqlCommand(
            """
            select player_key, account_id, display_name, total_points, wins, rounds_played,
                   civilian_wins, undercover_wins, mrwhite_wins, last_played_at
            from public.player_leaderboard
            limit @limit;
            """, conn);
        cmd.Parameters.AddWithValue("limit", limit);
        await using NpgsqlDataReader reader = await cmd.ExecuteReaderAsync(cancellationToken);
        int rank = 1;
        while (await reader.ReadAsync(cancellationToken))
        {
            list.Add(new LeaderboardEntryView
            {
                Rank = rank++,
                PlayerKey = reader.GetString(0),
                AccountId = reader.IsDBNull(1) ? null : reader.GetGuid(1).ToString("D"),
                DisplayName = reader.GetString(2),
                TotalPoints = reader.GetInt32(3),
                Wins = reader.GetInt32(4),
                RoundsPlayed = reader.GetInt32(5),
                CivilianWins = reader.GetInt32(6),
                UndercoverWins = reader.GetInt32(7),
                MrWhiteWins = reader.GetInt32(8),
                LastPlayedAt = reader.IsDBNull(9) ? null : reader.GetFieldValue<DateTimeOffset>(9),
            });
        }
        return list;
    }

    public async Task<List<MatchHistoryItemView>> GetRecentMatchesAsync(int limit, CancellationToken cancellationToken = default)
    {
        Dictionary<string, MatchHistoryItemView> byId = new Dictionary<string, MatchHistoryItemView>();
        List<MatchHistoryItemView> ordered = new List<MatchHistoryItemView>();

        await using NpgsqlConnection conn = await _dataSource.OpenConnectionAsync(cancellationToken);
        await using (NpgsqlCommand mCmd = new NpgsqlCommand(
            """
            select id, room_code, played_at, outcome, reason, civilian_word, undercover_word, category, player_count
            from public.online_matches
            order by played_at desc
            limit @limit;
            """, conn))
        {
            mCmd.Parameters.AddWithValue("limit", limit);
            await using NpgsqlDataReader reader = await mCmd.ExecuteReaderAsync(cancellationToken);
            while (await reader.ReadAsync(cancellationToken))
            {
                MatchHistoryItemView item = new MatchHistoryItemView
                {
                    Id = reader.GetGuid(0).ToString("D"),
                    RoomCode = reader.GetString(1),
                    PlayedAt = reader.GetFieldValue<DateTimeOffset>(2),
                    Outcome = reader.GetString(3),
                    Reason = reader.GetString(4),
                    CivilianWord = reader.GetString(5),
                    UndercoverWord = reader.GetString(6),
                    Category = reader.GetString(7),
                    PlayerCount = reader.GetInt32(8),
                };
                byId[item.Id] = item;
                ordered.Add(item);
            }
        }

        if (ordered.Count == 0)
        {
            return ordered;
        }

        Guid[] ids = ordered.Select(m => Guid.Parse(m.Id)).ToArray();
        await using (NpgsqlCommand eCmd = new NpgsqlCommand(
            """
            select match_id, account_id, player_name, role, points, won
            from public.online_match_entries
            where match_id = any(@ids);
            """, conn))
        {
            eCmd.Parameters.AddWithValue("ids", ids);
            await using NpgsqlDataReader reader = await eCmd.ExecuteReaderAsync(cancellationToken);
            while (await reader.ReadAsync(cancellationToken))
            {
                string mId = reader.GetGuid(0).ToString("D");
                if (byId.TryGetValue(mId, out MatchHistoryItemView? match))
                {
                    match.Entries.Add(new MatchEntryView
                    {
                        AccountId = reader.IsDBNull(1) ? null : reader.GetGuid(1).ToString("D"),
                        PlayerName = reader.GetString(2),
                        Role = reader.GetString(3),
                        Points = reader.GetInt32(4),
                        Won = reader.GetBoolean(5),
                    });
                }
            }
        }

        return ordered;
    }

    // ---- Active room snapshots ---------------------------------------------

    public async Task SaveRoomSnapshotAsync(RoomSnapshot snapshot, CancellationToken cancellationToken = default)
    {
        string json = JsonSerializer.Serialize(snapshot, JsonOpts);
        await using NpgsqlConnection conn = await _dataSource.OpenConnectionAsync(cancellationToken);
        await using NpgsqlCommand cmd = new NpgsqlCommand(
            """
            insert into public.active_rooms (code, version, state_json, last_activity_at, updated_at)
            values (@code, @version, @state_json, @last_activity_at, now())
            on conflict (code) do update set
              version = excluded.version,
              state_json = excluded.state_json,
              last_activity_at = excluded.last_activity_at,
              updated_at = now();
            """, conn);
        cmd.Parameters.AddWithValue("code", snapshot.Code);
        cmd.Parameters.AddWithValue("version", snapshot.Version);
        cmd.Parameters.Add(new NpgsqlParameter("state_json", NpgsqlDbType.Jsonb) { Value = json });
        cmd.Parameters.AddWithValue("last_activity_at", snapshot.LastActivityAt);
        await cmd.ExecuteNonQueryAsync(cancellationToken);
    }

    public async Task DeleteRoomSnapshotAsync(string roomCode, CancellationToken cancellationToken = default)
    {
        await using NpgsqlConnection conn = await _dataSource.OpenConnectionAsync(cancellationToken);
        await using NpgsqlCommand cmd = new NpgsqlCommand("delete from public.active_rooms where code = @code;", conn);
        cmd.Parameters.AddWithValue("code", roomCode);
        await cmd.ExecuteNonQueryAsync(cancellationToken);
    }

    public async Task<List<RoomSnapshot>> LoadAllRoomSnapshotsAsync(CancellationToken cancellationToken = default)
    {
        List<RoomSnapshot> list = new List<RoomSnapshot>();
        await using NpgsqlConnection conn = await _dataSource.OpenConnectionAsync(cancellationToken);
        await using NpgsqlCommand cmd = new NpgsqlCommand("select state_json from public.active_rooms;", conn);
        await using NpgsqlDataReader reader = await cmd.ExecuteReaderAsync(cancellationToken);
        while (await reader.ReadAsync(cancellationToken))
        {
            string raw = reader.GetString(0);
            RoomSnapshot? snap = JsonSerializer.Deserialize<RoomSnapshot>(raw, JsonOpts);
            if (snap != null) list.Add(snap);
        }
        return list;
    }

    // ---- Offline pass-and-play cloud backups -------------------------------

    public async Task<OfflineBackupResponse> SaveOfflineBackupAsync(string accountId, OfflineBackupPayload payload, CancellationToken cancellationToken = default)
    {
        Guid uid = Guid.Parse(accountId);
        await using NpgsqlConnection conn = await _dataSource.OpenConnectionAsync(cancellationToken);
        await using NpgsqlCommand cmd = new NpgsqlCommand(
            """
            insert into public.offline_backups (account_id, schema_version, roster_json, settings_json, rounds_json, used_words_json, updated_at)
            values (@account_id, @schema_version, @roster_json, @settings_json, @rounds_json, @used_words_json, now())
            on conflict (account_id) do update set
              schema_version = excluded.schema_version,
              roster_json = excluded.roster_json,
              settings_json = excluded.settings_json,
              rounds_json = excluded.rounds_json,
              used_words_json = excluded.used_words_json,
              updated_at = now()
            returning updated_at;
            """, conn);
        cmd.Parameters.AddWithValue("account_id", uid);
        cmd.Parameters.AddWithValue("schema_version", payload.SchemaVersion);
        cmd.Parameters.Add(new NpgsqlParameter("roster_json", NpgsqlDbType.Jsonb) { Value = payload.Players.GetRawText() });
        cmd.Parameters.Add(new NpgsqlParameter("settings_json", NpgsqlDbType.Jsonb) { Value = payload.Settings.GetRawText() });
        cmd.Parameters.Add(new NpgsqlParameter("rounds_json", NpgsqlDbType.Jsonb) { Value = payload.Rounds.GetRawText() });
        cmd.Parameters.Add(new NpgsqlParameter("used_words_json", NpgsqlDbType.Jsonb) { Value = payload.UsedWords.GetRawText() });
        DateTimeOffset updatedAt = (DateTimeOffset)(await cmd.ExecuteScalarAsync(cancellationToken) ?? DateTimeOffset.UtcNow);

        return new OfflineBackupResponse
        {
            Exists = true,
            SchemaVersion = payload.SchemaVersion,
            Players = payload.Players,
            Settings = payload.Settings,
            Rounds = payload.Rounds,
            UsedWords = payload.UsedWords,
            UpdatedAt = updatedAt,
        };
    }

    public async Task<OfflineBackupResponse> LoadOfflineBackupAsync(string accountId, CancellationToken cancellationToken = default)
    {
        Guid uid = Guid.Parse(accountId);
        await using NpgsqlConnection conn = await _dataSource.OpenConnectionAsync(cancellationToken);
        await using NpgsqlCommand cmd = new NpgsqlCommand(
            """
            select schema_version, roster_json, settings_json, rounds_json, used_words_json, updated_at
            from public.offline_backups
            where account_id = @account_id;
            """, conn);
        cmd.Parameters.AddWithValue("account_id", uid);
        await using NpgsqlDataReader reader = await cmd.ExecuteReaderAsync(cancellationToken);
        if (!await reader.ReadAsync(cancellationToken))
        {
            return new OfflineBackupResponse { Exists = false };
        }
        return new OfflineBackupResponse
        {
            Exists = true,
            SchemaVersion = reader.GetInt32(0),
            Players = JsonSerializer.Deserialize<JsonElement>(reader.GetString(1)),
            Settings = JsonSerializer.Deserialize<JsonElement>(reader.GetString(2)),
            Rounds = JsonSerializer.Deserialize<JsonElement>(reader.GetString(3)),
            UsedWords = JsonSerializer.Deserialize<JsonElement>(reader.GetString(4)),
            UpdatedAt = reader.GetFieldValue<DateTimeOffset>(5),
        };
    }

    // ---- Admin word catalog ------------------------------------------------

    public async Task<List<ManagedWordPair>> LoadWordCatalogAsync(CancellationToken cancellationToken = default)
    {
        List<ManagedWordPair> list = new List<ManagedWordPair>();
        await using NpgsqlConnection conn = await _dataSource.OpenConnectionAsync(cancellationToken);
        await using NpgsqlCommand cmd = new NpgsqlCommand(
            """
            select id, category, word_a, word_b, is_builtin, is_active, pack_id, created_at, updated_at
            from public.word_pairs
            order by created_at asc;
            """, conn);
        await using NpgsqlDataReader reader = await cmd.ExecuteReaderAsync(cancellationToken);
        while (await reader.ReadAsync(cancellationToken))
        {
            list.Add(new ManagedWordPair
            {
                Id = reader.GetGuid(0).ToString("D"),
                Category = reader.GetString(1),
                A = reader.GetString(2),
                B = reader.GetString(3),
                IsBuiltin = reader.GetBoolean(4),
                IsActive = reader.GetBoolean(5),
                PackId = reader.IsDBNull(6) ? null : reader.GetGuid(6).ToString("D"),
                CreatedAt = reader.GetFieldValue<DateTimeOffset>(7),
                UpdatedAt = reader.GetFieldValue<DateTimeOffset>(8),
            });
        }
        return list;
    }

    public Task UpsertWordPairAsync(ManagedWordPair pair, CancellationToken cancellationToken = default)
    {
        return UpsertWordPairsBulkAsync(new List<ManagedWordPair> { pair }, cancellationToken);
    }

    public async Task UpsertWordPairsBulkAsync(List<ManagedWordPair> pairs, CancellationToken cancellationToken = default)
    {
        if (pairs.Count == 0) return;
        await using NpgsqlConnection conn = await _dataSource.OpenConnectionAsync(cancellationToken);
        await using NpgsqlTransaction tx = await conn.BeginTransactionAsync(cancellationToken);
        foreach (ManagedWordPair pair in pairs)
        {
            await using NpgsqlCommand cmd = new NpgsqlCommand(
                """
                insert into public.word_pairs
                  (id, category, word_a, word_b, is_builtin, is_active, pack_id, created_at, updated_at)
                values
                  (@id, @category, @word_a, @word_b, @is_builtin, @is_active, @pack_id, @created_at, @updated_at)
                on conflict (id) do update set
                  category = excluded.category,
                  word_a = excluded.word_a,
                  word_b = excluded.word_b,
                  is_builtin = excluded.is_builtin,
                  is_active = excluded.is_active,
                  pack_id = excluded.pack_id,
                  updated_at = excluded.updated_at;
                """, conn, tx);
            cmd.Parameters.AddWithValue("id", Guid.Parse(pair.Id));
            cmd.Parameters.AddWithValue("category", pair.Category);
            cmd.Parameters.AddWithValue("word_a", pair.A);
            cmd.Parameters.AddWithValue("word_b", pair.B);
            cmd.Parameters.AddWithValue("is_builtin", pair.IsBuiltin);
            cmd.Parameters.AddWithValue("is_active", pair.IsActive);
            cmd.Parameters.AddWithValue("pack_id", ParseOptionalGuid(pair.PackId));
            cmd.Parameters.AddWithValue("created_at", pair.CreatedAt);
            cmd.Parameters.AddWithValue("updated_at", pair.UpdatedAt);
            await cmd.ExecuteNonQueryAsync(cancellationToken);
        }
        await tx.CommitAsync(cancellationToken);
    }

    public async Task DeleteWordPairAsync(string id, CancellationToken cancellationToken = default)
    {
        await using NpgsqlConnection conn = await _dataSource.OpenConnectionAsync(cancellationToken);
        await using NpgsqlCommand cmd = new NpgsqlCommand("delete from public.word_pairs where id = @id;", conn);
        cmd.Parameters.AddWithValue("id", Guid.Parse(id));
        await cmd.ExecuteNonQueryAsync(cancellationToken);
    }

    // ---- Phase 2: Themes & festival special packs --------------------------

    public async Task<List<ThemeDefinition>> LoadThemesAsync(CancellationToken cancellationToken = default)
    {
        List<ThemeDefinition> list = new List<ThemeDefinition>();
        await using NpgsqlConnection conn = await _dataSource.OpenConnectionAsync(cancellationToken);
        await using NpgsqlCommand cmd = new NpgsqlCommand(
            """
            select id, name, slug, description, mode, tokens_json, particle_style, banner_text,
                   accent_emoji, is_builtin, is_active, priority, starts_at, ends_at, created_at, updated_at
            from public.themes
            order by priority desc, name asc;
            """, conn);
        await using NpgsqlDataReader reader = await cmd.ExecuteReaderAsync(cancellationToken);
        while (await reader.ReadAsync(cancellationToken))
        {
            ThemeTokens tokens = JsonSerializer.Deserialize<ThemeTokens>(reader.GetString(5), JsonOpts) ?? new ThemeTokens();
            list.Add(new ThemeDefinition
            {
                Id = reader.GetGuid(0).ToString("D"),
                Name = reader.GetString(1),
                Slug = reader.GetString(2),
                Description = reader.GetString(3),
                Mode = reader.GetString(4),
                Tokens = tokens,
                ParticleStyle = reader.GetString(6),
                BannerText = reader.GetString(7),
                AccentEmoji = reader.GetString(8),
                IsBuiltin = reader.GetBoolean(9),
                IsActive = reader.GetBoolean(10),
                Priority = reader.GetInt32(11),
                StartsAt = reader.IsDBNull(12) ? null : reader.GetFieldValue<DateTimeOffset>(12),
                EndsAt = reader.IsDBNull(13) ? null : reader.GetFieldValue<DateTimeOffset>(13),
                CreatedAt = reader.GetFieldValue<DateTimeOffset>(14),
                UpdatedAt = reader.GetFieldValue<DateTimeOffset>(15),
            });
        }
        return list;
    }

    public async Task UpsertThemeAsync(ThemeDefinition theme, CancellationToken cancellationToken = default)
    {
        string tokensJson = JsonSerializer.Serialize(theme.Tokens, JsonOpts);
        await using NpgsqlConnection conn = await _dataSource.OpenConnectionAsync(cancellationToken);
        await using NpgsqlCommand cmd = new NpgsqlCommand(
            """
            insert into public.themes
              (id, name, slug, description, mode, tokens_json, particle_style, banner_text,
               accent_emoji, is_builtin, is_active, priority, starts_at, ends_at, created_at, updated_at)
            values
              (@id, @name, @slug, @description, @mode, @tokens_json, @particle_style, @banner_text,
               @accent_emoji, @is_builtin, @is_active, @priority, @starts_at, @ends_at, @created_at, @updated_at)
            on conflict (id) do update set
              name = excluded.name,
              slug = excluded.slug,
              description = excluded.description,
              mode = excluded.mode,
              tokens_json = excluded.tokens_json,
              particle_style = excluded.particle_style,
              banner_text = excluded.banner_text,
              accent_emoji = excluded.accent_emoji,
              is_builtin = excluded.is_builtin,
              is_active = excluded.is_active,
              priority = excluded.priority,
              starts_at = excluded.starts_at,
              ends_at = excluded.ends_at,
              updated_at = excluded.updated_at;
            """, conn);
        cmd.Parameters.AddWithValue("id", Guid.Parse(theme.Id));
        cmd.Parameters.AddWithValue("name", theme.Name);
        cmd.Parameters.AddWithValue("slug", theme.Slug);
        cmd.Parameters.AddWithValue("description", theme.Description);
        cmd.Parameters.AddWithValue("mode", theme.Mode);
        cmd.Parameters.Add(new NpgsqlParameter("tokens_json", NpgsqlDbType.Jsonb) { Value = tokensJson });
        cmd.Parameters.AddWithValue("particle_style", theme.ParticleStyle);
        cmd.Parameters.AddWithValue("banner_text", theme.BannerText);
        cmd.Parameters.AddWithValue("accent_emoji", theme.AccentEmoji);
        cmd.Parameters.AddWithValue("is_builtin", theme.IsBuiltin);
        cmd.Parameters.AddWithValue("is_active", theme.IsActive);
        cmd.Parameters.AddWithValue("priority", theme.Priority);
        cmd.Parameters.AddWithValue("starts_at", (object?)theme.StartsAt ?? DBNull.Value);
        cmd.Parameters.AddWithValue("ends_at", (object?)theme.EndsAt ?? DBNull.Value);
        cmd.Parameters.AddWithValue("created_at", theme.CreatedAt);
        cmd.Parameters.AddWithValue("updated_at", theme.UpdatedAt);
        await cmd.ExecuteNonQueryAsync(cancellationToken);
    }

    public async Task DeleteThemeAsync(string id, CancellationToken cancellationToken = default)
    {
        await using NpgsqlConnection conn = await _dataSource.OpenConnectionAsync(cancellationToken);
        await using NpgsqlCommand cmd = new NpgsqlCommand("delete from public.themes where id = @id;", conn);
        cmd.Parameters.AddWithValue("id", Guid.Parse(id));
        await cmd.ExecuteNonQueryAsync(cancellationToken);
    }

    public async Task<List<SpecialPack>> LoadSpecialPacksAsync(CancellationToken cancellationToken = default)
    {
        List<SpecialPack> list = new List<SpecialPack>();
        await using NpgsqlConnection conn = await _dataSource.OpenConnectionAsync(cancellationToken);
        await using NpgsqlCommand cmd = new NpgsqlCommand(
            """
            select id, title, slug, category, badge_label, description, emoji, accent_color,
                   theme_id, is_builtin, is_active, is_featured, starts_at, ends_at, created_at, updated_at
            from public.special_packs
            order by is_featured desc, title asc;
            """, conn);
        await using NpgsqlDataReader reader = await cmd.ExecuteReaderAsync(cancellationToken);
        while (await reader.ReadAsync(cancellationToken))
        {
            list.Add(new SpecialPack
            {
                Id = reader.GetGuid(0).ToString("D"),
                Title = reader.GetString(1),
                Slug = reader.GetString(2),
                Category = reader.GetString(3),
                BadgeLabel = reader.GetString(4),
                Description = reader.GetString(5),
                Emoji = reader.GetString(6),
                AccentColor = reader.GetString(7),
                ThemeId = reader.IsDBNull(8) ? null : reader.GetGuid(8).ToString("D"),
                IsBuiltin = reader.GetBoolean(9),
                IsActive = reader.GetBoolean(10),
                IsFeatured = reader.GetBoolean(11),
                StartsAt = reader.IsDBNull(12) ? null : reader.GetFieldValue<DateTimeOffset>(12),
                EndsAt = reader.IsDBNull(13) ? null : reader.GetFieldValue<DateTimeOffset>(13),
                CreatedAt = reader.GetFieldValue<DateTimeOffset>(14),
                UpdatedAt = reader.GetFieldValue<DateTimeOffset>(15),
            });
        }
        return list;
    }

    public async Task UpsertSpecialPackAsync(SpecialPack pack, CancellationToken cancellationToken = default)
    {
        await using NpgsqlConnection conn = await _dataSource.OpenConnectionAsync(cancellationToken);
        await using NpgsqlCommand cmd = new NpgsqlCommand(
            """
            insert into public.special_packs
              (id, title, slug, category, badge_label, description, emoji, accent_color,
               theme_id, is_builtin, is_active, is_featured, starts_at, ends_at, created_at, updated_at)
            values
              (@id, @title, @slug, @category, @badge_label, @description, @emoji, @accent_color,
               @theme_id, @is_builtin, @is_active, @is_featured, @starts_at, @ends_at, @created_at, @updated_at)
            on conflict (id) do update set
              title = excluded.title,
              slug = excluded.slug,
              category = excluded.category,
              badge_label = excluded.badge_label,
              description = excluded.description,
              emoji = excluded.emoji,
              accent_color = excluded.accent_color,
              theme_id = excluded.theme_id,
              is_builtin = excluded.is_builtin,
              is_active = excluded.is_active,
              is_featured = excluded.is_featured,
              starts_at = excluded.starts_at,
              ends_at = excluded.ends_at,
              updated_at = excluded.updated_at;
            """, conn);
        cmd.Parameters.AddWithValue("id", Guid.Parse(pack.Id));
        cmd.Parameters.AddWithValue("title", pack.Title);
        cmd.Parameters.AddWithValue("slug", pack.Slug);
        cmd.Parameters.AddWithValue("category", pack.Category);
        cmd.Parameters.AddWithValue("badge_label", pack.BadgeLabel);
        cmd.Parameters.AddWithValue("description", pack.Description);
        cmd.Parameters.AddWithValue("emoji", pack.Emoji);
        cmd.Parameters.AddWithValue("accent_color", pack.AccentColor);
        cmd.Parameters.AddWithValue("theme_id", ParseOptionalGuid(pack.ThemeId));
        cmd.Parameters.AddWithValue("is_builtin", pack.IsBuiltin);
        cmd.Parameters.AddWithValue("is_active", pack.IsActive);
        cmd.Parameters.AddWithValue("is_featured", pack.IsFeatured);
        cmd.Parameters.AddWithValue("starts_at", (object?)pack.StartsAt ?? DBNull.Value);
        cmd.Parameters.AddWithValue("ends_at", (object?)pack.EndsAt ?? DBNull.Value);
        cmd.Parameters.AddWithValue("created_at", pack.CreatedAt);
        cmd.Parameters.AddWithValue("updated_at", pack.UpdatedAt);
        await cmd.ExecuteNonQueryAsync(cancellationToken);
    }

    public async Task DeleteSpecialPackAsync(string id, CancellationToken cancellationToken = default)
    {
        await using NpgsqlConnection conn = await _dataSource.OpenConnectionAsync(cancellationToken);
        await using NpgsqlCommand cmd = new NpgsqlCommand("delete from public.special_packs where id = @id;", conn);
        cmd.Parameters.AddWithValue("id", Guid.Parse(id));
        await cmd.ExecuteNonQueryAsync(cancellationToken);
    }

    // ---- Helpers -----------------------------------------------------------

    private static Guid? ParseLocalToken(string token)
    {
        const string prefix = "local-dev:";
        if (string.IsNullOrWhiteSpace(token) || !token.StartsWith(prefix, StringComparison.Ordinal))
        {
            return null;
        }
        return Guid.TryParse(token.Substring(prefix.Length), out Guid id) ? id : null;
    }

    private static object ParseOptionalGuid(string? value)
    {
        if (string.IsNullOrWhiteSpace(value)) return DBNull.Value;
        return Guid.TryParse(value.Trim(), out Guid parsed) ? parsed : DBNull.Value;
    }
}
