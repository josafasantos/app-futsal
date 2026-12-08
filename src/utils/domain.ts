import type { AppState, CurrentMatch, MatchResult, Player, PresentPlayer } from '../types/index.ts';

export function getCourtSides(match: CurrentMatch) {
  const color = (name: string) => name.toLowerCase().includes('azul') ? 'blue'
    : name.toLowerCase().includes('vermelh') ? 'red' : undefined;
  const a = color(match.teamA.name);
  const b = color(match.teamB.name);
  const blue: 'A' | 'B' = a !== b && (a === 'red' || b === 'blue') ? 'B' : 'A';
  const red = blue === 'A' ? 'B' : 'A';
  return { blue, red } as const;
}

const playerNameCollator = new Intl.Collator('pt-BR', { sensitivity: 'base' });

export function playersInAlphabeticalOrder(players: Record<string, Player>): Player[] {
  return Object.values(players).sort((a, b) =>
    playerNameCollator.compare(a.name, b.name) || (a.id < b.id ? -1 : a.id > b.id ? 1 : 0)
  );
}

export const DEFAULT_RULES = `REGRAS DA PELADA DE FUTSAL

1. CRITÉRIO DE JOGOS E RODÍZIO
- No primeiro jogo: o vencedor fica e o perdedor sai. Se empatar, é decidido no pênalti (quem vencer os pênaltis fica).
- A cada rodízio, um time permanece e o outro entra da fila. Se o vencedor atingir o limite de partidas, ele sai e o adversário permanece.
- Depois do primeiro jogo do dia, o empate termina sem pênaltis. Quem completou 2 jogos consecutivos sai. Quem jogou menos permanece.
- Quem já está na fila mantém sua posição. Quem sai vai para o fim da fila ordenado por mais partidas de espera acumuladas (desempatando por ordem de chegada).

2. DURAÇÃO E TEMPO
- Partidas cronometradas pelo app (padrão de 10 minutos corridos).
- O cronômetro pode ser pausado em paralisações demoradas.

3. PRIORIDADE NA FILA (PRIMEIRA PARTICIPAÇÃO)
- Quem chega e ainda não jogou no dia entra na fila na frente de quem já jogou.
- O botão de adiar (seta para baixo) empurra o jogador para o fim da fila voluntariamente mantendo a presença.

4. REGRAS DE QUADRA
- Laterais e escanteios cobrados exclusivamente com os pés e sobre a linha.
- Goleiro: sem recuo com as mãos. Tiro de meta com as mãos.
- Faltas: sem carrinho. Toda falta violenta ou antidesportiva resulta em tiro livre direto.
- Respeito mútuo e fair play acima de tudo!`;

export const INITIAL_DEMO_PLAYERS: Player[] = [
  { id: 'p1', name: 'Lucas Silva', nickname: 'Lucão', createdAt: 1 },
  { id: 'p2', name: 'Gabriel Santos', nickname: 'Gabi', createdAt: 2 },
  { id: 'p3', name: 'Matheus Oliveira', nickname: 'Theus', createdAt: 3 },
  { id: 'p4', name: 'Felipe Souza', nickname: 'Lipe', createdAt: 4 },
  { id: 'p5', name: 'Rafael Costa', nickname: 'Rafa', createdAt: 5 },
  { id: 'p6', name: 'Bruno Alves', nickname: 'Brunão', createdAt: 6 },
  { id: 'p7', name: 'Thiago Pereira', nickname: 'Thiaguinho', createdAt: 7 },
  { id: 'p8', name: 'Rodrigo Lima', nickname: 'Digo', createdAt: 8 },
  { id: 'p9', name: 'Leonardo Ribeiro', nickname: 'Léo', createdAt: 9 },
  { id: 'p10', name: 'Diego Ferreira', nickname: 'Dieguinho', createdAt: 10 },
  { id: 'p11', name: 'Vinicius Barbosa', nickname: 'Vini', createdAt: 11 },
  { id: 'p12', name: 'Eduardo Ramos', nickname: 'Dudu', createdAt: 12 },
  { id: 'p13', name: 'Guilherme Castro', nickname: 'Gui', createdAt: 13 },
  { id: 'p14', name: 'André Martins', nickname: 'Dedé', createdAt: 14 }
];

