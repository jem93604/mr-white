// One game room and its state machine.
//
// All methods here assume the caller holds a lock on SyncRoot. The REST endpoints
// and the SignalR hub go through RoomManager, which does that locking for them.

using MrWhite.GameCore;

namespace MrWhite.Server;

// The phase names sent to clients. Plain strings are easy to match in JS clients.
public static class Phases
{
    public const string Lobby = "lobby";
    public const string Dealing = "dealing";
    public const string Discussion = "discussion";
    public const string Voting = "voting";
    public const string Elimination = "elimination";
    public const string MrWhiteGuess = "mrwhite-guess";
    public const string Results = "results";
}

public class GameRoom
{
    public string Code { get; }
    public object SyncRoot { get; } = new object();
    public int Version { get; private set; }
    public string HostPlayerId { get; set; } = string.Empty;
    public Settings Settings { get; set; }
    public List<RoomPlayer> Players { get; } = new List<RoomPlayer>();
    public string Phase { get; private set; } = Phases.Lobby;
    public int RoundNumber { get; private set; }
    public Deal? Deal { get; private set; }
    public List<string> EliminatedIds { get; } = new List<string>();
    public string? StarterId { get; set; }
    public Dictionary<string, string> Votes { get; } = new Dictionary<string, string>();
    public List<string> RevoteCandidateIds { get; } = new List<string>();
    public string? EliminatedPlayerId { get; private set; }
    public Role? EliminatedRole { get; private set; }
    public WinState? Win { get; private set; }

    // Word pairs already used in this room, kept across restarts so a new game avoids repeats.
    public List<string> UsedKeys { get; set; } = new List<string>();

    // Cumulative points across games in this room session, kept across restarts.
    public Dictionary<string, int> SessionScores { get; } = new Dictionary<string, int>();
    public int GamesPlayed { get; private set; }

    // Set when a game finishes so the persistence layer can record it once.
    private CompletedMatchRecord? _pendingCompletedMatch;

    // Touched on every successful change. The cleanup service uses it to find idle rooms.
    public DateTimeOffset LastActivityAt { get; set; }

    public Random Random { get; }

    public GameRoom(string code, Settings settings, Random random, DateTimeOffset now)
    {
        Code = code;
        Settings = settings;
        Random = random;
        LastActivityAt = now;
    }

    // Every state change calls this exactly once. Clients ignore older versions.
    public void MarkChanged()
    {
        Version = Version + 1;
        LastActivityAt = DateTimeOffset.UtcNow;
    }

    public RoomPlayer AddPlayer(string name, bool isHost, string? accountId = null)
    {
        RoomPlayer player = new RoomPlayer();
        player.Name = name;
        player.IsHost = isHost;
        player.AccountId = string.IsNullOrWhiteSpace(accountId) ? null : accountId.Trim();
        Players.Add(player);
        return player;
    }

    public RoomPlayer? FindPlayerById(string? playerId)
    {
        if (playerId == null)
        {
            return null;
        }

        foreach (RoomPlayer player in Players)
        {
            if (player.Id == playerId)
            {
                return player;
            }
        }
        return null;
    }

    public RoomPlayer? FindPlayerByToken(string? token)
    {
        if (string.IsNullOrWhiteSpace(token))
        {
            return null;
        }

        string cleaned = token.Trim();
        foreach (RoomPlayer player in Players)
        {
            if (player.Token == cleaned)
            {
                return player;
            }
        }
        return null;
    }

    public void UpdateSettings(RoomPlayer actor, Settings settings)
    {
        RequireHost(actor);
        if (Phase != Phases.Lobby)
        {
            throw new GameException(409, "Settings can only be changed in the lobby.");
        }

        SettingsValidator.Validate(settings);
        if (settings.PlayerCount < Players.Count)
        {
            throw new GameException(409, "Player count cannot be lower than the number of players already in the room.");
        }

        Settings = settings;
        MarkChanged();
    }

