import type { AppState, MatchResult, DayAttendanceRecord } from '../types/index.ts';

type Row = Record<string, unknown>;
const object = (v: unknown): v is Row => !!v && typeof v === 'object' && !Array.isArray(v);
const text = (v: unknown): v is string => typeof v === 'string' && v.length <= 10000;
const number = (v: unknown): v is number => typeof v === 'number' && Number.isFinite(v) && v >= 0;
const integer = (v: unknown): v is number => number(v) && Number.isInteger(v);
const list = (v: unknown, check: (item: unknown) => boolean): boolean => Array.isArray(v) && v.every(check);
const ids = (v: unknown): boolean => list(v, text) && new Set(v as string[]).size === (v as string[]).length;
const waitCounts = (map: unknown): map is Record<string, number> => object(map) &&
  Object.keys(map).length <= 200 &&
  Object.entries(map).every(([id, count]) => text(id) && integer(count) && (count as number) <= 999);
const person = (v: unknown): boolean => object(v) && text(v.id) && text(v.name);
const goal = (v: unknown): boolean => object(v) && text(v.id) && ['A', 'B'].includes(v.team as string) &&
  integer(v.minute) && number(v.timestamp) && (v.playerId === undefined || text(v.playerId)) &&
  (v.playerName === undefined || text(v.playerName));
const team = (v: unknown): v is Row => object(v) && text(v.name) && ids(v.playerIds) && integer(v.score);
const liveTeam = (v: unknown): boolean => team(v) && (v.name as string).length <= 120 &&
  (v.playerIds as string[]).length <= 6 && (v.score as number) <= 999 && integer(v.consecutiveMatches) &&
  v.consecutiveMatches <= 3 &&
  (v.participantIds === undefined || ids(v.participantIds));
const timer = (v: unknown): boolean => object(v) && integer(v.accumulatedSeconds) && typeof v.isRunning === 'boolean' &&
  (v.isRunning ? number(v.lastStartedAt) : v.lastStartedAt === null);

export function isMatchResult(v: unknown): v is MatchResult {
  return object(v) && text(v.id) && text(v.dayId) && text(v.playedAt) && number(v.timestamp) &&
    (v.durationSeconds === undefined || integer(v.durationSeconds)) && team(v.teamA) && team(v.teamB) &&
    list(v.teamA.playerNames, text) && list(v.teamB.playerNames, text) &&
    ['A', 'B', 'DRAW'].includes(v.winner as string) && list(v.goals, goal);
}

export function isAttendance(v: unknown): v is DayAttendanceRecord {
  return object(v) && text(v.dayId) && text(v.date) && typeof v.completed === 'boolean' &&
    list(v.confirmedPlayers, person) && list(v.presentPlayers, person);
}

export function mergeCachedHistory(cached: AppState, live: AppState, previousSnapshot?: AppState): AppState {
  if ((cached.historyEpoch ?? 'legacy') !== (live.historyEpoch ?? 'legacy')) return live;

  if (live === cached || (previousSnapshot && live === previousSnapshot)) return cached;
  const sameMatchHistory = live.matchHistory === previousSnapshot?.matchHistory || live.matchHistory.length === 0;
  const sameAttendanceHistory = live.attendanceHistory === previousSnapshot?.attendanceHistory || live.attendanceHistory.length === 0;

  return {
    ...live,
    lastMatchResult: live.lastMatchResult ?? cached.lastMatchResult ?? null,
    matchHistory: sameMatchHistory ? cached.matchHistory : [...new Map([...cached.matchHistory, ...live.matchHistory].map(match => [match.id, match])).values()]
      .sort((a, b) => b.timestamp - a.timestamp),
    attendanceHistory: sameAttendanceHistory ? cached.attendanceHistory : [...new Map([...cached.attendanceHistory, ...live.attendanceHistory]
      .map(record => [record.dayId, record])).values()]
      .sort((a, b) => b.dayId.localeCompare(a.dayId))
  };
}