export function getInitialState(): AppState {
  const playersMap: Record<string, Player> = {};
  INITIAL_DEMO_PLAYERS.forEach(p => {
    playersMap[p.id] = p;
  });

  return {
    dayActive: false,
    dayId: null,
    players: playersMap,
    preparedConfirmed: {},
    dayConfirmed: {},
    presentPlayers: [],
    queue: [],
    queueWaitCounts: {},
    hasPlayedToday: [],
    currentMatch: null,
    matchHistory: [],
    attendanceHistory: [],
    lastMatchResult: null,
    rules: DEFAULT_RULES,
    settings: {
      teamSize: 5,
      matchDurationMinutes: 10,
      maxConsecutiveMatches: 2,
      maxConfirmed: 30
    }
  };
}

/**
 * Inserts a player into queue with priority for first-timers
 */
export function insertIntoQueueWithPriority(
  currentQueue: string[],
  playerId: string,
  hasPlayedToday: string[]
): string[] {
  // Already in queue? Return as is
  if (currentQueue.includes(playerId)) return currentQueue;

  const playerHasPlayed = hasPlayedToday.includes(playerId);

  // If already played today, goes directly to the very end
  if (playerHasPlayed) {
    return [...currentQueue, playerId];
  }

  // If hasn't played today, insert before the first player who HAS played today
  const firstPlayedIndex = currentQueue.findIndex(id => hasPlayedToday.includes(id));
  if (firstPlayedIndex === -1) {
    // No one in queue has played yet, so append to end of queue
    return [...currentQueue, playerId];
  }

  // Insert just before the first player who has played
  const newQueue = [...currentQueue];
  newQueue.splice(firstPlayedIndex, 0, playerId);
  return newQueue;
}

/**
 * Shuffle array utility (Fisher-Yates)
 */
export function shuffleArray<T>(array: T[]): T[] {
  const arr = [...array];
  for (let i = arr.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    [arr[i], arr[j]] = [arr[j], arr[i]];
  }
  return arr;
}

/**
 * Starts initial match of the day with lottery/shuffle
 */
export function startInitialMatch(state: AppState): AppState {
  if (state.currentMatch) return state;
  const teamSize = state.settings.teamSize;
  const needed = teamSize * 2;

  if (state.presentPlayers.length < needed) {
    throw new Error(`São necessários pelo menos ${needed} jogadores presentes para iniciar.`);
  }

  // First 2*teamSize players who arrived participate in initial draw
  const candidateIds = state.presentPlayers.slice(0, needed).map(p => p.id);
  const remainingPresentIds = state.presentPlayers.slice(needed).map(p => p.id);

  const shuffled = shuffleArray(candidateIds);
  const teamAPlayers = shuffled.slice(0, teamSize);
  const teamBPlayers = shuffled.slice(teamSize, needed);

  const currentMatch: CurrentMatch = {
    id: `match-${crypto.randomUUID()}`,
    isFirstMatch: state.hasPlayedToday.length === 0,
    teamA: {
      name: 'Time Azul',
      playerIds: teamAPlayers,
      score: 0,
      consecutiveMatches: 0
    },
    teamB: {
      name: 'Time Vermelho',
      playerIds: teamBPlayers,
      score: 0,
      consecutiveMatches: 0
    },
    goals: [],
    timer: {
      accumulatedSeconds: 0,
      lastStartedAt: null,
      isRunning: false
    }
  };

  return {
    ...state,
    currentMatch,
    queue: remainingPresentIds,
    queueWaitCounts: {}
  };
}

export function hasMatchStarted(match: CurrentMatch): boolean {
  return match.hasStarted === true || match.timer.isRunning || match.timer.accumulatedSeconds > 0 ||
    match.goals.length > 0 || match.teamA.score > 0 || match.teamB.score > 0;
}

export function setTimerRunning(state: AppState, shouldRun: boolean, now = Date.now()): AppState {
  const match = state.currentMatch;
  if (!match || match.timer.isRunning === shouldRun) return state;

  let accumulatedSeconds = match.timer.accumulatedSeconds;
  if (match.timer.isRunning && match.timer.lastStartedAt) {
    accumulatedSeconds += Math.max(0, Math.floor((now - match.timer.lastStartedAt) / 1000));
  }

  return {
    ...state,
    currentMatch: {
      ...match,
      hasStarted: true,
      timer: {
        ...match.timer,
        accumulatedSeconds,
        isRunning: shouldRun,
        lastStartedAt: shouldRun ? now : null
      }
    }
  };
}

export function participantsForResult(match: CurrentMatch, team: 'A' | 'B'): string[] {
  const a = match.teamA.participantIds ?? match.teamA.playerIds;
  const b = match.teamB.participantIds ?? match.teamB.playerIds;
  const all = [...new Set([...a, ...b, ...match.teamA.playerIds, ...match.teamB.playerIds])];
  // Players who changed teams receive the result of their final team, once.
  return all.filter(id => {
    const assigned = match.teamA.playerIds.includes(id) ? 'A'
      : match.teamB.playerIds.includes(id) ? 'B' : a.includes(id) ? 'A' : 'B';
    return assigned === team;
  });
}

