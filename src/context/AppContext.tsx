import React, { createContext, useContext, useState, useEffect, ReactNode, useRef } from 'react';
import { AppState, Goal, AppSettings } from '../types';
import {
  getInitialState,
  insertIntoQueueWithPriority,
  startInitialMatch,
  finishCurrentMatch,
  hasMatchStarted,
  setTimerRunning,
  swapPlayersBetweenTeams,
  substituteCourtPlayer,
  movePlayerToEndOfQueue,
  endPlayingDay,
  removePlayerPresence
} from '../utils/domain';
import type { NextMatchSelection } from '../utils/domain';
import { commitPelada, hasPreviousMatchOnDay, subscribePelada } from '../data/peladaStore';
import { mergeCachedHistory, readAppState } from '../utils/state';
import { isSessionUnlocked } from '../auth';
import { PasswordPromptModal } from '../components/PasswordPromptModal';
import { newTestDay, TEST_SESSION_KEY } from '../data/testSession';

const STORAGE_KEY = 'app_futsal_state_v1';

export type SyncStatus = 'synced' | 'syncing' | 'offline' | 'error';

interface AppContextType {
  testMode: boolean;
  switchMode: () => void;
  state: AppState;
  activeTab: 'court' | 'queue' | 'presence' | 'reports' | 'rules';
  syncStatus: SyncStatus;
  historyLoading: boolean;
  checkPreviousMatchOnDay: () => Promise<boolean | null>;
  setActiveTab: (tab: 'court' | 'queue' | 'presence' | 'reports' | 'rules') => void;
  // Day actions
  startDay: () => void;
  endDay: () => void;
  // Settings
  updateSettings: (newSettings: Partial<AppSettings>) => void;
  // Player management
  registerPlayer: (name: string, nickname?: string) => void;
  editPlayer: (id: string, name: string, nickname?: string) => void;
  togglePlayerInactive: (id: string) => void;
  deletePlayer: (id: string) => void;
  // Pre-list and check-in
  togglePreparedConfirmed: (playerId: string) => void;
  checkInPlayer: (playerId: string) => void;
  removePresence: (playerId: string) => void;
  deferPlayerInQueue: (playerId: string) => void;
  // Court / Match
  startInitialGame: () => void;
  addGoal: (team: 'A' | 'B', playerId?: string) => void;
  removeLastGoal: (team?: 'A' | 'B') => void;
  toggleTimer: (shouldRun?: boolean) => void;
  resetTimer: () => void;
  swapPlayers: (playerAId: string, playerBId: string) => void;
  substitutePlayer: (courtPlayerId: string, queuePlayerId: string) => void;
  confirmMatchResult: (penaltyWinner?: 'A' | 'B', selection?: NextMatchSelection, previousMatchExists?: boolean) => void;
  // Historical
  clearAllHistories: () => void;
  updateRules: (newRules: string) => void;
  resetToDemo: () => void;
}

const AppContext = createContext<AppContextType | undefined>(undefined);

