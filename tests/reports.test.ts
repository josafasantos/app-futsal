import assert from 'node:assert/strict';
import test from 'node:test';
import type { DayAttendanceRecord, MatchResult } from '../src/types/index.ts';
import { filterReportHistory, parseAttendanceTimestamp } from '../src/utils/reports.ts';

function makeMatch(id: string, dayId: string, date: Date): MatchResult {
  return {
    id,
    dayId,
    playedAt: '20:00',
    timestamp: date.getTime(),
    teamA: { name: 'Time Azul', playerIds: ['p1'], playerNames: ['Lucas Silva'], score: 2 },
    teamB: { name: 'Time Vermelho', playerIds: ['p2'], playerNames: ['Gabriel Santos'], score: 1 },
    winner: 'A',
    goals: []
  };
}

function makeAttendance(dayId: string, dateStr: string): DayAttendanceRecord {
  return {
    dayId,
    date: dateStr,
    confirmedPlayers: [],
    presentPlayers: [{ id: 'p1', name: 'Lucas Silva' }],
    completed: true
  };
}

test('filterReportHistory handles all, last_day, last_month, and last_semester', () => {
  const now = new Date(2026, 11, 8, 15, 0, 0).getTime(); // 2026-12-08

  // 4 days ago (two matches on the same pelada day)
  const mRecent1 = makeMatch('m-recent-1', 'day-2026-12-04-a', new Date(2026, 11, 4, 20, 0, 0));
  const mRecent2 = makeMatch('m-recent-2', 'day-2026-12-04-a', new Date(2026, 11, 4, 20, 30, 0));
  // 20 days ago (within last month)
  const mMonth = makeMatch('m-month', 'day-2026-11-18-b', new Date(2026, 10, 18, 20, 0, 0));
  // 3 months ago (outside last month, within last semester)
  const mSemester = makeMatch('m-semester', 'day-2026-09-01-c', new Date(2026, 8, 1, 20, 0, 0));
  // 8 months ago (outside last semester)
  const mOld = makeMatch('m-old', 'day-2026-04-01-d', new Date(2026, 3, 1, 20, 0, 0));

  const matches = [mRecent1, mRecent2, mMonth, mSemester, mOld];
  const attendance = [
    makeAttendance('day-2026-12-04-a', '04/12/2026'),
    makeAttendance('day-2026-11-18-b', '18/11/2026'),
    makeAttendance('day-2026-09-01-c', '01/09/2026'),
    makeAttendance('day-2026-04-01-d', '01/04/2026')
  ];

  const all = filterReportHistory(matches, attendance, 'all', now);
  assert.equal(all.matches.length, 5);
  assert.equal(all.attendance.length, 4);

  // last_day selects the most recent pelada day (2026-12-04) even though it was 4 days ago
  const lastDay = filterReportHistory(matches, attendance, 'last_day', now);
  assert.deepEqual(lastDay.matches.map(m => m.id), ['m-recent-1', 'm-recent-2']);
  assert.deepEqual(lastDay.attendance.map(a => a.dayId), ['day-2026-12-04-a']);
  assert.equal(lastDay.description, 'Último dia (04/12/2026)');

  const lastMonth = filterReportHistory(matches, attendance, 'last_month', now);
  assert.deepEqual(lastMonth.matches.map(m => m.id), ['m-recent-1', 'm-recent-2', 'm-month']);
  assert.deepEqual(lastMonth.attendance.map(a => a.dayId), ['day-2026-12-04-a', 'day-2026-11-18-b']);

  const lastSemester = filterReportHistory(matches, attendance, 'last_semester', now);
  assert.deepEqual(lastSemester.matches.map(m => m.id), ['m-recent-1', 'm-recent-2', 'm-month', 'm-semester']);
  assert.deepEqual(lastSemester.attendance.map(a => a.dayId), ['day-2026-12-04-a', 'day-2026-11-18-b', 'day-2026-09-01-c']);
});

test('parseAttendanceTimestamp parses ISO dayId and legacy pt-BR date strings', () => {
  const fromDayId = parseAttendanceTimestamp(makeAttendance('day-2026-10-15-xyz', '15/10/2026'));
  assert.ok(fromDayId !== null);
  assert.equal(new Date(fromDayId).getFullYear(), 2026);
  assert.equal(new Date(fromDayId).getMonth(), 9);
  assert.equal(new Date(fromDayId).getDate(), 15);

  const fromLegacyDate = parseAttendanceTimestamp(makeAttendance('legacy-day-1', '20/05/2026'));
  assert.ok(fromLegacyDate !== null);
  assert.equal(new Date(fromLegacyDate).getFullYear(), 2026);
  assert.equal(new Date(fromLegacyDate).getMonth(), 4);
  assert.equal(new Date(fromLegacyDate).getDate(), 20);

  assert.equal(parseAttendanceTimestamp(makeAttendance('unknown', 'invalid')), null);
});