export function requiresPenaltyDecision(state: AppState, previousMatchExists?: boolean): boolean {
  const match = state.currentMatch;
  if (!match || match.teamA.score !== match.teamB.score) return false;
  const currentParticipants = new Set([
    ...(match.teamA.participantIds ?? match.teamA.playerIds),
    ...(match.teamB.participantIds ?? match.teamB.playerIds)
  ]);
  const hasPlayedInAnEarlierMatch = state.hasPlayedToday.length > 0 &&
    (!hasMatchStarted(match) || state.hasPlayedToday.some(id => !currentParticipants.has(id)));
  const hasPriorMatch = previousMatchExists ?? (hasPlayedInAnEarlierMatch ||
    state.matchHistory.some(record => record.dayId === state.dayId));
  return match.isFirstMatch ?? (match.teamA.consecutiveMatches === 0 && match.teamB.consecutiveMatches === 0 &&
    !hasPriorMatch);
}

/**
 * Sorts exiting players by accumulated matches waited in queue (descending),
 * then by arrival order (ascending).
 */
export function sortExitingByWaitAndArrival(
  exitingIds: string[],
  waitCounts: Record<string, number>,
  presentPlayers: PresentPlayer[]
): string[] {
  const arrival = new Map(presentPlayers.map((p, index) => [p.id, { arrivedAt: p.arrivedAt, index }]));
  return [...exitingIds].sort((a, b) => {
    const waitDiff = (waitCounts[b] ?? 0) - (waitCounts[a] ?? 0);
    if (waitDiff !== 0) return waitDiff;
    const arrivalA = arrival.get(a);
    const arrivalB = arrival.get(b);
    const timeDiff = (arrivalA?.arrivedAt ?? Number.MAX_SAFE_INTEGER) - (arrivalB?.arrivedAt ?? Number.MAX_SAFE_INTEGER);
    if (timeDiff !== 0) return timeDiff;
    const indexDiff = (arrivalA?.index ?? Number.MAX_SAFE_INTEGER) - (arrivalB?.index ?? Number.MAX_SAFE_INTEGER);
    if (indexDiff !== 0) return indexDiff;
    return a < b ? -1 : a > b ? 1 : 0;
  });
}

export function planNextMatch(state: AppState, penaltyWinner?: 'A' | 'B', previousMatchExists?: boolean) {
  const match = state.currentMatch;
  if (!match) return null;

  const { blue, red } = getCourtSides(match);
  const blueTeam = blue === 'A' ? match.teamA : match.teamB;
  const redTeam = red === 'A' ? match.teamA : match.teamB;
  const { maxConsecutiveMatches, teamSize } = state.settings;
  const penalty = requiresPenaltyDecision(state, previousMatchExists);
  const win = blueTeam.score === redTeam.score ? undefined : blueTeam.score > redTeam.score ? blue : red;
  const winningSide = win ?? (penalty ? penaltyWinner ?? blue : undefined);
  let stayingSide = winningSide ?? (blueTeam.consecutiveMatches <= redTeam.consecutiveMatches ? blue : red);
  const preferredTeam = stayingSide === blue ? blueTeam : redTeam;
  if (preferredTeam.consecutiveMatches + 1 >= maxConsecutiveMatches) {
    stayingSide = stayingSide === blue ? red : blue;
  }
  const blueStays = stayingSide === blue;
  const redStays = !blueStays;
  const exiting = blueStays ? redTeam : blueTeam;
  const sortedExiting = sortExitingByWaitAndArrival(
    exiting.playerIds,
    state.queueWaitCounts ?? {},
    state.presentPlayers
  );
  const rotationQueue = [...state.queue, ...sortedExiting];
  const bluePlayers = blueStays ? blueTeam.playerIds : rotationQueue.slice(0, teamSize);
  const redPlayers = redStays ? redTeam.playerIds : rotationQueue.slice(0, teamSize);

  return {
    matchId: match.id,
    penalty,
    score: [blueTeam.score, redTeam.score],
    pool: [...rotationQueue, ...(blueStays ? bluePlayers : []), ...(redStays ? redPlayers : [])],
    blue: { playerIds: bluePlayers, stays: blueStays, consecutiveMatches: blueStays ? blueTeam.consecutiveMatches + 1 : 0 },
    red: { playerIds: redPlayers, stays: redStays, consecutiveMatches: redStays ? redTeam.consecutiveMatches + 1 : 0 }
  };
}

