import { useCallback, useEffect, useRef, useState } from 'react';
import {
  HubConnectionBuilder,
  HubConnectionState,
  type HubConnection,
} from '@microsoft/signalr';
import {
  fetchPersistenceStatus,
  getActiveCloudSession,
  signInAnonymously,
  signOutCloud as signOutCloudRequest,
  updateCloudDisplayName,
} from './cloudApi';
import type { CloudProfile } from './cloudTypes';
import {
  ONLINE_BASE_URL,
  OnlineApiError,
  createRoom as createRoomRequest,
  fetchCategories as fetchCategoriesRequest,
  fetchState,
  joinRoom as joinRoomRequest,
  sendCommand,
} from './onlineApi';
import { isStaleVersion } from './onlineLogic';
import {
  clearOnlineSession,
  loadOnlineName,
  loadOnlineSession,
  saveOnlineName,
  saveOnlineSession,
} from './onlineStorage';
import type {
  OnlineCategories,
  OnlineCommand,
  OnlinePlayerView,
  OnlineSession,
} from './onlineTypes';

export type OnlineConnectionStatus =
  | 'idle'
  | 'connecting'
  | 'connected'
  | 'reconnecting'
  | 'offline';

export interface OnlineGameOptions {
  /** Valid invite room code from `?room=XXXX`, if opened via an invite link. */
  inviteRoomCode?: string | null;
}

export interface OnlineGameController {
  /** Initial load (name/categories/saved-session check) finished. */
  ready: boolean;
  /** A session exists on this device, even if restoring it failed. */
  hasSavedSession: boolean;
  /** Room code of the saved session on this device, if any. */
  savedRoomCode: string | null;
  /** Null means the entry screen should be shown. */
  view: OnlinePlayerView | null;
  status: OnlineConnectionStatus;
  busy: 'create' | 'join' | 'restore' | null;
  /** A command REST call is in flight. */
  pending: boolean;
  entryError: string | null;
  commandError: string | null;
  /** A saved session was rejected and removed; the entry screen shows a note. */
  restoredExpired: boolean;
  categories: OnlineCategories | null;
  savedName: string;
  cloudEnabled: boolean | null;
  cloudProfile: CloudProfile | null;
  cloudBusy: boolean;
  cloudError: string | null;
  signInCloud(name: string): Promise<void>;
  updateCloudName(name: string): Promise<void>;
  signOutCloud(): Promise<void>;
  createRoom(name: string): Promise<void>;
  joinRoom(code: string, name: string): Promise<void>;
  /** Retry restoring the saved session, e.g. after a network failure. */
  resume(): Promise<void>;
  command(action: OnlineCommand, body?: unknown): Promise<boolean>;
  clearCommandError(): void;
  /** Manual reconnect when the hub is offline. */
  reconnect(): Promise<void>;
  /** Stop the hub, forget the saved session, and return to the entry screen. */
  leave(): Promise<void>;
  /** Optional retry for a failed category load. */
  refreshCategories(): Promise<void>;
}

const HUB_URL = `${ONLINE_BASE_URL}/hubs/game`;

interface JoinRoomResult {
  ok: boolean;
  error: string | null;
}

function errorMessage(error: unknown): string {
  if (error instanceof Error && error.message) return error.message;
  return 'Something went wrong. Please try again.';
}

/**
 * Owns everything network-related for online play: saved session restore,
 * room create/join, the SignalR hub, and command calls. Screens only render
 * `view` and call the actions returned here.
 */
