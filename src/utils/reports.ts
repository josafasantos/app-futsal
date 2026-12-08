import type { DayAttendanceRecord, MatchResult } from '../types/index.ts';

export type ReportPeriod = 'last_day' | 'last_month' | 'last_semester' | 'all';

export const REPORT_PERIODS: { id: ReportPeriod; label: string }[] = [
  { id: 'last_day', label: 'Último dia' },
  { id: 'last_month', label: 'Último mês' },
  { id: 'last_semester', label: 'Último semestre' },
  { id: 'all', label: 'Tempo total' }
];

const ONE_DAY_MS = 86_400_000;

export function toLocalDateKey(timestamp: number): string {
  const date = new Date(timestamp);
  const year = date.getFullYear();
  const month = String(date.getMonth() + 1).padStart(2, '0');
  const day = String(date.getDate()).padStart(2, '0');
  return `${year}-${month}-${day}`;
}

export function parseDayIdDateKey(dayId: string): string | null {
  const match = /^day-(\d{4})-(\d{2})-(\d{2})\b/.exec(dayId);
  if (!match) return null;
  return `${match[1]}-${match[2]}-${match[3]}`;
}

function dateKeyToTimestamp(dateKey: string): number | null {
  const match = /^(\d{4})-(\d{2})-(\d{2})$/.exec(dateKey);
  if (!match) return null;
  const year = Number(match[1]);
  const month = Number(match[2]);
  const day = Number(match[3]);
  const parsed = new Date(year, month - 1, day, 12, 0, 0, 0);
  if (parsed.getFullYear() !== year || parsed.getMonth() !== month - 1 || parsed.getDate() !== day) {
    return null;
  }
  return parsed.getTime();
}

function formatDateKeyPtBr(dateKey: string): string | null {
  const timestamp = dateKeyToTimestamp(dateKey);
  return timestamp === null ? null : new Date(timestamp).toLocaleDateString('pt-BR');
}

export function parseAttendanceTimestamp(record: DayAttendanceRecord): number | null {
  const dayIdKey = parseDayIdDateKey(record.dayId);
  if (dayIdKey) {
    return dateKeyToTimestamp(dayIdKey);
  }
  const brMatch = /^(\d{1,2})\/(\d{1,2})\/(\d{4})$/.exec(record.date.trim());
  if (!brMatch) return null;
  const day = Number(brMatch[1]);
  const month = Number(brMatch[2]);
  const year = Number(brMatch[3]);
  const parsed = new Date(year, month - 1, day, 12, 0, 0, 0);
  if (parsed.getFullYear() !== year || parsed.getMonth() !== month - 1 || parsed.getDate() !== day) {
    return null;
  }
  return parsed.getTime();
}

export function getMatchDateKey(match: MatchResult): string | null {
  const dayIdKey = parseDayIdDateKey(match.dayId);
  if (dayIdKey) return dayIdKey;
  if (match.timestamp > ONE_DAY_MS) return toLocalDateKey(match.timestamp);
  return null;
}

function getMatchEffectiveTimestamp(match: MatchResult): number {
  if (match.timestamp > ONE_DAY_MS) return match.timestamp;
  const dayIdKey = parseDayIdDateKey(match.dayId);
  const parsed = dayIdKey ? dateKeyToTimestamp(dayIdKey) : null;
  return parsed ?? match.timestamp;
}

export function getPeriodStart(period: 'last_month' | 'last_semester', now: number): number {
  const date = new Date(now);
  const monthsToSubtract = period === 'last_month' ? 1 : 6;
  date.setMonth(date.getMonth() - monthsToSubtract);
  date.setHours(0, 0, 0, 0);
  return date.getTime();
}

export function filterReportHistory(
  matchHistory: MatchResult[],
  attendanceHistory: DayAttendanceRecord[],
  period: ReportPeriod,
  now = Date.now()
): { matches: MatchResult[]; attendance: DayAttendanceRecord[]; description: string } {
  if (period === 'all') {
    return {
      matches: matchHistory,
      attendance: attendanceHistory,
      description: 'Todo o histórico'
    };
  }

  if (period === 'last_day') {
    if (matchHistory.length === 0 && attendanceHistory.length === 0) {
      return {
        matches: [],
        attendance: [],
        description: 'Último dia de pelada'
      };
    }

    let latestMatch: MatchResult | null = null;
    let latestMatchTs = -Infinity;
    for (const match of matchHistory) {
      const ts = getMatchEffectiveTimestamp(match);
      if (ts > latestMatchTs) {
        latestMatchTs = ts;
        latestMatch = match;
      }
    }

    let latestAttendance: DayAttendanceRecord | null = null;
    let latestAttendanceTs = -Infinity;
    for (const record of attendanceHistory) {
      const ts = parseAttendanceTimestamp(record);
      const effectiveTs = ts ?? 0;
      if (!latestAttendance || effectiveTs > latestAttendanceTs) {
        latestAttendanceTs = effectiveTs;
        latestAttendance = record;
      }
    }

    const matchDateKey = latestMatch ? getMatchDateKey(latestMatch) : null;
    const attendanceDateKey = latestAttendance
      ? (parseDayIdDateKey(latestAttendance.dayId) ??
        (parseAttendanceTimestamp(latestAttendance) !== null
          ? toLocalDateKey(parseAttendanceTimestamp(latestAttendance)!)
          : null))
      : null;

    let targetDayId: string | null = null;
    let targetDateKey: string | null = null;
    let displayDate: string | null = null;

    const useAttendanceAsLatest =
      latestAttendance !== null &&
      (latestMatch === null ||
        (attendanceDateKey !== null &&
          matchDateKey !== null &&
          attendanceDateKey > matchDateKey) ||
        (attendanceDateKey !== null && matchDateKey === null && latestAttendanceTs > latestMatchTs));

    if (useAttendanceAsLatest && latestAttendance) {
      targetDayId = latestAttendance.dayId;
      targetDateKey = attendanceDateKey;
      displayDate =
        (targetDateKey ? formatDateKeyPtBr(targetDateKey) : null) ??
        latestAttendance.date;
    } else if (latestMatch) {
      targetDayId = latestMatch.dayId;
      targetDateKey = matchDateKey;
      displayDate = targetDateKey ? formatDateKeyPtBr(targetDateKey) : null;
    }

    const matches = matchHistory.filter(
      m => m.dayId === targetDayId || (targetDateKey !== null && getMatchDateKey(m) === targetDateKey)
    );
    const attendance = attendanceHistory.filter(a => {
      if (a.dayId === targetDayId) return true;
      if (targetDateKey === null) return false;
      if (parseDayIdDateKey(a.dayId) === targetDateKey) return true;
      const ts = parseAttendanceTimestamp(a);
      return ts !== null && toLocalDateKey(ts) === targetDateKey;
    });

    return {
      matches,
      attendance,
      description: displayDate ? `Último dia (${displayDate})` : 'Último dia de pelada'
    };
  }

  const cutoff = getPeriodStart(period, now);
  const matches = matchHistory.filter(m => getMatchEffectiveTimestamp(m) >= cutoff);
  const matchedDayIds = new Set(matches.map(m => m.dayId));
  const attendance = attendanceHistory.filter(a => {
    if (matchedDayIds.has(a.dayId)) return true;
    const ts = parseAttendanceTimestamp(a);
    return ts !== null && ts >= cutoff;
  });

  return {
    matches,
    attendance,
    description: `De ${new Date(cutoff).toLocaleDateString('pt-BR')} até hoje`
  };
}