    public void Start(RoomPlayer actor)
    {
        RequireHost(actor);
        if (Phase != Phases.Lobby)
        {
            throw new GameException(409, "The game has already started.");
        }

        SettingsValidator.Validate(Settings);
        if (Players.Count != Settings.PlayerCount)
        {
            throw new GameException(409, "Need exactly " + Settings.PlayerCount + " players to start.");
        }

        List<string> playerIds = new List<string>();
        foreach (RoomPlayer player in Players)
        {
            playerIds.Add(player.Id);
        }

        Deal deal = DealRules.DealRound(playerIds, Settings, Words.All, UsedKeys, Random);

        Deal = deal;
        UsedKeys = new List<string>(deal.UsedKeys);
        RoundNumber = 1;
        StarterId = deal.StarterId;
        Phase = Phases.Dealing;

        foreach (RoomPlayer player in Players)
        {
            player.IsAlive = true;
            player.HasSeenCard = false;
        }

        EliminatedIds.Clear();
        EliminatedPlayerId = null;
        EliminatedRole = null;
        Votes.Clear();
        RevoteCandidateIds.Clear();
        Win = null;

        MarkChanged();
    }

    public void MarkCardSeen(RoomPlayer actor)
    {
        if (Phase != Phases.Dealing)
        {
            throw new GameException(409, "You can only mark your card during dealing.");
        }
        if (actor.HasSeenCard)
        {
            throw new GameException(409, "You have already seen your card.");
        }

        actor.HasSeenCard = true;

        bool everyoneSeen = true;
        foreach (RoomPlayer player in Players)
        {
            if (!player.HasSeenCard)
            {
                everyoneSeen = false;
                break;
            }
        }

        if (everyoneSeen)
        {
            Phase = Phases.Discussion;
        }

        MarkChanged();
    }

    public void OpenVoting(RoomPlayer actor)
    {
        RequireHost(actor);
        if (Phase != Phases.Discussion)
        {
            throw new GameException(409, "Voting can only be opened during discussion.");
        }

        Votes.Clear();
        RevoteCandidateIds.Clear();
        Phase = Phases.Voting;
        MarkChanged();
    }

    public void Vote(RoomPlayer actor, string? targetId)
    {
        if (Phase != Phases.Voting)
        {
            throw new GameException(409, "Voting is not open.");
        }
        if (!actor.IsAlive)
        {
            throw new GameException(409, "Eliminated players cannot vote.");
        }
        if (string.IsNullOrWhiteSpace(targetId))
        {
            throw new GameException(400, "Pick a player to vote for.");
        }

        RoomPlayer? target = FindPlayerById(targetId.Trim());
        if (target == null || !target.IsAlive)
        {
            throw new GameException(400, "That player is not available.");
        }
        if (target.Id == actor.Id)
        {
            throw new GameException(400, "You cannot vote for yourself.");
        }

        if (RevoteCandidateIds.Count > 0)
        {
            bool allowed = false;
            foreach (string candidateId in RevoteCandidateIds)
            {
                if (candidateId == target.Id)
                {
                    allowed = true;
                    break;
                }
            }

            if (!allowed)
            {
                throw new GameException(400, "You can only vote for a tied candidate.");
            }
        }

        Votes[actor.Id] = target.Id;

        List<string> living = LivingPlayerIds();
        bool everyoneVoted = true;
        foreach (string livingId in living)
        {
            if (!Votes.ContainsKey(livingId))
            {
                everyoneVoted = false;
                break;
            }
        }

        if (everyoneVoted)
        {
            TallyVotes(living);
        }

        MarkChanged();
    }