export function useOnlineGame(options: OnlineGameOptions = {}): OnlineGameController {
  const [ready, setReady] = useState(false);
  const [hasSavedSession, setHasSavedSession] = useState(false);
  const [savedRoomCode, setSavedRoomCode] = useState<string | null>(null);
  const [view, setView] = useState<OnlinePlayerView | null>(null);
  const [status, setStatus] = useState<OnlineConnectionStatus>('idle');
  const [busy, setBusy] = useState<'create' | 'join' | 'restore' | null>(null);
  const [pending, setPending] = useState(false);
  const [entryError, setEntryError] = useState<string | null>(null);
  const [commandError, setCommandError] = useState<string | null>(null);
  const [restoredExpired, setRestoredExpired] = useState(false);
  const [categories, setCategories] = useState<OnlineCategories | null>(null);
  const [savedName, setSavedName] = useState('');
  const [cloudEnabled, setCloudEnabled] = useState<boolean | null>(null);
  const [cloudProfile, setCloudProfile] = useState<CloudProfile | null>(null);
  const [cloudBusy, setCloudBusy] = useState(false);
  const [cloudError, setCloudError] = useState<string | null>(null);

  // Capture the deep-linked room once so clearing it later does not re-run startup.
  const initialInviteRef = useRef<string | null>(options.inviteRoomCode ?? null);

  // Refs keep long-lived hub callbacks and actions from reading stale state.
  const mountedRef = useRef(true);
  const generationRef = useRef(0);
  const connectionRef = useRef<HubConnection | null>(null);
  const sessionRef = useRef<OnlineSession | null>(null);
  const lastVersionRef = useRef(-1);
  const statusRef = useRef<OnlineConnectionStatus>('idle');

  const updateStatus = useCallback((next: OnlineConnectionStatus) => {
    statusRef.current = next;
    setStatus(next);
  }, []);

  /** Apply a state object unless it is older than what we already show. */
  const applyState = useCallback((next: OnlinePlayerView) => {
    if (!mountedRef.current) return;
    if (isStaleVersion(lastVersionRef.current, next.version)) return;
    lastVersionRef.current = next.version;
    setView(next);
  }, []);

  /** Forget the session locally and return to the entry screen with a note. */
  const expireSession = useCallback(
    async (message: string, markExpired: boolean) => {
      generationRef.current += 1;
      const connection = connectionRef.current;
      connectionRef.current = null;
      sessionRef.current = null;

      await clearOnlineSession();
      if (connection) {
        try {
          await connection.stop();
        } catch {
          /* already closed */
        }
      }

      if (!mountedRef.current) return;
      setHasSavedSession(false);
      setSavedRoomCode(null);
      setView(null);
      updateStatus('idle');
      setBusy(null);
      setPending(false);
      setEntryError(message);
      setCommandError(null);
      setRestoredExpired(markExpired);
      lastVersionRef.current = -1;
    },
    [updateStatus],
  );

  const stopCurrentHub = useCallback(async () => {
    generationRef.current += 1;
    const connection = connectionRef.current;
    connectionRef.current = null;
    if (connection) {
      try {
        await connection.stop();
      } catch {
        /* ignore stop failures while replacing a connection */
      }
    }
  }, []);

  /**
   * Start (if needed) and attach this connection to the room. Returns true
   * only when the hub is connected and JoinRoom succeeded.
   */
  const connectHub = useCallback(
    async (
      session: OnlineSession,
      connection: HubConnection,
      generation: number,
    ): Promise<boolean> => {
      const isCurrent = () =>
        mountedRef.current &&
        generationRef.current === generation &&
        connectionRef.current === connection;

      if (!isCurrent()) return false;
      updateStatus('connecting');

      try {
        if (connection.state === HubConnectionState.Disconnected) {
          await connection.start();
        } else if (connection.state !== HubConnectionState.Connected) {
          // Reconnecting/connecting connections cannot accept a new start call.
          updateStatus('offline');
          return false;
        }

        if (!isCurrent()) return false;
        updateStatus('connected');

        const result = await connection.invoke<JoinRoomResult>(
          'JoinRoom',
          session.roomCode,
          session.token,
        );
        if (!isCurrent()) return false;

        if (!result || result.ok !== true) {
          await expireSession(
            result?.error || 'Could not join the room. Please try again.',
            true,
          );
          return false;
        }
        return true;
      } catch (error) {
        if (!isCurrent()) return false;
        updateStatus('offline');
        setCommandError(errorMessage(error));
        return false;
      }
    },
    [expireSession, updateStatus],
  );

  const openHub = useCallback(
    async (session: OnlineSession) => {
      if (!mountedRef.current) return;

      const connection = new HubConnectionBuilder()
        .withUrl(HUB_URL)
        .withAutomaticReconnect()
        .build();

      generationRef.current += 1;
      const generation = generationRef.current;
      connectionRef.current = connection;

      const isCurrent = () =>
        mountedRef.current &&
        generationRef.current === generation &&
        connectionRef.current === connection;

      // Register every handler before start so no early push is missed.
      connection.on('StateMessage', (next: OnlinePlayerView) => {
        if (!isCurrent()) return;
        applyState(next);
      });

      connection.on('Kicked', (payload?: { message?: string }) => {
        if (!isCurrent()) return;
        void expireSession(
          payload?.message || 'You were removed from the room by the host.',
          false,
        );
      });

      connection.onreconnecting(() => {
        if (isCurrent()) updateStatus('reconnecting');
      });

      connection.onreconnected(() => {
        if (!isCurrent()) return;
        updateStatus('connected');
        void (async () => {
          try {
            const result = await connection.invoke<JoinRoomResult>(
              'JoinRoom',
              session.roomCode,
              session.token,
            );
            if (!isCurrent()) return;
            if (!result || result.ok !== true) {
              await expireSession(
                result?.error || 'Could not rejoin the room. Please try again.',
                true,
              );
            }
          } catch (error) {
            if (!isCurrent()) return;
            updateStatus('offline');
            setCommandError(errorMessage(error));
          }
        })();
      });

      connection.onclose(() => {
        if (isCurrent()) updateStatus('offline');
      });

      await connectHub(session, connection, generation);
    },
    [applyState, connectHub, expireSession, updateStatus],
  );

  /** Fetch fresh state; ignored when a newer push already arrived. */
  const refreshState = useCallback(
    async (session: OnlineSession) => {
      const next = await fetchState(session.roomCode, session.token);
      applyState(next);
    },
    [applyState],
  );

  const restoreSession = useCallback(
    async (session: OnlineSession) => {
      if (!mountedRef.current) return;
      sessionRef.current = session;
      setBusy('restore');
      setEntryError(null);
      setRestoredExpired(false);

      try {
        const state = await fetchState(session.roomCode, session.token);
        if (!mountedRef.current) return;
        lastVersionRef.current = state.version;
        setView(state);
        setHasSavedSession(true);
        setSavedRoomCode(session.roomCode);
        await stopCurrentHub();
        await openHub(session);
      } catch (error) {
        if (!mountedRef.current) return;
        if (
          error instanceof OnlineApiError &&
          (error.status === 401 || error.status === 404)
        ) {
          await expireSession(error.message, true);
        } else {
          // Network failure: keep the saved session so Resume can retry.
          sessionRef.current = session;
          setHasSavedSession(true);
          setSavedRoomCode(session.roomCode);
          setView(null);
          setEntryError(errorMessage(error));
          setRestoredExpired(false);
        }
      } finally {
        if (mountedRef.current) setBusy(null);
      }
    },
    [expireSession, openHub, stopCurrentHub],
  );

  const resume = useCallback(async () => {
    const saved = await loadOnlineSession();
    if (!mountedRef.current) return;
    if (!saved) {
      setHasSavedSession(false);
      setSavedRoomCode(null);
      setEntryError('No saved room was found. Create or join a room to play.');
      return;
    }
    setHasSavedSession(true);
    setSavedRoomCode(saved.roomCode);
    await restoreSession(saved);
  }, [restoreSession]);

  const refreshCategories = useCallback(async () => {
    try {
      const next = await fetchCategoriesRequest();
      if (mountedRef.current) setCategories(next);
    } catch {
      if (mountedRef.current) setCategories(null);
    }
  }, []);

  // Initial load: name, categories, and whether a session is saved. The
  // session restore may continue afterwards; `ready` only waits for this check.
  useEffect(() => {
    mountedRef.current = true;
    let alive = true;

    void (async () => {
      const [name, nextCategories, saved, persistenceStatus, cloudSession] = await Promise.all([
        loadOnlineName(),
        fetchCategoriesRequest().catch(() => null),
        loadOnlineSession(),
        fetchPersistenceStatus().catch(() => null),
        getActiveCloudSession().catch(() => null),
      ]);
      if (!alive) return;

      setCloudEnabled(persistenceStatus ? persistenceStatus.enabled : false);
      setCloudProfile(cloudSession ? cloudSession.profile : null);
      setSavedName(name || (cloudSession ? cloudSession.profile.displayName : ''));
      setCategories(nextCategories);
      setHasSavedSession(saved !== null);
      setSavedRoomCode(saved ? saved.roomCode : null);
      setReady(true);

      if (saved) {
        sessionRef.current = saved;
        const invite = initialInviteRef.current;
        // When an invite link targets a different room, keep the saved session
        // intact and let the player choose on the entry screen.
        const isDifferentInvite =
          invite !== null && saved.roomCode.trim().toUpperCase() !== invite;
        if (!isDifferentInvite) {
          await restoreSession(saved);
        }
      }
    })();

    return () => {
      alive = false;
      mountedRef.current = false;
      generationRef.current += 1;
      const connection = connectionRef.current;
      connectionRef.current = null;
      if (connection) {
        void connection.stop().catch(() => {
          /* page is going away */
        });
      }
    };
  }, [restoreSession]);

  /** Persist a fresh membership and switch the UI into the room. */
  const enterRoom = useCallback(
    async (session: OnlineSession, next: OnlinePlayerView) => {
      sessionRef.current = session;
      await saveOnlineSession(session);
      await saveOnlineName(session.name);
      if (!mountedRef.current) return;

      setSavedName(session.name);
      setHasSavedSession(true);
      setSavedRoomCode(session.roomCode);
      lastVersionRef.current = next.version;
      setView(next);
      setEntryError(null);
      setRestoredExpired(false);
    },
    [],
  );

  const createRoom = useCallback(
    async (name: string) => {
      const trimmed = name.trim();
      if (trimmed.length < 1 || trimmed.length > 20) {
        setEntryError('Enter a name between 1 and 20 characters.');
        return;
      }

      setBusy('create');
      setEntryError(null);
      setRestoredExpired(false);

      try {
        const cloudSession = await getActiveCloudSession().catch(() => null);
        const response = await createRoomRequest(trimmed, undefined, cloudSession?.accessToken);
        const session: OnlineSession = {
          roomCode: response.roomCode,
          playerId: response.playerId,
          token: response.token,
          name: trimmed,
        };
        await stopCurrentHub();
        await enterRoom(session, response.state);
        await openHub(session);
      } catch (error) {
        if (mountedRef.current) setEntryError(errorMessage(error));
      } finally {
        if (mountedRef.current) setBusy(null);
      }
    },
    [enterRoom, openHub, stopCurrentHub],
  );

  const joinRoom = useCallback(
    async (code: string, name: string) => {
      const trimmedCode = code.trim().toUpperCase();
      const trimmedName = name.trim();

      if (trimmedCode.length === 0) {
        setEntryError('Enter a room code.');
        return;
      }
      if (trimmedName.length < 1 || trimmedName.length > 20) {
        setEntryError('Enter a name between 1 and 20 characters.');
        return;
      }

      setBusy('join');
      setEntryError(null);
      setRestoredExpired(false);

      try {
        const cloudSession = await getActiveCloudSession().catch(() => null);
        const response = await joinRoomRequest(trimmedCode, trimmedName, cloudSession?.accessToken);
        const session: OnlineSession = {
          roomCode: response.roomCode,
          playerId: response.playerId,
          token: response.token,
          name: trimmedName,
        };
        await stopCurrentHub();
        await enterRoom(session, response.state);
        await openHub(session);
      } catch (error) {
        if (mountedRef.current) setEntryError(errorMessage(error));
      } finally {
        if (mountedRef.current) setBusy(null);
      }
    },
    [enterRoom, openHub, stopCurrentHub],
  );

  const command = useCallback(
    async (action: OnlineCommand, body?: unknown): Promise<boolean> => {
      const session = sessionRef.current;
      if (!session) {
        setCommandError('You are not in a room. Please create or join again.');
        return false;
      }

      setCommandError(null);
      setPending(true);

      try {
        await sendCommand(session.roomCode, session.token, action, body);
        if (!mountedRef.current) return true;

        // The hub usually pushes the new state. If it is down, fetch it so the
        // command still visibly takes effect.
        if (statusRef.current !== 'connected' || !connectionRef.current) {
          try {
            await refreshState(session);
          } catch (refreshError) {
            if (
              refreshError instanceof OnlineApiError &&
              (refreshError.status === 401 || refreshError.status === 404)
            ) {
              await expireSession(refreshError.message, true);
              return false;
            }
            // Otherwise the hub will catch up on reconnect.
          }
        }
        return true;
      } catch (error) {
        if (!mountedRef.current) return false;
        if (
          error instanceof OnlineApiError &&
          (error.status === 401 || error.status === 404)
        ) {
          await expireSession(error.message, true);
          return false;
        }
        setCommandError(errorMessage(error));
        return false;
      } finally {
        if (mountedRef.current) setPending(false);
      }
    },
    [expireSession, refreshState],
  );

  const clearCommandError = useCallback(() => setCommandError(null), []);

  const reconnect = useCallback(async () => {
    let session = sessionRef.current;
    if (!session) session = await loadOnlineSession();
    if (!session || !mountedRef.current) return;
    sessionRef.current = session;

    const existing = connectionRef.current;
    let connected = false;

    if (existing && existing.state === HubConnectionState.Disconnected) {
      connected = await connectHub(session, existing, generationRef.current);
    } else {
      await stopCurrentHub();
      await openHub(session);
      connected = statusRef.current === 'connected';
    }

    if (!connected || !mountedRef.current) return;

    // Pushes are not replayed, so fetch once after reconnecting.
    try {
      await refreshState(session);
    } catch (error) {
      if (!mountedRef.current) return;
      if (
        error instanceof OnlineApiError &&
        (error.status === 401 || error.status === 404)
      ) {
        await expireSession(error.message, true);
        return;
      }
      // The hub is connected; its next push will catch us up.
      setCommandError(errorMessage(error));
    }
  }, [connectHub, expireSession, openHub, refreshState, stopCurrentHub]);

  const leave = useCallback(async () => {
    generationRef.current += 1;
    const connection = connectionRef.current;
    const session = sessionRef.current;
    connectionRef.current = null;
    sessionRef.current = null;

    if (connection) {
      try {
        await connection.stop();
      } catch {
        /* nothing left to stop */
      }
    }
    if (session) {
      try {
        await sendCommand(session.roomCode, session.token, 'leave');
      } catch {
        /* still clear local session if offline or room already expired */
      }
    }
    await clearOnlineSession();

    if (!mountedRef.current) return;
    setHasSavedSession(false);
    setSavedRoomCode(null);
    setView(null);
    updateStatus('idle');
    setBusy(null);
    setPending(false);
    setEntryError(null);
    setCommandError(null);
    setRestoredExpired(false);
    lastVersionRef.current = -1;
  }, [updateStatus]);

  const signInCloud = useCallback(async (name: string) => {
    const trimmed = name.trim();
    if (trimmed.length < 1 || trimmed.length > 20) {
      setCloudError('Enter a name between 1 and 20 characters first.');
      return;
    }
    setCloudBusy(true);
    setCloudError(null);
    try {
      const session = await signInAnonymously(trimmed);
      await saveOnlineName(trimmed);
      if (!mountedRef.current) return;
      setCloudProfile(session.profile);
      setSavedName(trimmed);
    } catch (error) {
      if (mountedRef.current) setCloudError(errorMessage(error));
    } finally {
      if (mountedRef.current) setCloudBusy(false);
    }
  }, []);

  const updateCloudName = useCallback(async (name: string) => {
    const trimmed = name.trim();
    if (trimmed.length < 1 || trimmed.length > 20) {
      setCloudError('Enter a name between 1 and 20 characters.');
      return;
    }
    setCloudBusy(true);
    setCloudError(null);
    try {
      const session = await updateCloudDisplayName(trimmed);
      await saveOnlineName(trimmed);
      if (!mountedRef.current) return;
      setCloudProfile(session.profile);
      setSavedName(trimmed);
    } catch (error) {
      if (mountedRef.current) setCloudError(errorMessage(error));
    } finally {
      if (mountedRef.current) setCloudBusy(false);
    }
  }, []);

  const signOutCloud = useCallback(async () => {
    setCloudBusy(true);
    setCloudError(null);
    try {
      await signOutCloudRequest();
      if (mountedRef.current) setCloudProfile(null);
    } finally {
      if (mountedRef.current) setCloudBusy(false);
    }
  }, []);

  return {
    ready,
    hasSavedSession,
    savedRoomCode,
    view,
    status,
    busy,
    pending,
    entryError,
    commandError,
    restoredExpired,
    categories,
    savedName,
    cloudEnabled,
    cloudProfile,
    cloudBusy,
    cloudError,
    signInCloud,
    updateCloudName,
    signOutCloud,
    createRoom,
    joinRoom,
    resume,
    command,
    clearCommandError,
    reconnect,
    leave,
    refreshCategories,
  };
}
