import { useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { App as CapApp } from '@capacitor/app';
import { Capacitor } from '@capacitor/core';
import { bgShapes, logo } from './assets';
import { CATEGORIES, WORDS, type WordPair } from './data/words';
import { categoriesFromWords } from './data/wordStore';
import { loadRuntimeWordCatalog } from './admin/adminApi';
import { loadLocalSpecials, loadLocalThemes, loadRuntimeConfig } from './admin/themeApi';
import { AdminDashboard } from './admin/AdminDashboard';
import { ThemeEffects } from './components/ThemeEffects';
import { applyThemeToDocument, BUILTIN_THEMES, resolveActiveTheme } from './theme/themeEngine';
import type { SpecialPack, ThemeDefinition } from './theme/themeTypes';
import { saveSuccess } from './haptics';
import { dealRound, validateSettings, type Deal } from './logic/deal';
import { removeLatestRound } from './logic/leaderboard';
import * as persistence from './logic/persistence';
import { defaultRoster, ensureRoster, playerName, renamePlayer, type RenameResult } from './logic/players';
import { DEFAULT_SETTINGS } from './logic/constants';
import type { Player, Role, Round, Settings } from './logic/types';
import { activeStarter, checkWin, guessWin, winEntries, type WinState } from './logic/voting';
import { DiscussionScreen } from './screens/DiscussionScreen';
import { EliminationScreen } from './screens/EliminationScreen';
import { HistoryScreen } from './screens/HistoryScreen';
import { LeaderboardScreen } from './screens/LeaderboardScreen';
import { LobbyScreen } from './screens/LobbyScreen';
import { OnlineScreen } from './screens/OnlineScreen';
import { PassScreen } from './screens/PassScreen';
import { ResultScreen } from './screens/ResultScreen';
import { TitleScreen } from './screens/TitleScreen';
import { VoteScreen } from './screens/VoteScreen';
import {
  downloadOfflineBackup,
  getActiveCloudSession,
  signInAnonymously,
  uploadOfflineBackup,
} from './online/cloudApi';
import { parseInviteRoomCode } from './online/onlineLogic';
import { hasOnlineSession as hasSavedOnlineSession } from './online/onlineStorage';

type Screen = 'title' | 'lobby' | 'pass' | 'discussion' | 'vote' | 'elimination' | 'result' | 'leaderboard' | 'history' | 'online' | 'admin';

function isAdminRoute(): boolean {
  if (typeof window === 'undefined') return false;
  const path = window.location.pathname.replace(/\/+$/, '');
  if (path === '/admin' || path.endsWith('/admin')) return true;
  if (window.location.hash === '#/admin' || window.location.hash.startsWith('#/admin?')) return true;
  const params = new URLSearchParams(window.location.search);
  return params.has('admin');
}

interface EliminatedPlayer {
  playerId: string;
  role: Role;
}

interface GameState {
  deal: Deal;
  /** Index into deal.playerIds currently holding the phone. */
  index: number;
  /** True only while the current player's card is face up. */
  revealed: boolean;
  /** Players voted out so far, in the order they left. */
  eliminated: EliminatedPlayer[];
  /** Player whose card was just publicly revealed, or null. */
  pendingId: string | null;
  /** Set once the game is over. */
  win: WinState | null;
  savedRoundId: string | null;
  saveFailed: boolean;
}

function freshGame(deal: Deal): GameState {
  return {
    deal,
    index: 0,
    revealed: false,
    eliminated: [],
    pendingId: null,
    win: null,
    savedRoundId: null,
    saveFailed: false,
  };
}

async function exitApp(): Promise<void> {
  try {
    if (Capacitor.isNativePlatform()) await CapApp.exitApp();
  } catch {
    /* nothing to exit in a browser tab */
  }
}

export default function App() {
  const [ready, setReady] = useState(false);
  const [inviteRoomCode, setInviteRoomCode] = useState<string | null>(() => {
    if (typeof window === 'undefined') return null;
    return parseInviteRoomCode(window.location.search);
  });
  const [screen, setScreen] = useState<Screen>(() => {
    if (isAdminRoute()) return 'admin';
    return inviteRoomCode ? 'online' : 'title';
  });
  const [activeWords, setActiveWords] = useState<WordPair[]>(WORDS);
  const [activeCategories, setActiveCategories] = useState<string[]>(CATEGORIES);
  const [activeTheme, setActiveTheme] = useState<ThemeDefinition>(BUILTIN_THEMES[0]);
  const [activeSpecials, setActiveSpecials] = useState<SpecialPack[]>([]);
  const [roster, setRoster] = useState<Player[]>(defaultRoster);
  const [settings, setSettings] = useState<Settings>({ ...DEFAULT_SETTINGS });
  const [rounds, setRounds] = useState<Round[]>([]);
  const [usedKeys, setUsedKeys] = useState<string[]>([]);
  const [sessionRoundIds, setSessionRoundIds] = useState<string[]>([]);
  const [game, setGame] = useState<GameState | null>(null);
  const [lobbyError, setLobbyError] = useState<string | null>(null);
  const [hasOnlineSession, setHasOnlineSession] = useState(false);

  const clearInvite = useCallback(() => {
    setInviteRoomCode(null);
  }, []);

  const refreshOnlineSessionFlag = useCallback(async () => {
    try {
      setHasOnlineSession(await hasSavedOnlineSession());
    } catch {
      setHasOnlineSession(false);
    }
  }, []);

  const exitOnline = useCallback(() => {
    setInviteRoomCode(null);
    setScreen('title');
    void refreshOnlineSessionFlag();
  }, [refreshOnlineSessionFlag]);

  const openAdmin = useCallback(() => {
    if (typeof window !== 'undefined' && window.location.hash !== '#/admin') {
      window.history.pushState(window.history.state, '', `${window.location.pathname}${window.location.search}#/admin`);
    }
    setScreen('admin');
  }, []);

  const exitAdmin = useCallback(() => {
    if (typeof window !== 'undefined') {
      const path = window.location.pathname.endsWith('/admin')
        ? window.location.pathname.slice(0, -'/admin'.length) || '/'
        : window.location.pathname;
      const url = new URL(window.location.href);
      url.pathname = path;
      url.searchParams.delete('admin');
      if (url.hash.startsWith('#/admin')) url.hash = '';
      window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
    }
    setScreen('title');
  }, []);

  const handleCatalogChanged = useCallback((nextWords: WordPair[]) => {
    if (nextWords.length === 0) return;
    setActiveWords(nextWords);
    setActiveCategories(categoriesFromWords(nextWords));
  }, []);

  const handleThemeChanged = useCallback((nextTheme: ThemeDefinition) => {
    setActiveTheme(nextTheme);
    applyThemeToDocument(nextTheme);
  }, []);

  const handleSpecialsChanged = useCallback((nextSpecials: SpecialPack[]) => {
    setActiveSpecials(nextSpecials);
  }, []);

  useEffect(() => {
    const syncRoute = () => {
      if (isAdminRoute()) setScreen('admin');
    };
    window.addEventListener('hashchange', syncRoute);
    window.addEventListener('popstate', syncRoute);
    return () => {
      window.removeEventListener('hashchange', syncRoute);
      window.removeEventListener('popstate', syncRoute);
    };
  }, []);

  // Consume `?room=XXXX` from the URL once so reloads don't keep hijacking navigation.
  useEffect(() => {
    if (!inviteRoomCode || typeof window === 'undefined') return;
    const url = new URL(window.location.href);
    if (url.searchParams.has('room')) {
      url.searchParams.delete('room');
      window.history.replaceState(window.history.state, '', `${url.pathname}${url.search}${url.hash}`);
    }
  }, [inviteRoomCode]);

  /* ── Load saved data once on startup ─────────────────────────────── */
  useEffect(() => {
    let alive = true;
    (async () => {
      try {
        const [savedPlayers, savedSettings, savedRounds, savedUsed, savedOnline, runtimeConfig, runtimeCatalog] = await Promise.all([
          persistence.loadPlayers(),
          persistence.loadSettings(),
          persistence.loadRounds(),
          persistence.loadUsedWords(),
          hasSavedOnlineSession().catch(() => false),
          loadRuntimeConfig().catch(() => null),
          loadRuntimeWordCatalog().catch(() => null),
        ]);
        if (!alive) return;
        setRoster(ensureRoster(savedPlayers, savedSettings.playerCount));
        setSettings(savedSettings);
        setRounds(savedRounds);
        setUsedKeys(savedUsed);
        setHasOnlineSession(savedOnline);
        if (runtimeConfig) {
          setActiveTheme(runtimeConfig.activeTheme);
          applyThemeToDocument(runtimeConfig.activeTheme);
          setActiveSpecials(runtimeConfig.activeSpecials);
          if (runtimeConfig.words.length > 0) {
            setActiveWords(runtimeConfig.words);
            setActiveCategories(categoriesFromWords(runtimeConfig.words));
          }
        } else {
          const [localThemes, localSpecials] = await Promise.all([
            loadLocalThemes().catch(() => BUILTIN_THEMES),
            loadLocalSpecials().catch(() => []),
          ]);
          const resolved = resolveActiveTheme(localThemes);
          setActiveTheme(resolved);
          applyThemeToDocument(resolved);
          setActiveSpecials(localSpecials.filter((s) => s.isCurrentlyLive));
          if (runtimeCatalog && runtimeCatalog.words.length > 0) {
            setActiveWords(runtimeCatalog.words);
            setActiveCategories(categoriesFromWords(runtimeCatalog.words));
          }
        }
      } catch {
        /* loaders already fall back to defaults; this is belt-and-braces */
      } finally {
        if (alive) setReady(true);
      }
    })();
    return () => {
      alive = false;
    };
  }, []);

  /* ── Settings & roster ───────────────────────────────────────────── */
  const handleChangeSettings = (next: Settings) => {
    setLobbyError(null);
    if (next.playerCount > roster.length) {
      const grown = ensureRoster(roster, next.playerCount);
      setRoster(grown);
      void persistence.savePlayers(grown);
    }
    setSettings(next);
    void persistence.saveSettings(next);
  };

  const handleRename = (playerId: string, name: string): RenameResult => {
    const result = renamePlayer(roster, playerId, name);
    if (result.ok) {
      setRoster(result.roster);
      void persistence.savePlayers(result.roster);
    }
    return result;
  };

  /* ── Game flow ───────────────────────────────────────────────────── */
  const beginRound = () => {
    const error = validateSettings(settings, activeCategories);
    if (error) {
      setLobbyError(error);
      return;
    }
    try {
      // Make sure the roster has enough default players for the chosen count.
      const active = ensureRoster(roster, settings.playerCount);
      if (active !== roster) {
        setRoster(active);
        void persistence.savePlayers(active);
      }
      const deal = dealRound(
        active.map((p) => p.id),
        settings,
        activeWords,
        usedKeys,
      );
      setUsedKeys(deal.usedKeys);
      void persistence.saveUsedWords(deal.usedKeys);
      setLobbyError(null);
      setGame(freshGame(deal));
      setScreen('pass');
    } catch (err) {
      setLobbyError(err instanceof Error ? err.message : 'Could not deal the words. Try again.');
    }
  };

  const handleNextPlayer = () => {
    if (!game) return;
    if (game.index + 1 < game.deal.playerIds.length) {
      setGame({ ...game, index: game.index + 1, revealed: false });
    } else {
      setScreen('discussion');
    }
  };

  const handleRevealCard = () => {
    setGame((g) => (g && !g.revealed ? { ...g, revealed: true } : g));
  };

  const handleStartVoting = () => {
    setScreen('vote');
  };

  const handleVoteOut = (playerId: string) => {
    setGame((g) => {
      if (!g) return g;
      const role = g.deal.roles.find((assignment) => assignment.playerId === playerId)?.role ?? 'civilian';
      return {
        ...g,
        eliminated: [...g.eliminated, { playerId, role }],
        pendingId: playerId,
        win: null,
        savedRoundId: null,
        saveFailed: false,
      };
    });
    setScreen('elimination');
  };

  const handleContinue = () => {
    if (!game) return;
    const win = checkWin(game.deal, game.eliminated.map((entry) => entry.playerId));
    if (!win) {
      setGame({ ...game, pendingId: null });
      setScreen('discussion');
      return;
    }
    setGame({ ...game, win, savedRoundId: null, saveFailed: false });
    setScreen('result');
  };

  const handleGuessCorrect = () => {
    if (!game || !game.pendingId) return;
    const win = guessWin(
      game.deal,
      game.pendingId,
      game.eliminated.map((entry) => entry.playerId),
    );
    setGame({ ...game, win, savedRoundId: null, saveFailed: false });
    setScreen('result');
  };

  const handleUndoElimination = () => {
    if (!game || game.eliminated.length === 0) {
      setScreen('vote');
      return;
    }
    setGame({ ...game, eliminated: game.eliminated.slice(0, -1), pendingId: null, win: null });
    setScreen('vote');
  };

  const handleConfirmSave = async () => {
    if (!game || !game.win || game.savedRoundId) return;
    const round: Round = {
      id: `r-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 7)}`,
      timestamp: new Date().toISOString(),
      civilianWord: game.deal.civilianWord,
      undercoverWord: game.deal.undercoverWord,
      outcome: game.win.outcome,
      entries: winEntries(game.deal, game.win),
    };
    const nextRounds = [...rounds, round];

    // Update the UI immediately, then persist. If storage fails the round is
    // still kept in memory for this session and the user is told.
    setRounds(nextRounds);
    setSessionRoundIds((ids) => [...ids, round.id]);
    setGame({ ...game, savedRoundId: round.id, saveFailed: false });
    const ok = await persistence.saveRounds(nextRounds);
    if (!ok) {
      setGame((g) => (g && g.savedRoundId === round.id ? { ...g, saveFailed: true } : g));
      return;
    }
    void saveSuccess();
  };

  const handleDiscard = () => {
    setGame(null);
    setScreen('lobby');
  };

  const handlePlayAgain = () => {
    beginRound();
  };

  const handleBackToLobby = () => {
    setGame(null);
    setScreen('lobby');
  };

  /* ── Leaderboard & history ───────────────────────────────────────── */
  const handleResetScores = async () => {
    setRounds([]);
    setSessionRoundIds([]);
    setUsedKeys([]);
    setGame(null);
    await persistence.clearScores();
  };

  const handleDeleteLatest = async (roundId: string) => {
    const { rounds: next, removed } = removeLatestRound(rounds);
    if (!removed || removed.id !== roundId) return;
    setRounds(next);
    setSessionRoundIds((ids) => ids.filter((id) => id !== removed.id));
    await persistence.saveRounds(next);
  };

  /* ── Optional cloud backup for offline pass-and-play ─────────────── */
  const handleBackupToCloud = async (): Promise<string> => {
    let session = await getActiveCloudSession();
    if (!session) {
      session = await signInAnonymously(roster[0]?.name || 'Agent');
    }
    const saved = await uploadOfflineBackup({
      schemaVersion: persistence.SCHEMA_VERSION,
      players: roster,
      settings,
      rounds,
      usedWords: usedKeys,
    });
    const stamp = saved.updatedAt ? new Date(saved.updatedAt).toLocaleTimeString([], { hour: '2-digit', minute: '2-digit' }) : 'just now';
    return `Backed up ${rounds.length} round${rounds.length === 1 ? '' : 's'} (${stamp}).`;
  };

  const handleRestoreFromCloud = async (): Promise<string> => {
    const backup = await downloadOfflineBackup();
    if (!backup.exists) {
      return 'No cloud backup found for this profile yet.';
    }
    const version = backup.schemaVersion > 0 ? backup.schemaVersion : persistence.SCHEMA_VERSION;
    const restoredSettings = persistence.sanitizeSettings({ schemaVersion: version, data: backup.settings });
    const restoredPlayers = ensureRoster(
      persistence.sanitizePlayers({ schemaVersion: version, data: backup.players }),
      restoredSettings.playerCount,
    );
    const restoredRounds = persistence.sanitizeRounds({ schemaVersion: version, data: backup.rounds });
    const restoredUsed = persistence.sanitizeUsedWords({ schemaVersion: version, data: backup.usedWords });

    setSettings(restoredSettings);
    setRoster(restoredPlayers);
    setRounds(restoredRounds);
    setUsedKeys(restoredUsed);

    await Promise.all([
      persistence.saveSettings(restoredSettings),
      persistence.savePlayers(restoredPlayers),
      persistence.saveRounds(restoredRounds),
      persistence.saveUsedWords(restoredUsed),
    ]);
    return `Restored ${restoredRounds.length} round${restoredRounds.length === 1 ? '' : 's'} and ${restoredPlayers.length} players.`;
  };

  /* ── Phone behaviour: back button + hide when backgrounded ───────── */
  const handleBack = useCallback(() => {
    if (screen === 'pass' && game) {
      // Never reveal another player's role: back only hides the current card.
      if (game.revealed) {
        setGame({ ...game, revealed: false });
        return;
      }
      if (game.index > 0) {
        setGame({ ...game, index: game.index - 1, revealed: false, savedRoundId: null, saveFailed: false });
        return;
      }
      setGame(null);
      setScreen('lobby');
      return;
    }
    switch (screen) {
      case 'title':
        void exitApp();
        break;
      case 'lobby':
        setScreen('title');
        break;
      case 'discussion':
        if (game) {
          // Previous screen is the last player's hidden card.
          setGame({
            ...game,
            index: game.deal.playerIds.length - 1,
            revealed: false,
            savedRoundId: null,
            saveFailed: false,
          });
          setScreen('pass');
        } else {
          setScreen('lobby');
        }
        break;
      case 'vote':
        setScreen('discussion');
        break;
      case 'elimination':
        handleUndoElimination();
        break;
      case 'result':
        if (game?.savedRoundId) {
          setGame(null);
          setScreen('lobby');
        } else if (game?.pendingId) {
          setScreen('elimination');
        } else if (game) {
          setScreen('discussion');
        } else {
          setScreen('lobby');
        }
        break;
      case 'leaderboard':
      case 'history':
        setScreen('title');
        break;
      case 'online':
        // Keep the saved session; it resumes from the title button.
        exitOnline();
        break;
      default:
        setScreen('title');
    }
  }, [screen, game, exitOnline]);

  const handleHideCurrent = useCallback(() => {
    setGame((g) => (g && g.revealed ? { ...g, revealed: false } : g));
  }, []);

  const backRef = useRef(handleBack);
  const hideRef = useRef(handleHideCurrent);
  useEffect(() => {
    backRef.current = handleBack;
    hideRef.current = handleHideCurrent;
  }, [handleBack, handleHideCurrent]);

  useEffect(() => {
    let disposed = false;
    const handles: Array<{ remove: () => void | Promise<void> }> = [];

    // Android hardware back button (Capacitor App plugin).
    (async () => {
      try {
        const handle = await CapApp.addListener('backButton', () => backRef.current());
        if (disposed) void handle.remove();
        else handles.push(handle);
      } catch {
        /* not available in this environment */
      }
    })();

    // App going to the background on a phone.
    (async () => {
      try {
        const handle = await CapApp.addListener('appStateChange', (state) => {
          if (!state.isActive) hideRef.current();
        });
        if (disposed) void handle.remove();
        else handles.push(handle);
      } catch {
        /* not available in this environment */
      }
    })();

    // Browser tab hidden / phone screen locked.
    const onVisibility = () => {
      if (document.hidden) hideRef.current();
    };
    document.addEventListener('visibilitychange', onVisibility);

    return () => {
      disposed = true;
      document.removeEventListener('visibilitychange', onVisibility);
      for (const handle of handles) void handle.remove();
    };
  }, []);

  /* ── Render ──────────────────────────────────────────────────────── */
  let stage: ReactNode;

  if (screen === 'admin') {
    return (
      <AdminDashboard
        onExit={exitAdmin}
        onCatalogChanged={handleCatalogChanged}
        onThemeChanged={handleThemeChanged}
        onSpecialsChanged={handleSpecialsChanged}
      />
    );
  }

  if (!ready) {
    stage = (
      <div className="screen loading-screen">
        <img className="loading-screen__logo" src={logo} alt="Mr. White" draggable={false} />
        <p className="loading-screen__text">Opening the briefcase…</p>
      </div>
    );
  } else if (screen === 'title') {
    stage = (
      <TitleScreen
        onPlay={() => setScreen('lobby')}
        onOnline={() => setScreen('online')}
        onScores={() => setScreen('leaderboard')}
        onHistory={() => setScreen('history')}
        onAdmin={openAdmin}
        hasOnlineSession={hasOnlineSession}
        bannerText={activeTheme.bannerText}
        bannerEmoji={activeTheme.accentEmoji}
      />
    );
  } else if (screen === 'online') {
    stage = (
      <OnlineScreen
        inviteRoomCode={inviteRoomCode}
        onClearInvite={clearInvite}
        onExit={exitOnline}
      />
    );
  } else if (screen === 'lobby') {
    stage = (
      <LobbyScreen
        roster={roster}
        settings={settings}
        categories={activeCategories}
        specials={activeSpecials}
        onChangeSettings={handleChangeSettings}
        onRename={handleRename}
        onDeal={beginRound}
        onBack={() => setScreen('title')}
        onBackupToCloud={handleBackupToCloud}
        onRestoreFromCloud={handleRestoreFromCloud}
      />
    );
  } else if (screen === 'pass' && game) {
    const playerId = game.deal.playerIds[game.index];
    const rosterIdx = Math.max(0, roster.findIndex(p => p.id === playerId));
    const player: Player = roster.find((p) => p.id === playerId) ?? { id: playerId, name: playerName(roster, playerId) };
    const role = game.deal.roles.find((r) => r.playerId === playerId)?.role ?? 'civilian';
    const word = role === 'mrwhite' ? null : role === 'undercover' ? game.deal.undercoverWord : game.deal.civilianWord;
    stage = (
      <PassScreen
        key={`${playerId}-${game.index}`}
        player={player}
        rosterIndex={rosterIdx}
        step={game.index + 1}
        total={game.deal.playerIds.length}
        role={role}
        word={word}
        category={game.deal.category}
        revealed={game.revealed}
        onReveal={handleRevealCard}
        onNext={handleNextPlayer}
        onBack={handleBack}
      />
    );
  } else if (screen === 'discussion' && game) {
    const eliminatedIds = game.eliminated.map((entry) => entry.playerId);
    const starterId = activeStarter(game.deal, eliminatedIds);
    const starter: Player = roster.find((p) => p.id === starterId) ?? {
      id: starterId,
      name: playerName(roster, starterId),
    };
    const starterIdx = Math.max(0, roster.findIndex((p) => p.id === starter.id));
    stage = (
      <DiscussionScreen
        roundNumber={game.eliminated.length + 1}
        remaining={game.deal.playerIds.length - game.eliminated.length}
        starter={starter}
        starterIndex={starterIdx}
        onStartVoting={handleStartVoting}
        onBack={handleBack}
      />
    );
  } else if (screen === 'vote' && game) {
    const eliminatedIds = new Set(game.eliminated.map((entry) => entry.playerId));
    const players = game.deal.playerIds
      .filter((playerId) => !eliminatedIds.has(playerId))
      .map((playerId) => ({
        player: roster.find((p) => p.id === playerId) ?? { id: playerId, name: playerName(roster, playerId) },
        rosterIndex: Math.max(0, roster.findIndex((p) => p.id === playerId)),
      }));
    stage = (
      <VoteScreen roundNumber={game.eliminated.length + 1} players={players} onVote={handleVoteOut} onBack={handleBack} />
    );
  } else if (screen === 'elimination' && game?.pendingId) {
    const playerId = game.pendingId;
    const player: Player = roster.find((p) => p.id === playerId) ?? {
      id: playerId,
      name: playerName(roster, playerId),
    };
    const rosterIdx = Math.max(0, roster.findIndex((p) => p.id === playerId));
    const role =
      game.eliminated.find((entry) => entry.playerId === playerId)?.role ??
      game.deal.roles.find((assignment) => assignment.playerId === playerId)?.role ??
      'civilian';
    stage = (
      <EliminationScreen
        player={player}
        rosterIndex={rosterIdx}
        role={role}
        remaining={game.deal.playerIds.length - game.eliminated.length}
        onContinue={handleContinue}
        onGuessCorrect={handleGuessCorrect}
        onGuessWrong={handleContinue}
        onBack={handleBack}
      />
    );
  } else if (screen === 'result' && game?.win) {
    stage = (
      <ResultScreen
        deal={game.deal}
        roster={roster}
        win={game.win}
        saved={Boolean(game.savedRoundId)}
        saveFailed={game.saveFailed}
        onConfirm={() => void handleConfirmSave()}
        onDiscard={handleDiscard}
        onPlayAgain={handlePlayAgain}
        onBackToLobby={handleBackToLobby}
        onBack={handleBack}
      />
    );
  } else if (screen === 'leaderboard') {
    stage = (
      <LeaderboardScreen
        roster={roster}
        rounds={rounds}
        sessionRoundIds={sessionRoundIds}
        onResetScores={handleResetScores}
        onBack={() => setScreen('title')}
      />
    );
  } else if (screen === 'history') {
    stage = (
      <HistoryScreen
        rounds={rounds}
        roster={roster}
        onDeleteLatest={handleDeleteLatest}
        onBack={() => setScreen('title')}
      />
    );
  } else {
    stage = (
      <TitleScreen
        onPlay={() => setScreen('lobby')}
        onOnline={() => setScreen('online')}
        onScores={() => setScreen('leaderboard')}
        onHistory={() => setScreen('history')}
        onAdmin={openAdmin}
        hasOnlineSession={hasOnlineSession}
        bannerText={activeTheme.bannerText}
        bannerEmoji={activeTheme.accentEmoji}
      />
    );
  }

  const stageKey = screen === 'pass' && game ? `pass-${game.index}-${game.deal.pairKey}` : screen;

  return (
    <div className="app">
      <div className="bg-layer" aria-hidden="true" style={{ backgroundImage: `url(${bgShapes})` }} />
      <ThemeEffects style={activeTheme.particleStyle} />
      <div className="app__stage" key={stageKey}>
        {stage}
      </div>
      {lobbyError && screen === 'lobby' && (
        <div className="toast" role="alert">
          {lobbyError}
        </div>
      )}
    </div>
  );
}