    // Called under the lock once every living player has a vote.
    private void TallyVotes(List<string> living)
    {
        VoteTally tally = VotingRules.TallyVotes(living, Votes);

        if (tally.IsTie)
        {
            // A tie starts a revote limited to the tied players.
            RevoteCandidateIds.Clear();
            foreach (string playerId in tally.TiedPlayerIds)
            {
                RevoteCandidateIds.Add(playerId);
            }
            Votes.Clear();
            return;
        }

        string eliminatedId = tally.EliminatedPlayerId!;
        RoomPlayer? eliminated = FindPlayerById(eliminatedId);
        if (eliminated != null)
        {
            eliminated.IsAlive = false;
        }

        EliminatedIds.Add(eliminatedId);
        EliminatedPlayerId = eliminatedId;
        EliminatedRole = Deal == null ? null : DealRules.RoleOf(Deal, eliminatedId);
        Votes.Clear();
        RevoteCandidateIds.Clear();
        Phase = Phases.Elimination;
    }

    public void Continue(RoomPlayer actor)
    {
        RequireHost(actor);
        if (Phase != Phases.Elimination)
        {
            throw new GameException(409, "You can only continue after an elimination.");
        }

        // A voted-out Mr. White always gets a guess before any win check.
        if (EliminatedRole == Role.MrWhite)
        {
            Phase = Phases.MrWhiteGuess;
            Votes.Clear();
            RevoteCandidateIds.Clear();
            MarkChanged();
            return;
        }

        WinState? win = Deal == null ? null : VotingRules.CheckWin(Deal, EliminatedIds);
        if (win != null)
        {
            Win = win;
            Phase = Phases.Results;
            RecordGameResults();
        }
        else
        {
            StartNextRound();
        }

        MarkChanged();
    }

    public void Guess(RoomPlayer actor, string? guess)
    {
        if (Phase != Phases.MrWhiteGuess)
        {
            throw new GameException(409, "There is no Mr. White guess right now.");
        }
        if (EliminatedPlayerId == null || actor.Id != EliminatedPlayerId)
        {
            throw new GameException(403, "Only the eliminated Mr. White can guess.");
        }

        string text = (guess ?? string.Empty).Trim();
        if (text.Length == 0)
        {
            throw new GameException(400, "Enter a guess.");
        }

        if (Deal != null && VotingRules.IsCorrectGuess(Deal, text))
        {
            Win = VotingRules.GuessWin(Deal, actor.Id, EliminatedIds);
            Phase = Phases.Results;
            RecordGameResults();
        }
        else
        {
            WinState? win = Deal == null ? null : VotingRules.CheckWin(Deal, EliminatedIds);
            if (win != null)
            {
                Win = win;
                Phase = Phases.Results;
                RecordGameResults();
            }
            else
            {
                StartNextRound();
            }
        }

        Votes.Clear();
        RevoteCandidateIds.Clear();
        MarkChanged();
    }

    public List<string> Leave(RoomPlayer actor)
    {
        return RemovePlayer(actor);
    }

    public List<string> Kick(RoomPlayer actor, string? targetId)
    {
        RequireHost(actor);
        if (string.IsNullOrWhiteSpace(targetId))
        {
            throw new GameException(400, "Pick a player to kick.");
        }

        RoomPlayer? target = FindPlayerById(targetId.Trim());
        if (target == null)
        {
            throw new GameException(404, "Player not found.");
        }
        if (target.Id == actor.Id)
        {
            throw new GameException(400, "You cannot kick yourself.");
        }

        return RemovePlayer(target);
    }

    // Shared removal logic for both voluntary leave and host kick.
    // Handles host migration, vote cleanup, phase advancement, and win checks.
    private List<string> RemovePlayer(RoomPlayer target)
    {
        List<string> connectionIds = new List<string>(target.Connections);
        target.Connections.Clear();
        bool wasHost = target.Id == HostPlayerId;
        target.IsHost = false;

        Players.Remove(target);
        SessionScores.Remove(target.Id);

        if (wasHost)
        {
            MigrateHost();
        }

        if (Players.Count == 0)
        {
            MarkChanged();
            return connectionIds;
        }

        if (Phase != Phases.Lobby && Phase != Phases.Results)
        {
            HandleActiveGameRemoval(target.Id);
        }

        MarkChanged();
        return connectionIds;
    }