export type NextMatchPlan = NonNullable<ReturnType<typeof planNextMatch>>;
export type NextMatchSelection = {
  plan: NextMatchPlan;
  blue: string[];
  red: string[];
};

export function finishCurrentMatch(
  state: AppState,
  penaltyWinner?: 'A' | 'B',
  selection?: NextMatchSelection,
  previousMatchExists?: boolean
): AppState {
  const match = state.currentMatch;
  const plan = planNextMatch(state, penaltyWinner, previousMatchExists);
  if (!match || !plan) return state;
  if (selection && (JSON.stringify(selection.plan) !== JSON.stringify(plan) || (plan.penalty && !penaltyWinner))) {
    throw new Error('O placar ou a fila mudou. Confira a escalação antes de confirmar o resultado.');
  }

  const bluePlayers = selection?.blue ?? plan.blue.playerIds;
  const redPlayers = selection?.red ?? plan.red.playerIds;
  const players = [...bluePlayers, ...redPlayers];
  const chosen = new Set(players);
  if (selection && (
    bluePlayers.length !== plan.blue.playerIds.length || redPlayers.length !== plan.red.playerIds.length ||
    chosen.size !== players.length || players.some(id => !plan.pool.includes(id))
  )) {
    throw new Error('A próxima escalação contém jogadores repetidos ou indisponíveis. Confira a fila.');
  }

  let winner: 'A' | 'B' | 'DRAW';
  if (match.teamA.score > match.teamB.score) {
    winner = 'A';
  } else if (match.teamB.score > match.teamA.score) {
    winner = 'B';
  } else {
    winner = 'DRAW';
  }

  // Create match result record
  const getPlayerName = (id: string) => state.players[id]?.name || id;

  const durationSeconds =
    match.timer.accumulatedSeconds +
    (match.timer.isRunning && match.timer.lastStartedAt
      ? Math.max(0, Math.floor((Date.now() - match.timer.lastStartedAt) / 1000))
      : 0);

  const resultRecord: MatchResult = {
    id: match.id,
    dayId: state.dayId || 'day-unknown',
    playedAt: new Date().toLocaleTimeString('pt-BR', { hour: '2-digit', minute: '2-digit' }),
    timestamp: Date.now(),
    durationSeconds,
    teamA: {
      name: match.teamA.name,
      playerIds: participantsForResult(match, 'A'),
      playerNames: participantsForResult(match, 'A').map(getPlayerName),
      score: match.teamA.score
    },
    teamB: {
      name: match.teamB.name,
      playerIds: participantsForResult(match, 'B'),
      playerNames: participantsForResult(match, 'B').map(getPlayerName),
      score: match.teamB.score
    },
    winner,
    goals: match.goals
  };

  const nextMatch: CurrentMatch | null = bluePlayers.length || redPlayers.length ? {
    id: `match-${crypto.randomUUID()}`,
    isFirstMatch: false,
    teamA: { name: 'Time Azul', playerIds: bluePlayers, score: 0, consecutiveMatches: plan.blue.consecutiveMatches },
    teamB: { name: 'Time Vermelho', playerIds: redPlayers, score: 0, consecutiveMatches: plan.red.consecutiveMatches },
    goals: [],
    timer: { accumulatedSeconds: 0, lastStartedAt: null, isRunning: false }
  } : null;

  const nextWaitCounts: Record<string, number> = { ...(state.queueWaitCounts ?? {}) };
  for (const id of state.queue) {
    nextWaitCounts[id] = (nextWaitCounts[id] ?? 0) + 1;
  }

  return {
    ...state,
    currentMatch: nextMatch,
    lastMatchResult: resultRecord,
    queue: plan.pool.filter(id => !chosen.has(id)),
    queueWaitCounts: nextWaitCounts,
    hasPlayedToday: [...new Set([...state.hasPlayedToday, ...resultRecord.teamA.playerIds, ...resultRecord.teamB.playerIds])],
    matchHistory: [resultRecord, ...state.matchHistory]
  };
}

export function endPlayingDay(state: AppState): AppState {
  if (!state.dayActive || !state.dayId) return state;
  const match = state.currentMatch;
  const hasActivity = match && (match.goals.length > 0 || match.teamA.score > 0 || match.teamB.score > 0 ||
    match.timer.isRunning || match.timer.accumulatedSeconds > 0);
  // Save an active game; do not archive the untouched next fixture created by rotation.
  const finished = hasActivity ? finishCurrentMatch(state) : state;
  return {
    ...finished,
    dayActive: false, dayId: null, currentMatch: null,
    dayConfirmed: {}, presentPlayers: [], dayAttendees: [], queue: [], queueWaitCounts: {}, hasPlayedToday: [],
    attendanceHistory: [{
      dayId: state.dayId,
      date: new Date().toLocaleDateString('pt-BR'),
      confirmedPlayers: Object.values(state.dayConfirmed).map(({ id, name }) => ({ id, name })),
      presentPlayers: (state.dayAttendees ?? state.presentPlayers).map(({ id, name }) => ({ id, name })),
      completed: true
    }, ...state.attendanceHistory]
  };
}