export const AppProvider: React.FC<{ children: ReactNode; testMode: boolean; onModeChange: (active: boolean) => void }> = ({ children, testMode, onModeChange }) => {
  const [state, setState] = useState<AppState>(() => {
    try {
      const saved = testMode ? sessionStorage.getItem(TEST_SESSION_KEY) : localStorage.getItem(STORAGE_KEY);
      if (saved) return readAppState(JSON.parse(saved));
    } catch (error) { console.warn('Dados locais inválidos:', error); }
    return getInitialState();
  });
  const [activeTab, setActiveTab] = useState<'court' | 'queue' | 'presence' | 'reports' | 'rules'>('court');
  const [syncStatus, setSyncStatus] = useState<SyncStatus>('syncing');
  const [historyLoading, setHistoryLoading] = useState(false);
  const [error, setError] = useState('');
  const [adminAction, setAdminAction] = useState<{ title: string; run: () => void } | null>(null);
  const stateRef = useRef(state);
  const pending = useRef(0);
  const cached = useRef(true);
  const operations = useRef(Promise.resolve());
  const historySubscription = useRef<(active: boolean) => void>(() => {});
  const activeTabRef = useRef(activeTab);
  activeTabRef.current = activeTab;
  stateRef.current = state;

  useEffect(() => {
    if (testMode) return;
    const persist = () => {
      try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); }
      catch { setError('Não foi possível salvar uma cópia neste aparelho.'); }
    };
    const timeout = window.setTimeout(persist, 400);
    window.addEventListener('pagehide', persist);
    return () => { window.clearTimeout(timeout); window.removeEventListener('pagehide', persist); };
  }, [state, testMode]);

  useEffect(() => {
    if (testMode) return;
    let previousSnapshot: AppState | undefined;
    return subscribePelada((data, fromCache, historyReady) => {
      cached.current = fromCache;
      if (previousSnapshot !== data) {
        const merged = mergeCachedHistory(stateRef.current, data, previousSnapshot);
        previousSnapshot = data;
        stateRef.current = merged;
        setState(merged);
      }
      setHistoryLoading(activeTabRef.current === 'reports' && !historyReady);
      setSyncStatus(pending.current ? 'syncing' : fromCache ? 'offline' : 'synced');
    }, error => {
      console.warn('Falha de sincronização:', error);
      setSyncStatus('error');
      setError('Não foi possível carregar os dados da nuvem. Verifique a conexão e tente recarregar.');
    }, fromCache => {
      cached.current = fromCache;
      setSyncStatus(fromCache ? 'offline' : 'synced');
      if (!fromCache && activeTabRef.current === 'reports') setHistoryLoading(false);
    }, undefined, setHistoryActive => {
      historySubscription.current = setHistoryActive;
    });
  }, [testMode]);

  useEffect(() => {
    historySubscription.current(activeTab === 'reports');
    if (activeTab !== 'reports') setHistoryLoading(false);
  }, [activeTab]);

  const requestAdmin = (title: string, run: () => void, always = false) => {
    if (testMode || (!always && isSessionUnlocked())) run();
    else setAdminAction({ title, run });
  };

  const switchMode = () => {
    try {
      if (testMode) sessionStorage.removeItem(TEST_SESSION_KEY);
      else {
        localStorage.setItem(STORAGE_KEY, JSON.stringify(stateRef.current));
        sessionStorage.setItem(TEST_SESSION_KEY, JSON.stringify(newTestDay()));
      }
      onModeChange(!testMode);
    } catch { setError('Não foi possível trocar de ambiente. Verifique o armazenamento do navegador.'); }
  };

  const checkPreviousMatchOnDay = () => {
    const current = stateRef.current;
    return testMode ? Promise.resolve(current.matchHistory.some(match => match.dayId === current.dayId))
      : hasPreviousMatchOnDay(current);
  };

  const updateAndSync = (updater: (prev: AppState) => AppState,
    options: { admin?: boolean; clearHistory?: boolean; matchId?: string | null } = {}) => {
    if (testMode) {
      try {
        const next = readAppState(updater(stateRef.current));
        sessionStorage.setItem(TEST_SESSION_KEY, JSON.stringify(next));
        stateRef.current = next;
        setState(next);
        setError('');
      } catch (error) { setError(error instanceof Error ? error.message : 'Não foi possível salvar a simulação.'); }
      return;
    }
    if (options.admin && !isSessionUnlocked()) {
      requestAdmin('Autorização de administrador', () => updateAndSync(updater, options));
      return;
    }
    if (!navigator.onLine) {
      setSyncStatus('offline');
      setError('Sem conexão. Reconecte para registrar alterações; os dados salvos continuam disponíveis para consulta.');
      return;
    }
    const expected = stateRef.current;
    pending.current += 1;
    setSyncStatus('syncing');
    setError('');
    operations.current = operations.current.then(() => commitPelada(expected, updater, options))
      .then(() => { if (pending.current === 1) setSyncStatus(cached.current ? 'offline' : 'synced'); })
      .catch((error: unknown) => {
        console.warn('Não foi possível salvar:', error);
        setSyncStatus('error');
        const code = (error as { code?: string })?.code;
        setError(code === 'permission-denied' ? 'Ação não autorizada. Valide o acesso de administrador e tente novamente.'
          : code === 'unavailable' ? 'Sem conexão com o servidor. Reconecte e tente novamente.'
          : error instanceof Error ? error.message : 'Não foi possível salvar. Tente novamente.');
      }).finally(() => { pending.current -= 1; });
  };

  const updateMatchAndSync = (updater: (prev: AppState) => AppState) => {
    updateAndSync(updater, { matchId: stateRef.current.currentMatch?.id ?? null });
  };

  // Settings
  const updateSettings = (newSettings: Partial<AppSettings>) => {
    updateAndSync(prev => {
      if (prev.currentMatch && ((newSettings.teamSize !== undefined && newSettings.teamSize !== prev.settings.teamSize) ||
          (newSettings.maxConsecutiveMatches !== undefined && newSettings.maxConsecutiveMatches !== prev.settings.maxConsecutiveMatches))) {
        throw new Error('Altere o tamanho dos times e o limite de jogos antes do sorteio ou após finalizar o dia.');
      }
      return { ...prev, settings: { ...prev.settings, ...newSettings } };
    }, { admin: true });
  };

  const startDay = () => requestAdmin('Iniciar dia de pelada', () => {
    const dayId = `day-${new Date().toLocaleDateString('sv-SE')}-${crypto.randomUUID()}`;
    updateAndSync(prev => {
      if (prev.dayActive) return prev;
      return { ...prev, dayActive: true, dayId, dayConfirmed: { ...prev.preparedConfirmed },
        preparedConfirmed: {}, presentPlayers: [], dayAttendees: [], queue: [], hasPlayedToday: [], currentMatch: null };
    }, { admin: true });
  }, true);

  const endDay = () => requestAdmin('Finalizar dia de pelada', () => {
    updateAndSync(endPlayingDay, { admin: true });
  }, true);

  // Player registration
  const registerPlayer = (name: string, nickname?: string) => {
    if (!name.trim() || name.trim().length > 120 || (nickname?.length ?? 0) > 120) return;
    const id = `p_${crypto.randomUUID()}`;
    const newPlayer = {
      id,
      name: name.trim(),
      nickname: nickname?.trim() || undefined,
      createdAt: Date.now()
    };

    updateAndSync(prev => ({
      ...prev,
      players: { ...prev.players, [id]: newPlayer }
    }), { admin: true });
  };

  const editPlayer = (id: string, name: string, nickname?: string) => {
    updateAndSync(prev => {
      if (!prev.players[id] || !name.trim() || name.trim().length > 120 || (nickname?.length ?? 0) > 120) return prev;
      return {
        ...prev,
        players: {
          ...prev.players,
          [id]: {
            ...prev.players[id],
            name: name.trim(),
            nickname: nickname?.trim() || undefined
          }
        }
      };
    }, { admin: true });
  };

  const togglePlayerInactive = (id: string) => {
    updateAndSync(prev => {
      const player = prev.players[id];
      if (!player) return prev;
      return {
        ...prev,
        players: {
          ...prev.players,
          [id]: { ...player, inactive: !player.inactive }
        }
      };
    }, { admin: true });
  };

  const deletePlayer = (id: string) => {
    updateAndSync(prev => {
      if (prev.presentPlayers.some(p => p.id === id)) throw new Error('Retire a presença do jogador antes de excluir o cadastro.');
      if (prev.currentMatch && [prev.currentMatch.teamA, prev.currentMatch.teamB].some(team =>
        (team.participantIds ?? team.playerIds).includes(id))) {
        throw new Error('Aguarde finalizar a partida em que o jogador participou antes de excluir o cadastro.');
      }
      const nextPlayers = { ...prev.players };
      delete nextPlayers[id];
      return {
        ...prev,
        preparedConfirmed: Object.fromEntries(Object.entries(prev.preparedConfirmed).filter(([key]) => key !== id)),
        dayConfirmed: Object.fromEntries(Object.entries(prev.dayConfirmed).filter(([key]) => key !== id)),
        players: nextPlayers
      };
    }, { admin: true });
  };

  // Pre-list toggle
  const togglePreparedConfirmed = (playerId: string) => {
    updateAndSync(prev => {
      const targetMap = prev.dayActive ? prev.dayConfirmed : prev.preparedConfirmed;
      const isAlready = !!targetMap[playerId];
      const player = prev.players[playerId];
      if (!player) return prev;

      if (isAlready) {
        const updated = { ...targetMap };
        delete updated[playerId];
        return prev.dayActive
          ? { ...prev, dayConfirmed: updated }
          : { ...prev, preparedConfirmed: updated };
      } else {
        if (Object.keys(targetMap).length >= prev.settings.maxConfirmed) {
          throw new Error(`Limite de vagas atingido (${prev.settings.maxConfirmed} pessoas).`);
        }
        const updated = {
          ...targetMap,
          [playerId]: { id: player.id, name: player.name, confirmedAt: Date.now() }
        };
        return prev.dayActive
          ? { ...prev, dayConfirmed: updated }
          : { ...prev, preparedConfirmed: updated };
      }
    });
  };

  // Check-in (confirm arrival)
  const checkInPlayer = (playerId: string) => {
    updateAndSync(prev => {
      const player = prev.players[playerId];
      if (!player || player.inactive || !prev.dayActive) return prev;
      if (prev.presentPlayers.some(p => p.id === playerId)) return prev;

      const newPresent = [
        ...prev.presentPlayers,
        { id: player.id, name: player.name, arrivedAt: Date.now() }
      ];

      // If match is already running, insert into queue with priority for first-timers
      let newQueue = prev.queue;
      if (prev.currentMatch) {
        newQueue = insertIntoQueueWithPriority(prev.queue, playerId, prev.hasPlayedToday);
      }

      return {
        ...prev,
        presentPlayers: newPresent,
        dayAttendees: [...(prev.dayAttendees ?? prev.presentPlayers).filter(p => p.id !== playerId), newPresent[newPresent.length - 1]],
        queue: newQueue
      };
    });
  };

  const removePresence = (playerId: string) => {
    updateAndSync(prev => removePlayerPresence(prev, playerId));
  };

  // Defer player to end of queue
  const deferPlayerInQueue = (playerId: string) => {
    updateAndSync(prev => ({
      ...prev,
      queue: movePlayerToEndOfQueue(prev.queue, playerId)
    }));
  };

  // Start initial match
  const startInitialGame = () => {
    updateMatchAndSync(prev => prev.dayActive ? startInitialMatch(prev) : prev);
  };

  // Add goal
  const addGoal = (team: 'A' | 'B', playerId?: string) => {
    updateMatchAndSync(prev => {
      if (!prev.currentMatch) return prev;
      const roster = team === 'A' ? prev.currentMatch.teamA.playerIds : prev.currentMatch.teamB.playerIds;
      if (playerId && !roster.includes(playerId)) throw new Error('O jogador não está mais nesse time.');
      const playerName = playerId ? prev.players[playerId]?.name : undefined;
      const accumulated =
        prev.currentMatch.timer.accumulatedSeconds +
        (prev.currentMatch.timer.isRunning && prev.currentMatch.timer.lastStartedAt
          ? Math.max(0, Math.floor((Date.now() - prev.currentMatch.timer.lastStartedAt) / 1000))
          : 0);
      const minute = Math.floor(accumulated / 60) + 1;

      const newGoal: Goal = {
        id: `goal-${Date.now()}-${Math.random().toString(36).substring(2, 5)}`,
        team,
        playerId,
        playerName,
        minute,
        timestamp: Date.now()
      };

      const teamA = team === 'A'
        ? { ...prev.currentMatch.teamA, score: prev.currentMatch.teamA.score + 1 }
        : prev.currentMatch.teamA;
      const teamB = team === 'B'
        ? { ...prev.currentMatch.teamB, score: prev.currentMatch.teamB.score + 1 }
        : prev.currentMatch.teamB;

      return {
        ...prev,
        currentMatch: {
          ...prev.currentMatch,
          hasStarted: true,
          teamA,
          teamB,
          goals: [...prev.currentMatch.goals, newGoal]
        }
      };
    });
  };

  // Remove last goal (optionally scoped to a specific team)
  const removeLastGoal = (targetTeam?: 'A' | 'B') => {
    updateMatchAndSync(prev => {
      if (!prev.currentMatch || prev.currentMatch.goals.length === 0) return prev;

      let targetIndex = -1;
      if (targetTeam) {
        for (let i = prev.currentMatch.goals.length - 1; i >= 0; i--) {
          if (prev.currentMatch.goals[i].team === targetTeam) {
            targetIndex = i;
            break;
          }
        }
      } else {
        targetIndex = prev.currentMatch.goals.length - 1;
      }

      if (targetIndex === -1) return prev;

      const removedGoal = prev.currentMatch.goals[targetIndex];
      const newGoals = prev.currentMatch.goals.filter((_, i) => i !== targetIndex);

      const teamA = removedGoal.team === 'A'
        ? { ...prev.currentMatch.teamA, score: Math.max(0, prev.currentMatch.teamA.score - 1) }
        : prev.currentMatch.teamA;
      const teamB = removedGoal.team === 'B'
        ? { ...prev.currentMatch.teamB, score: Math.max(0, prev.currentMatch.teamB.score - 1) }
        : prev.currentMatch.teamB;

      return {
        ...prev,
        currentMatch: {
          ...prev.currentMatch,
          hasStarted: true,
          teamA,
          teamB,
          goals: newGoals
        }
      };
    });
  };

  const toggleTimer = (shouldRun?: boolean) => {
    updateMatchAndSync(prev => {
      if (!prev.currentMatch) return prev;
      return setTimerRunning(prev, shouldRun ?? !prev.currentMatch.timer.isRunning);
    });
  };

  const resetTimer = () => {
    updateMatchAndSync(prev => {
      if (!prev.currentMatch) return prev;
      return {
        ...prev,
        currentMatch: {
          ...prev.currentMatch,
          hasStarted: hasMatchStarted(prev.currentMatch),
          timer: {
            ...prev.currentMatch.timer,
            accumulatedSeconds: 0,
            lastStartedAt: prev.currentMatch.timer.isRunning ? Date.now() : null
          }
        }
      };
    });
  };

  const swapPlayers = (playerAId: string, playerBId: string) => {
    updateMatchAndSync(prev => {
      if (!prev.currentMatch) return prev;
      return {
        ...prev,
        currentMatch: swapPlayersBetweenTeams(prev.currentMatch, playerAId, playerBId)
      };
    });
  };

  const substitutePlayer = (courtPlayerId: string, queuePlayerId: string) => {
    updateMatchAndSync(prev => {
      if (!prev.currentMatch) return prev;
      const result = substituteCourtPlayer(
        prev.currentMatch,
        prev.queue,
        courtPlayerId,
        prev.hasPlayedToday,
        queuePlayerId
      );
      if (result.updatedMatch === prev.currentMatch) {
        throw new Error('A escalação ou a fila mudou. Escolha os jogadores novamente.');
      }
      return {
        ...prev,
        currentMatch: result.updatedMatch,
        queue: result.updatedQueue,
        hasPlayedToday: result.updatedHasPlayed
      };
    });
  };

  const confirmMatchResult = (penaltyWinner?: 'A' | 'B', selection?: NextMatchSelection, previousMatchExists?: boolean) => {
    updateMatchAndSync(prev => finishCurrentMatch(prev, penaltyWinner, selection, previousMatchExists));
  };

  const clearAllHistories = () => {
    updateAndSync(prev => ({
      ...prev,
      matchHistory: [],
      attendanceHistory: [],
      lastMatchResult: null
    }), { admin: true, clearHistory: true });
  };

  const updateRules = (newRules: string) => {
    updateAndSync(prev => ({
      ...prev,
      rules: newRules.slice(0, 10000)
    }), { admin: true });
  };

  const resetToDemo = () => {
    const initial = getInitialState();
    updateAndSync(() => initial, { admin: true, clearHistory: true });
  };

  return (
    <AppContext.Provider
      value={{
        testMode,
        switchMode,
        state,
        activeTab,
        syncStatus,
        historyLoading,
        checkPreviousMatchOnDay,
        setActiveTab,
        startDay,
        endDay,
        updateSettings,
        registerPlayer,
        editPlayer,
        togglePlayerInactive,
        deletePlayer,
        togglePreparedConfirmed,
        checkInPlayer,
        removePresence,
        deferPlayerInQueue,
        startInitialGame,
        addGoal,
        removeLastGoal,
        toggleTimer,
        resetTimer,
        swapPlayers,
        substitutePlayer,
        confirmMatchResult,
        clearAllHistories,
        updateRules,
        resetToDemo
      }}
    >
      {error && <div role="alert" className="fixed bottom-20 left-4 right-4 z-[70] mx-auto max-w-xl rounded-xl border border-rose-700 bg-rose-950 p-4 text-sm text-white shadow-xl">
        {error}<button className="ml-3 underline" onClick={() => setError('')}>Fechar</button>
      </div>}
      {children}
      {adminAction && <PasswordPromptModal title={adminAction.title}
        description="Informe a senha de administrador para continuar."
        onSuccess={() => { const action = adminAction; setAdminAction(null); action.run(); }}
        onClose={() => setAdminAction(null)} />}
    </AppContext.Provider>
  );
};

export const useApp = () => {
  const context = useContext(AppContext);
  if (!context) throw new Error('useApp must be used within an AppProvider');
  return context;
};