    private void MigrateHost()
    {
        RoomPlayer? nextHost = null;

        // Prefer the earliest-joined connected player so a live client gets host controls.
        foreach (RoomPlayer player in Players)
        {
            if (player.Connections.Count > 0)
            {
                nextHost = player;
                break;
            }
        }

        if (nextHost == null && Players.Count > 0)
        {
            nextHost = Players[0];
        }

        if (nextHost != null)
        {
            foreach (RoomPlayer player in Players)
            {
                player.IsHost = player.Id == nextHost.Id;
            }
            HostPlayerId = nextHost.Id;
        }
        else
        {
            HostPlayerId = string.Empty;
        }
    }

    private void HandleActiveGameRemoval(string removedId)
    {
        if (!EliminatedIds.Contains(removedId))
        {
            EliminatedIds.Add(removedId);
        }

        bool hadRevote = RevoteCandidateIds.Count > 0;
        RevoteCandidateIds.Remove(removedId);
        Votes.Remove(removedId);

        List<string> votersToClear = new List<string>();
        foreach (KeyValuePair<string, string> vote in Votes)
        {
            if (vote.Value == removedId)
            {
                votersToClear.Add(vote.Key);
            }
        }
        foreach (string voterId in votersToClear)
        {
            Votes.Remove(voterId);
        }

        if (Phase == Phases.MrWhiteGuess)
        {
            if (EliminatedPlayerId == removedId)
            {
                FinishOrContinueRound();
            }
            return;
        }

        if (Phase == Phases.Elimination)
        {
            bool waitingOnSurvivingMrWhiteGuess = EliminatedRole == Role.MrWhite
                && EliminatedPlayerId != null
                && FindPlayerById(EliminatedPlayerId) != null;

            if (waitingOnSurvivingMrWhiteGuess)
            {
                return;
            }

            WinState? win = Deal == null ? null : VotingRules.CheckWin(Deal, EliminatedIds);
            if (win != null)
            {
                Win = win;
                Phase = Phases.Results;
                Votes.Clear();
                RevoteCandidateIds.Clear();
                RecordGameResults();
            }
            else if (EliminatedPlayerId == removedId)
            {
                EliminatedPlayerId = null;
                EliminatedRole = null;
                StartNextRound();
            }
            return;
        }

        if (Phase == Phases.Dealing)
        {
            if (CheckAndApplyWin())
            {
                return;
            }

            if (StarterId == removedId && Deal != null)
            {
                StarterId = VotingRules.ActiveStarter(Deal, EliminatedIds);
            }

            bool everyoneSeen = true;
            foreach (RoomPlayer player in Players)
            {
                if (player.IsAlive && !player.HasSeenCard)
                {
                    everyoneSeen = false;
                    break;
                }
            }

            if (everyoneSeen)
            {
                Phase = Phases.Discussion;
            }
            return;
        }

        if (Phase == Phases.Discussion)
        {
            if (CheckAndApplyWin())
            {
                return;
            }

            if (StarterId == removedId && Deal != null)
            {
                StarterId = VotingRules.ActiveStarter(Deal, EliminatedIds);
            }
            return;
        }

        if (Phase == Phases.Voting)
        {
            if (CheckAndApplyWin())
            {
                return;
            }

            // If removing a tied candidate collapses the revote, reopen voting to everyone alive.
            if (hadRevote && RevoteCandidateIds.Count <= 1)
            {
                RevoteCandidateIds.Clear();
                Votes.Clear();
                return;
            }

            List<string> living = LivingPlayerIds();
            if (living.Count == 0)
            {
                return;
            }

            bool everyoneVoted = true;
            foreach (string livingId in living)
            {
                if (!Votes.ContainsKey(livingId))
                {
                    everyoneVoted = false;
                    break;
                }
            }

            if (everyoneVoted)
            {
                TallyVotes(living);
            }
        }
    }