export function removePlayerPresence(state: AppState, playerId: string): AppState {
  if (state.currentMatch && [...state.currentMatch.teamA.playerIds, ...state.currentMatch.teamB.playerIds].includes(playerId)) {
    throw new Error('Substitua o jogador em quadra antes de retirar sua presença.');
  }
  const nextWaitCounts = { ...(state.queueWaitCounts ?? {}) };
  delete nextWaitCounts[playerId];
  return {
    ...state,
    presentPlayers: state.presentPlayers.filter(p => p.id !== playerId),
    queue: state.queue.filter(id => id !== playerId),
    queueWaitCounts: nextWaitCounts
  };
}

/**
 * Swaps two players between Team A and Team B
 */
export function swapPlayersBetweenTeams(
  match: CurrentMatch,
  playerAId: string,
  playerBId: string
): CurrentMatch {
  if (!match.teamA.playerIds.includes(playerAId) || !match.teamB.playerIds.includes(playerBId)) {
    return match;
  }

  const newTeamAPlayers = match.teamA.playerIds.map(id => id === playerAId ? playerBId : id);
  const newTeamBPlayers = match.teamB.playerIds.map(id => id === playerBId ? playerAId : id);

  return {
    ...match,
    teamA: { ...match.teamA, playerIds: newTeamAPlayers, participantIds: [...new Set([...(match.teamA.participantIds ?? match.teamA.playerIds).filter(id => id !== playerAId), playerBId])] },
    teamB: { ...match.teamB, playerIds: newTeamBPlayers, participantIds: [...new Set([...(match.teamB.participantIds ?? match.teamB.playerIds).filter(id => id !== playerBId), playerAId])] }
  };
}

/**
 * Substitutes a court player with the selected player in queue.
 */
export function substituteCourtPlayer(
  match: CurrentMatch,
  queue: string[],
  courtPlayerId: string,
  hasPlayedToday: string[],
  subInPlayerId = queue[0]
): { updatedMatch: CurrentMatch; updatedQueue: string[]; updatedHasPlayed: string[] } {
  if (!queue.includes(subInPlayerId) || (!match.teamA.playerIds.includes(courtPlayerId) && !match.teamB.playerIds.includes(courtPlayerId))) {
    return { updatedMatch: match, updatedQueue: queue, updatedHasPlayed: hasPlayedToday };
  }

  if ([...match.teamA.playerIds, ...match.teamB.playerIds].includes(subInPlayerId)) {
    return { updatedMatch: match, updatedQueue: queue, updatedHasPlayed: hasPlayedToday };
  }
  const started = hasMatchStarted(match);
  const newHasPlayed = started ? [...new Set([...hasPlayedToday, courtPlayerId, subInPlayerId])] : hasPlayedToday;
  const newQueue = insertIntoQueueWithPriority(queue.filter(id => id !== subInPlayerId), courtPlayerId, newHasPlayed);
  const teamKey = match.teamA.playerIds.includes(courtPlayerId) ? 'teamA' : 'teamB';
  const otherKey = teamKey === 'teamA' ? 'teamB' : 'teamA';
  const team = match[teamKey];
  const otherTeam = match[otherKey];
  const playerIds = team.playerIds.map(id => id === courtPlayerId ? subInPlayerId : id);
  const participants = started ? [...new Set([...(team.participantIds ?? team.playerIds), subInPlayerId])] : playerIds;
  const updatedMatch = {
    ...match,
    [teamKey]: { ...team, playerIds, participantIds: participants },
    [otherKey]: {
      ...otherTeam,
      participantIds: started
        ? (otherTeam.participantIds ?? otherTeam.playerIds).filter(id => id !== subInPlayerId)
        : otherTeam.playerIds
    }
  };

  return {
    updatedMatch,
    updatedQueue: newQueue,
    updatedHasPlayed: newHasPlayed
  };
}

/**
 * Moves a player to the very end of the queue (voluntary deferral)
 */
export function movePlayerToEndOfQueue(queue: string[], playerId: string): string[] {
  if (!queue.includes(playerId)) return queue;
  return [...queue.filter(id => id !== playerId), playerId];
}
