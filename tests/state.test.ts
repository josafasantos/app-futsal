import assert from 'node:assert/strict';
import test from 'node:test';
import { mergeCachedHistory, readAppState } from '../src/utils/state.ts';
import { finishCurrentMatch, getInitialState, startInitialMatch } from '../src/utils/domain.ts';

test('A live snapshot preserves the full offline history within its epoch', () => {
  let cached = getInitialState();
  cached.dayActive = true;
  cached.dayId = 'offline-history-day';
  cached.presentPlayers = Object.values(cached.players).slice(0, 10)
    .map(player => ({ id: player.id, name: player.name, arrivedAt: 1 }));
  cached = finishCurrentMatch(startInitialMatch(cached), 'A');
  cached.historyEpoch = 'same-epoch';

  const live = { ...cached, matchHistory: [], attendanceHistory: [] };
  const merged = mergeCachedHistory(cached, live);
  assert.equal(mergeCachedHistory(merged, live, live), merged);
  const next = mergeCachedHistory(merged, { ...live }, live);
  assert.equal(next.matchHistory, merged.matchHistory);
  assert.equal(next.attendanceHistory, merged.attendanceHistory);
  assert.equal(merged.matchHistory.length, cached.matchHistory.length);
  assert.equal(merged.matchHistory[0].id, cached.matchHistory[0].id);
  assert.equal(mergeCachedHistory(cached, cached), cached);
  const sameContent = mergeCachedHistory(cached, { ...cached, matchHistory: [...cached.matchHistory] });
  assert.deepEqual(sameContent.matchHistory, cached.matchHistory);
  const completed = finishCurrentMatch(startInitialMatch(cached), 'A');
  const liveAfterCompletion = { ...cached, lastMatchResult: completed.lastMatchResult };
  assert.equal(mergeCachedHistory(cached, liveAfterCompletion).lastMatchResult?.id, completed.lastMatchResult?.id);

  const cleared = { ...live, historyEpoch: 'new-epoch' };
  assert.equal(mergeCachedHistory(cached, cleared), cleared);
});

test('Valid saved state round-trips and malformed storage is rejected', () => {
  assert.equal(readAppState(getInitialState()).settings.teamSize, 5);
  for (const malformed of [null, {}, { ...getInitialState(), players: [] },
    { ...getInitialState(), settings: { ...getInitialState().settings, teamSize: 0 } },
    { ...getInitialState(), matchHistory: [{}] },
    { ...getInitialState(), queue: ['p1', 'p1'] },
    { ...getInitialState(), queueWaitCounts: { p1: -1 } },
    { ...getInitialState(), queueWaitCounts: { p1: 'bad' } },
    { ...getInitialState(), presentPlayers: [{ id: 'p1', name: null }] }]) {
    assert.throws(() => readAppState(malformed));
  }
});

test('Legacy court/queue duplicates are repaired without mutating stored input', () => {
  const initial = getInitialState();
  initial.dayActive = true;
  initial.dayId = 'legacy';
  initial.presentPlayers = Object.values(initial.players).slice(0, 11).map(p => ({ id: p.id, name: p.name, arrivedAt: 1 }));
  const state = startInitialMatch(initial);
  const id = state.currentMatch!.teamA.playerIds[0];
  state.queue.push(id);
  state.presentPlayers = state.presentPlayers.filter(p => p.id !== id);
  const recovered = readAppState(state);
  assert.ok(!recovered.queue.includes(id));
  assert.ok(recovered.presentPlayers.some(p => p.id === id));
  assert.ok(state.queue.includes(id));
});