    private bool CheckAndApplyWin()
    {
        WinState? win = Deal == null ? null : VotingRules.CheckWin(Deal, EliminatedIds);
        if (win == null)
        {
            return false;
        }

        Win = win;
        Phase = Phases.Results;
        Votes.Clear();
        RevoteCandidateIds.Clear();
        RecordGameResults();
        return true;
    }

    private void FinishOrContinueRound()
    {
        Votes.Clear();
        RevoteCandidateIds.Clear();
        if (!CheckAndApplyWin())
        {
            EliminatedPlayerId = null;
            EliminatedRole = null;
            StartNextRound();
        }
    }

    public void Restart(RoomPlayer actor)
    {
        RequireHost(actor);
        if (Phase != Phases.Results)
        {
            throw new GameException(409, "You can only restart after the game ends.");
        }

        Phase = Phases.Lobby;
        RoundNumber = 0;
        Deal = null;
        StarterId = null;
        EliminatedIds.Clear();
        EliminatedPlayerId = null;
        EliminatedRole = null;
        Votes.Clear();
        RevoteCandidateIds.Clear();
        Win = null;

        foreach (RoomPlayer player in Players)
        {
            player.IsAlive = true;
            player.HasSeenCard = false;
        }

        // UsedKeys, SessionScores and GamesPlayed are deliberately kept across restarts.
        MarkChanged();
    }

    private void RecordGameResults()
    {
        GamesPlayed = GamesPlayed + 1;
        if (Deal == null || Win == null)
        {
            return;
        }

        List<RoundEntry> entries = VotingRules.WinEntries(Deal, Win);
        CompletedMatchRecord match = new CompletedMatchRecord
        {
            Id = Guid.NewGuid().ToString(),
            RoomCode = Code,
            PlayedAt = DateTimeOffset.UtcNow,
            Outcome = ViewText.OutcomeText(Win.Outcome),
            Reason = ViewText.ReasonText(Win.Reason),
            CivilianWord = Deal.CivilianWord,
            UndercoverWord = Deal.UndercoverWord,
            Category = Deal.Category,
            PlayerCount = Players.Count,
        };

        foreach (RoundEntry entry in entries)
        {
            RoomPlayer? player = FindPlayerById(entry.PlayerId);
            if (player == null)
            {
                continue;
            }
            if (!SessionScores.TryGetValue(entry.PlayerId, out int current))
            {
                current = 0;
            }
            SessionScores[entry.PlayerId] = current + entry.Points;

            match.Entries.Add(new CompletedMatchEntryRecord
            {
                Id = Guid.NewGuid().ToString(),
                AccountId = player.AccountId,
                PlayerName = player.Name,
                Role = ViewText.RoleText(entry.Role),
                Points = entry.Points,
                Won = entry.Points > 0,
            });
        }

        match.PlayerCount = match.Entries.Count > 0 ? match.Entries.Count : Players.Count;
        _pendingCompletedMatch = match;
    }

    // Pops the just-finished match record so it is persisted at most once.
    public CompletedMatchRecord? TakeCompletedMatch()
    {
        CompletedMatchRecord? match = _pendingCompletedMatch;
        _pendingCompletedMatch = null;
        return match;
    }

