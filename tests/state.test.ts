import assert from 'node:assert/strict';
import test from 'node:test';
import { getInitialState, startInitialMatch } from '../src/utils/domain.ts';
import { readAppState } from '../src/utils/state.ts';

test('Valid saved state round-trips and malformed storage is rejected', () => {
  assert.equal(readAppState(getInitialState()).settings.teamSize, 5);
  for (const malformed of [null, {}, { ...getInitialState(), players: [] },
    { ...getInitialState(), settings: { ...getInitialState().settings, teamSize: 0 } },
    { ...getInitialState(), matchHistory: [{}] },
    { ...getInitialState(), queue: ['p1', 'p1'] },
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