export function readAppState(value: unknown): AppState {
  if (!object(value)) throw new Error('Dados da pelada inválidos.');
  const v = value;
  const settings = v.settings;
  const confirmed = (map: unknown) => object(map) && Object.entries(map).every(([id, p]) =>
    person(p) && object(p) && p.id === id && number(p.confirmedAt));
  const present = (p: unknown) => person(p) && object(p) && number(p.arrivedAt);
  const match = v.currentMatch;
  const validMatch = match === null || (object(match) && text(match.id) && liveTeam(match.teamA) &&
    liveTeam(match.teamB) && list(match.goals, goal) && timer(match.timer) &&
    (match.hasStarted === undefined || typeof match.hasStarted === 'boolean') &&
    (match.isFirstMatch === undefined || typeof match.isFirstMatch === 'boolean'));
  if (typeof v.dayActive !== 'boolean' || (v.dayActive ? !text(v.dayId) : v.dayId !== null) ||
      !object(v.players) || Object.keys(v.players).length > 200 || !Object.entries(v.players).every(([id, p]) => person(p) && object(p) && p.id === id &&
        number(p.createdAt) && (p.nickname === undefined || text(p.nickname)) &&
        (p.inactive === undefined || typeof p.inactive === 'boolean')) ||
      !confirmed(v.preparedConfirmed) || !confirmed(v.dayConfirmed) || !list(v.presentPlayers, present) ||
      (v.dayAttendees !== undefined && !list(v.dayAttendees, present)) || !ids(v.queue) ||
      (v.queueWaitCounts !== undefined && !waitCounts(v.queueWaitCounts)) ||
      !ids(v.hasPlayedToday) ||
      !validMatch || !list(v.matchHistory, isMatchResult) || !list(v.attendanceHistory, isAttendance) ||
      (v.lastMatchResult !== undefined && v.lastMatchResult !== null && !isMatchResult(v.lastMatchResult)) || !text(v.rules) ||
      (v.historyEpoch !== undefined && !text(v.historyEpoch)) || !object(settings) ||
      ![4, 5, 6].includes(settings.teamSize as number) || !integer(settings.matchDurationMinutes) ||
      settings.matchDurationMinutes < 5 || settings.matchDurationMinutes > 20 ||
      ![2, 3].includes(settings.maxConsecutiveMatches as number) || !integer(settings.maxConfirmed) ||
      settings.maxConfirmed < 1 || settings.maxConfirmed > 200) {
    throw new Error('Dados da pelada incompatíveis ou danificados. Não foi feita nenhuma alteração.');
  }
  const result = structuredClone(value) as unknown as AppState;
  if (result.presentPlayers.length > 200 || (result.dayAttendees?.length ?? 0) > 200 || result.queue.length > 200 ||
      result.hasPlayedToday.length > 200 || (result.currentMatch?.goals.length ?? 0) > 999) {
    throw new Error('Limite de jogadores ou eventos da partida atingido.');
  }
  if (result.currentMatch) {
    const allCourt = [...result.currentMatch.teamA.playerIds, ...result.currentMatch.teamB.playerIds];
    if (new Set(allCourt).size !== allCourt.length || allCourt.some(id => !result.players[id])) {
      throw new Error('Escalação inválida: jogador duplicado ou sem cadastro.');
    }
    for (const team of [result.currentMatch.teamA, result.currentMatch.teamB]) {
      if (team.name === 'Time Colete') team.name = 'Time Azul';
      if (team.name === 'Time Sem Colete' || team.name === 'Desafiante') team.name = 'Time Vermelho';
    }
    // Repair the old presence-removal bug without adding another queue entry.
    const court = [...result.currentMatch.teamA.playerIds, ...result.currentMatch.teamB.playerIds];
    result.queue = result.queue.filter(id => !court.includes(id));
    for (const id of court) {
      if (result.players[id] && !result.presentPlayers.some(p => p.id === id)) {
        result.presentPlayers.push({ id, name: result.players[id].name, arrivedAt: Date.now() });
      }
    }
  }
  result.dayAttendees = [...new Map([...(result.dayAttendees ?? []), ...result.presentPlayers].map(p => [p.id, p])).values()];
  return result;
}