    public RoomSnapshot ToSnapshot()
    {
        RoomSnapshot snapshot = new RoomSnapshot
        {
            Code = Code,
            Version = Version,
            HostPlayerId = HostPlayerId,
            Settings = new Settings
            {
                PlayerCount = Settings.PlayerCount,
                UndercoverCount = Settings.UndercoverCount,
                MrWhiteCount = Settings.MrWhiteCount,
                Category = Settings.Category,
                MrWhiteHints = Settings.MrWhiteHints,
            },
            Phase = Phase,
            RoundNumber = RoundNumber,
            EliminatedIds = new List<string>(EliminatedIds),
            StarterId = StarterId,
            Votes = new Dictionary<string, string>(Votes),
            RevoteCandidateIds = new List<string>(RevoteCandidateIds),
            EliminatedPlayerId = EliminatedPlayerId,
            EliminatedRole = EliminatedRole,
            UsedKeys = new List<string>(UsedKeys),
            SessionScores = new Dictionary<string, int>(SessionScores),
            GamesPlayed = GamesPlayed,
            LastActivityAt = LastActivityAt,
        };

        foreach (RoomPlayer player in Players)
        {
            snapshot.Players.Add(new RoomPlayerSnapshot
            {
                Id = player.Id,
                Token = player.Token,
                Name = player.Name,
                AccountId = player.AccountId,
                IsHost = player.IsHost,
                IsAlive = player.IsAlive,
                HasSeenCard = player.HasSeenCard,
            });
        }

        if (Deal != null)
        {
            DealSnapshot dealSnapshot = new DealSnapshot
            {
                PlayerIds = new List<string>(Deal.PlayerIds),
                CivilianWord = Deal.CivilianWord,
                UndercoverWord = Deal.UndercoverWord,
                PairKey = Deal.PairKey,
                Category = Deal.Category,
                Hint = Deal.Hint,
                StarterId = Deal.StarterId,
                UsedKeys = new List<string>(Deal.UsedKeys),
            };
            foreach (RoleAssignment assignment in Deal.Roles)
            {
                dealSnapshot.Roles.Add(new RoleAssignmentSnapshot
                {
                    PlayerId = assignment.PlayerId,
                    Role = assignment.Role,
                });
            }
            snapshot.Deal = dealSnapshot;
        }

        if (Win != null)
        {
            snapshot.Win = new WinSnapshot
            {
                Outcome = Win.Outcome,
                Reason = Win.Reason,
                Points = new Dictionary<string, int>(Win.Points),
            };
        }

        return snapshot;
    }

    public static GameRoom FromSnapshot(RoomSnapshot snapshot, Random random)
    {
        Settings settings = new Settings
        {
            PlayerCount = snapshot.Settings.PlayerCount,
            UndercoverCount = snapshot.Settings.UndercoverCount,
            MrWhiteCount = snapshot.Settings.MrWhiteCount,
            Category = snapshot.Settings.Category,
            MrWhiteHints = snapshot.Settings.MrWhiteHints,
        };

        GameRoom room = new GameRoom(snapshot.Code, settings, random, snapshot.LastActivityAt);
        room.Version = snapshot.Version;
        room.HostPlayerId = snapshot.HostPlayerId;
        room.Phase = snapshot.Phase;
        room.RoundNumber = snapshot.RoundNumber;
        room.StarterId = snapshot.StarterId;
        room.EliminatedPlayerId = snapshot.EliminatedPlayerId;
        room.EliminatedRole = snapshot.EliminatedRole;
        room.GamesPlayed = snapshot.GamesPlayed;
        room.UsedKeys = new List<string>(snapshot.UsedKeys);

        foreach (RoomPlayerSnapshot playerSnapshot in snapshot.Players)
        {
            room.Players.Add(new RoomPlayer
            {
                Id = playerSnapshot.Id,
                Token = playerSnapshot.Token,
                Name = playerSnapshot.Name,
                AccountId = playerSnapshot.AccountId,
                IsHost = playerSnapshot.IsHost,
                IsAlive = playerSnapshot.IsAlive,
                HasSeenCard = playerSnapshot.HasSeenCard,
            });
        }

        foreach (string id in snapshot.EliminatedIds)
        {
            room.EliminatedIds.Add(id);
        }
        foreach (KeyValuePair<string, string> vote in snapshot.Votes)
        {
            room.Votes[vote.Key] = vote.Value;
        }
        foreach (string id in snapshot.RevoteCandidateIds)
        {
            room.RevoteCandidateIds.Add(id);
        }
        foreach (KeyValuePair<string, int> score in snapshot.SessionScores)
        {
            room.SessionScores[score.Key] = score.Value;
        }

        if (snapshot.Deal != null)
        {
            Deal deal = new Deal
            {
                PlayerIds = new List<string>(snapshot.Deal.PlayerIds),
                CivilianWord = snapshot.Deal.CivilianWord,
                UndercoverWord = snapshot.Deal.UndercoverWord,
                PairKey = snapshot.Deal.PairKey,
                Category = snapshot.Deal.Category,
                Hint = snapshot.Deal.Hint,
                StarterId = snapshot.Deal.StarterId,
                UsedKeys = new List<string>(snapshot.Deal.UsedKeys),
            };
            foreach (RoleAssignmentSnapshot assignment in snapshot.Deal.Roles)
            {
                deal.Roles.Add(new RoleAssignment
                {
                    PlayerId = assignment.PlayerId,
                    Role = assignment.Role,
                });
            }
            room.Deal = deal;
        }

        if (snapshot.Win != null)
        {
            room.Win = new WinState
            {
                Outcome = snapshot.Win.Outcome,
                Reason = snapshot.Win.Reason,
                Points = new Dictionary<string, int>(snapshot.Win.Points),
            };
        }

        room.LastActivityAt = snapshot.LastActivityAt;
        return room;
    }

