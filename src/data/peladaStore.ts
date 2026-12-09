import { collection, doc, getDocs, getDocsFromServer, limit, onSnapshot, orderBy, query, runTransaction, where, writeBatch } from 'firebase/firestore';
import type { Firestore } from 'firebase/firestore';
import { adminDb, db } from '../firebase.ts';
import type { AppState, MatchResult, DayAttendanceRecord } from '../types/index.ts';
import { isAttendance, isMatchResult, readAppState } from '../utils/state.ts';

const DEFAULT_HISTORY_LIMIT = 300;
const HISTORY_PAGE_STEP = 300;

const clean = <T,>(value: T): T => JSON.parse(JSON.stringify(value));
const epochOf = (state: AppState) => state.historyEpoch ?? 'legacy';

export async function hasPreviousMatchOnDay(state: AppState, database: Firestore = db): Promise<boolean | null> {
  if (!state.dayId) return false;
  if (state.matchHistory.some(match => match.dayId === state.dayId)) return true;

  const history = collection(doc(database, 'peladas', 'current'), 'history');
  const matchesOnDay = query(history,
    where('epoch', '==', epochOf(state)),
    where('kind', '==', 'match'),
    where('record.dayId', '==', state.dayId),
    limit(1));
  let snapshot;
  try {
    snapshot = await getDocsFromServer(matchesOnDay);
  } catch {
    snapshot = await getDocs(matchesOnDay);
  }
  if (snapshot.empty && snapshot.metadata.fromCache) return null;
  return !snapshot.empty;
}

export function subscribePelada(onState: (state: AppState, cached: boolean, historyReady: boolean) => void, onError: (error: unknown) => void,
  onEmpty: (cached: boolean) => void = () => {}, database: Firestore = db,
  onHistoryActive: (setActive: (active: boolean) => void) => void = () => {},
  onHistoryMeta: (hasMore: boolean, loadMore: () => void) => void = () => {}) {
  const current = doc(database, 'peladas', 'current');
  const history = collection(current, 'history');
  let root: AppState | null = null;
  let epoch: string | null = null;
  let rootCached = true;
  let historyCached = true;
  let ready = false;
  let matches: MatchResult[] = [];
  let attendance: DayAttendanceRecord[] = [];
  let rootSignature = '';
  let inlineHistorySignature = '';
  let historyDirty = true;
  let historyActive = false;
  let historySubscribed = false;
  let historyLimit = DEFAULT_HISTORY_LIMIT;
  let hasMoreHistory = false;
  let combined: AppState | null = null;
  let mergedMatches: MatchResult[] = [];
  let mergedAttendance: DayAttendanceRecord[] = [];
  let stopHistory = () => {};
  const loadMore = () => {
    historyLimit += HISTORY_PAGE_STEP;
    if (historyActive && root && epoch) {
      stopHistory();
      stopHistory = () => {};
      historySubscribed = false;
      listenToHistory(epoch);
    }
  };
  const emit = () => {
    if (!root) return;
    if (historyDirty) {
      const matchMap = new Map([...root.matchHistory, ...matches].map(m => [m.id, m]));
      const attendanceMap = new Map([...root.attendanceHistory, ...attendance].map(a => [a.dayId, a]));
      mergedMatches = [...matchMap.values()].sort((a, b) => b.timestamp - a.timestamp);
      mergedAttendance = [...attendanceMap.values()].sort((a, b) => b.dayId.localeCompare(a.dayId));
      historyDirty = false;
      combined = null;
    }
    combined ??= { ...root, matchHistory: mergedMatches, attendanceHistory: mergedAttendance };
    // Live data can render before the history query finishes. Metadata-only events
    // reuse the state object so React and local storage do not process it again.
    const historyReady = !historyActive || (ready && (!historyCached || matches.length > 0 || attendance.length > 0));
    onHistoryMeta(hasMoreHistory, loadMore);
    onState(combined, rootCached, historyReady);
  };
  const listenToHistory = (targetEpoch: string) => {
    if (!historyActive || !root || epoch !== targetEpoch || historySubscribed) return;
    historySubscribed = true;
    const historyQuery = query(
      history,
      where('epoch', '==', targetEpoch),
      where('kind', '==', 'match'),
      orderBy('record.timestamp', 'desc'),
      limit(historyLimit)
    );
    stopHistory = onSnapshot(historyQuery, { includeMetadataChanges: true }, archive => {
      if (epoch !== targetEpoch) return;
      try {
        hasMoreHistory = archive.docs.length >= historyLimit;
        if (!ready || archive.docChanges().length > 0) {
          const nextMatches: MatchResult[] = [];
          const nextAttendance: DayAttendanceRecord[] = [];
          for (const item of archive.docs) {
            const data = item.data();
            if (data.kind === 'match' && isMatchResult(data.record)) nextMatches.push(data.record);
            else if (data.kind === 'attendance' && isAttendance(data.record)) nextAttendance.push(data.record);
            else throw new Error('Registro histórico inválido.');
          }
          matches = nextMatches; attendance = nextAttendance;
          historyDirty = true;
        }
        historyCached = archive.metadata.fromCache || archive.metadata.hasPendingWrites;
        ready = true;
        emit();
      } catch (error) { onError(error); }
    }, onError);
  };
  const setHistoryActive = (active: boolean) => {
    if (historyActive === active) return;
    historyActive = active;
    if (!active) {
      stopHistory();
      stopHistory = () => {};
      historySubscribed = false;
      return;
    }
    if (root && epoch) {
      emit();
      listenToHistory(epoch);
    }
  };
  onHistoryActive(setHistoryActive);
  const stop = onSnapshot(current, { includeMetadataChanges: true }, snapshot => {
    try {
      if (!snapshot.exists()) {
        onEmpty(snapshot.metadata.fromCache);
        return; // Only a password-authorized action can initialize the pelada.
      }
      const raw = snapshot.data();
      const signature = JSON.stringify(raw);
      if (!root || signature !== rootSignature) {
        root = readAppState(raw);
        rootSignature = signature;
        combined = null;
        const inlineSignature = JSON.stringify([root.matchHistory, root.attendanceHistory]);
        if (inlineSignature !== inlineHistorySignature) {
          inlineHistorySignature = inlineSignature;
          historyDirty = true;
        }
      }
      rootCached = snapshot.metadata.fromCache || snapshot.metadata.hasPendingWrites;
      const nextEpoch = epochOf(root);
      if (epoch !== nextEpoch) {
        stopHistory();
        stopHistory = () => {};
        historySubscribed = false;
        epoch = nextEpoch;
        ready = false;
        matches = []; attendance = [];
        historyDirty = true;
        emit();
        listenToHistory(nextEpoch);
      } else emit();
    } catch (error) { onError(error); }
  }, onError);
  return () => { stop(); stopHistory(); };
}