    private void StartNextRound()
    {
        RoundNumber = RoundNumber + 1;
        StarterId = Deal == null ? null : VotingRules.ActiveStarter(Deal, EliminatedIds);
        Votes.Clear();
        RevoteCandidateIds.Clear();
        Phase = Phases.Discussion;
    }

    private List<string> LivingPlayerIds()
    {
        List<string> living = new List<string>();
        foreach (RoomPlayer player in Players)
        {
            if (player.IsAlive)
            {
                living.Add(player.Id);
            }
        }
        return living;
    }

    private void RequireHost(RoomPlayer actor)
    {
        if (actor.Id != HostPlayerId)
        {
            throw new GameException(403, "Only the host can do that.");
        }
    }

    // Builds the state for one viewer. Call this while holding SyncRoot.
    public PlayerView BuildView(RoomPlayer viewer)
    {
        PlayerView view = new PlayerView();
        view.RoomCode = Code;
        view.Version = Version;
        view.Phase = Phase;
        view.HostId = HostPlayerId;
        view.RoundNumber = RoundNumber;
        view.StarterId = Phase == Phases.Lobby ? null : StarterId;
        view.GamesPlayed = GamesPlayed;

        view.Settings.PlayerCount = Settings.PlayerCount;
        view.Settings.UndercoverCount = Settings.UndercoverCount;
        view.Settings.MrWhiteCount = Settings.MrWhiteCount;
        view.Settings.Category = Settings.Category;
        view.Settings.MrWhiteHints = Settings.MrWhiteHints;

        foreach (RoomPlayer player in Players)
        {
            PlayerInfoView info = new PlayerInfoView();
            info.Id = player.Id;
            info.Name = player.Name;
            info.IsHost = player.IsHost;
            info.IsAlive = player.IsAlive;
            info.IsConnected = player.Connections.Count > 0;
            info.HasSeenCard = player.HasSeenCard;
            info.Score = SessionScores.TryGetValue(player.Id, out int s) ? s : 0;
            view.Players.Add(info);
        }

        // Voting summary: who has voted (not what they voted for).
        foreach (RoomPlayer player in Players)
        {
            if (player.IsAlive && Votes.ContainsKey(player.Id))
            {
                view.Voting.VotedPlayerIds.Add(player.Id);
            }
        }
        foreach (string candidateId in RevoteCandidateIds)
        {
            view.Voting.RevoteCandidateIds.Add(candidateId);
        }
        view.Voting.TotalLivingPlayers = LivingPlayerIds().Count;

        // The eliminated role becomes public from elimination onwards.
        bool showElimination = Phase == Phases.Elimination
            || Phase == Phases.MrWhiteGuess
            || Phase == Phases.Results;
        if (showElimination && EliminatedPlayerId != null && EliminatedRole != null)
        {
            EliminationView elimination = new EliminationView();
            elimination.PlayerId = EliminatedPlayerId;
            elimination.Role = ViewText.RoleText(EliminatedRole.Value);
            view.Elimination = elimination;
        }

        if (Phase == Phases.MrWhiteGuess && EliminatedPlayerId != null)
        {
            GuessView guessView = new GuessView();
            guessView.GuesserId = EliminatedPlayerId;
            view.Guess = guessView;
        }

        if (Phase == Phases.Results && Win != null && Deal != null)
        {
            ResultsView results = new ResultsView();
            results.Outcome = ViewText.OutcomeText(Win.Outcome);
            results.Reason = ViewText.ReasonText(Win.Reason);
            results.CivilianWord = Deal.CivilianWord;
            results.UndercoverWord = Deal.UndercoverWord;

            foreach (RoundEntry entry in VotingRules.WinEntries(Deal, Win))
            {
                if (FindPlayerById(entry.PlayerId) == null)
                {
                    continue;
                }
                ResultEntryView entryView = new ResultEntryView();
                entryView.PlayerId = entry.PlayerId;
                entryView.Role = ViewText.RoleText(entry.Role);
                entryView.Points = entry.Points;
                results.Entries.Add(entryView);
            }

            view.Results = results;
        }

        // The "you" block is the only place a player's own role, word and vote appear.
        view.You.PlayerId = viewer.Id;
        view.You.IsHost = viewer.IsHost;
        view.You.IsAlive = viewer.IsAlive;
        view.You.HasSeenCard = viewer.HasSeenCard;
        view.You.HasVoted = Votes.ContainsKey(viewer.Id);

        if (Votes.ContainsKey(viewer.Id))
        {
            view.You.VotedFor = Votes[viewer.Id];
        }

        Role? role = Deal == null ? null : DealRules.RoleOf(Deal, viewer.Id);
        view.You.Role = ViewText.RoleTextOrNull(role);

        if (Deal != null && role != null)
        {
            if (role.Value == Role.Civilian)
            {
                view.You.Word = Deal.CivilianWord;
            }
            else if (role.Value == Role.Undercover)
            {
                view.You.Word = Deal.UndercoverWord;
            }
            else
            {
                // Mr. White never sees a word, not even at results.
                view.You.Word = null;
                if (Settings.MrWhiteHints && !string.IsNullOrWhiteSpace(Deal.Hint))
                {
                    view.You.Hint = Deal.Hint;
                    view.You.HintCategory = Deal.Category;
                }
            }
        }

        bool isHost = viewer.IsHost;
        view.You.CanEditSettings = isHost && Phase == Phases.Lobby;
        view.You.CanStart = isHost && Phase == Phases.Lobby && Players.Count == Settings.PlayerCount;
        view.You.CanMarkCardSeen = Phase == Phases.Dealing && viewer.IsAlive && !viewer.HasSeenCard;
        view.You.CanOpenVoting = isHost && Phase == Phases.Discussion;
        view.You.CanVote = Phase == Phases.Voting && viewer.IsAlive;
        view.You.CanContinue = isHost && Phase == Phases.Elimination;
        view.You.CanGuess = Phase == Phases.MrWhiteGuess && viewer.Id == EliminatedPlayerId;
        view.You.CanRestart = isHost && Phase == Phases.Results;

        return view;
    }
}

// Shared settings check so every command rejects bad settings the same way.
public static class SettingsValidator
{
    public static void Validate(Settings settings)
    {
        string? error = DealRules.ValidateSettings(settings, Words.Categories);
        if (error != null)
        {
            throw new GameException(400, error);
        }
    }
}