export async function commitPelada(
  fallback: AppState,
  updater: (previous: AppState) => AppState,
  options: { admin?: boolean; clearHistory?: boolean; matchId?: string | null } = {},
  database?: Firestore
) {
  const targetDb = database ?? (options.admin ? adminDb : db);
  const current = doc(targetDb, 'peladas', 'current');
  const history = collection(current, 'history');
  let oldEpoch: string | null = null;
  const newEpoch = crypto.randomUUID();
  await runTransaction(targetDb, async transaction => {
    const snapshot = await transaction.get(current);
    if (!snapshot.exists() && !options.admin) throw new Error('Peça ao administrador para iniciar o dia.');
    let previous: AppState;
    let recovered = false;
    if (snapshot.exists()) {
      try {
        previous = readAppState(snapshot.data());
      } catch (error) {
        if (options.admin && options.clearHistory) {
          const raw = snapshot.data() as { historyEpoch?: unknown } | undefined;
          previous = readAppState(fallback);
          if (typeof raw?.historyEpoch === 'string') previous.historyEpoch = raw.historyEpoch;
          recovered = true;
        } else {
          throw error;
        }
      }
    } else {
      previous = readAppState(fallback);
    }
    if (!recovered && previous.dayId !== fallback.dayId) throw new Error('O dia mudou em outro dispositivo. Confira os dados e tente novamente.');
    if (!recovered && 'matchId' in options && previous.currentMatch?.id !== (options.matchId ?? undefined)) {
      throw new Error('A partida mudou em outro dispositivo. Confira o placar e tente novamente.');
    }
    const updated = updater(previous);
    if (updated === previous) return;
    const next = readAppState(updated);
    let epoch = epochOf(previous);
    if (options.clearHistory) {
      oldEpoch = epoch;
      epoch = newEpoch;
      next.matchHistory = [];
      next.attendanceHistory = [];
    }
    const writeRecord = (kind: string, id: string, record: unknown) => {
      transaction.set(doc(history, `${epoch}_${kind}_${encodeURIComponent(id)}`), clean({ epoch, kind, record }));
    };
    const oldMatchIds = new Set(previous.matchHistory.map(m => m.id));
    const oldDayIds = new Set(previous.attendanceHistory.map(a => a.dayId));
    if (!options.clearHistory) {
      next.matchHistory.filter(m => !oldMatchIds.has(m.id)).forEach(m => writeRecord('match', m.id, m));
      next.attendanceHistory.filter(a => !oldDayIds.has(a.dayId)).forEach(a => writeRecord('attendance', a.dayId, a));
    }
    // Move legacy inline histories in small transactions, without dropping old records.
    const migratedMatches = options.admin && !options.clearHistory ? previous.matchHistory.slice(0, 100) : [];
    const migratedAttendance = options.admin && !options.clearHistory ? previous.attendanceHistory.slice(0, 100) : [];
    migratedMatches.forEach(m => writeRecord('match', m.id, m));
    migratedAttendance.forEach(a => writeRecord('attendance', a.dayId, a));
    const stored: AppState = { ...next, historyEpoch: epoch,
      matchHistory: options.clearHistory ? [] : previous.matchHistory.slice(migratedMatches.length),
      attendanceHistory: options.clearHistory ? [] : previous.attendanceHistory.slice(migratedAttendance.length)
    };
    if (previous.historyEpoch === undefined && !options.admin) delete stored.historyEpoch;
    transaction.set(current, clean(stored));
  });
  if (oldEpoch) {
    // The epoch change hides old records atomically. Remove them in bounded pages.
    while (true) {
      const old = await getDocs(query(history, where('epoch', '==', oldEpoch), limit(400)));
      if (old.empty) break;
      const batch = writeBatch(targetDb);
      old.docs.forEach(item => batch.delete(item.ref));
      await batch.commit();
      if (old.docs.length < 400) break;
    }
  }
}
