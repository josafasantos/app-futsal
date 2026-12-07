import assert from 'node:assert/strict';
import test from 'node:test';
import {
  getInitialState,
  insertIntoQueueWithPriority,
  startInitialMatch,
  finishCurrentMatch,
  setTimerRunning,
  planNextMatch,
  requiresPenaltyDecision,
  substituteCourtPlayer,
  getCourtSides,
  swapPlayersBetweenTeams,
  movePlayerToEndOfQueue,
  endPlayingDay,
  removePlayerPresence,
  playersInAlphabeticalOrder,
  sortExitingByWaitAndArrival
} from '../src/utils/domain.ts';

test('Timer start and pause commands are idempotent across concurrent devices', () => {
  const initial = activeDay(12);
  const started = setTimerRunning(initial, true, 1_000);
  const duplicateStart = setTimerRunning(started, true, 5_000);
  assert.equal(duplicateStart, started);
  assert.equal(duplicateStart.currentMatch!.timer.lastStartedAt, 1_000);

  const paused = setTimerRunning(duplicateStart, false, 6_500);
  const duplicatePause = setTimerRunning(paused, false, 9_000);
  assert.equal(duplicatePause, paused);
  assert.equal(paused.currentMatch!.timer.isRunning, false);
  assert.equal(paused.currentMatch!.timer.accumulatedSeconds, 5);
  assert.equal(paused.currentMatch!.timer.lastStartedAt, null);
});

test('Presence list sorts by name even after Firestore reorders the map after check-in', () => {
  const state = getInitialState();
  const originalKeys = Object.keys(state.players);
  const receivedPlayers = Object.fromEntries(Object.entries(state.players).sort(([a], [b]) => a < b ? -1 : a > b ? 1 : 0));
  assert.notDeepEqual(Object.keys(receivedPlayers), originalKeys, 'Reproduce the map-order change');
  const before = playersInAlphabeticalOrder(state.players).map(p => p.id);
  const after = playersInAlphabeticalOrder(receivedPlayers).map(p => p.id);
  assert.deepEqual(after, before);
  assert.equal(before[0], 'p14', 'André must appear under A');
  assert.deepEqual(Object.keys(state.players), originalKeys, 'Sorting must not mutate the stored map');
  state.presentPlayers = [{ id: 'p2', name: state.players.p2.name, arrivedAt: Date.now() }];
  assert.deepEqual(playersInAlphabeticalOrder(state.players).map(p => p.id), before);
});

test('Presence order treats names with different case and accents as equal and breaks ties by ID', () => {
  const players = getInitialState().players;
  const a = { ...players.p1, name: 'Éric' };
  const b = { ...players.p2, name: 'eric' };
  assert.deepEqual(playersInAlphabeticalOrder({ p2: b, p1: a }).map(p => p.id), ['p1', 'p2']);
  assert.deepEqual(playersInAlphabeticalOrder({ p1: a, p2: b }).map(p => p.id), ['p1', 'p2']);
});

test('Queue Priority: new arrival who hasn\'t played enters before players who already played', () => {
  const hasPlayed = ['p1', 'p2'];
  const currentQueue = ['p1', 'p2'];

  // p3 has NOT played today
  const newQueue = insertIntoQueueWithPriority(currentQueue, 'p3', hasPlayed);
  // p3 must be inserted before p1 and p2!
  assert.deepEqual(newQueue, ['p3', 'p1', 'p2']);

  // p4 has also NOT played today -> should be placed after p3, but before p1 and p2
  const updatedQueue = insertIntoQueueWithPriority(newQueue, 'p4', hasPlayed);
  assert.deepEqual(updatedQueue, ['p3', 'p4', 'p1', 'p2']);

  // p5 HAS played today -> goes straight to the end
  const queueWithP5 = insertIntoQueueWithPriority(updatedQueue, 'p5', [...hasPlayed, 'p5']);
  assert.deepEqual(queueWithP5, ['p3', 'p4', 'p1', 'p2', 'p5']);
});

function activeDay(count = 15) {
  const state = getInitialState();
  state.dayActive = true;
  state.dayId = 'day-audit';
  state.presentPlayers = Array.from({ length: count }, (_, i) => ({ id: `p${i + 1}`, name: `Player ${i + 1}`, arrivedAt: i + 1 }));
  state.dayAttendees = [...state.presentPlayers];
  return startInitialMatch(state);
}

test('Court player cannot leave presence and re-enter the queue', () => {
  const state = activeDay();
  const id = state.currentMatch!.teamA.playerIds[0];
  assert.throws(() => removePlayerPresence(state, id), /Substitua/);
  assert.ok(!state.queue.includes(id));
  assert.ok(state.presentPlayers.some(p => p.id === id));
});

test('End day saves an active game, including its score and attendance', () => {
  const state = activeDay();
  state.currentMatch!.teamA.score = 2;
  const ended = endPlayingDay(state);
  assert.equal(ended.currentMatch, null);
  assert.equal(ended.dayActive, false);
  assert.equal(ended.matchHistory.length, 1);
  assert.equal(ended.matchHistory[0].teamA.score, 2);
  assert.equal(ended.attendanceHistory[0].presentPlayers.length, 15);
  assert.equal(endPlayingDay(ended), ended);
});

test('End day saves a timed 0-0 game but skips the untouched next fixture', () => {
  let state = activeDay();
  state.currentMatch!.timer.accumulatedSeconds = 60;
  assert.equal(endPlayingDay(state).matchHistory.length, 1);
  state.currentMatch!.teamA.score = 1;
  state = finishCurrentMatch(state);
  assert.equal(endPlayingDay(state).matchHistory.length, 1);
});

test('A player who leaves the queue still receives attendance for the day', () => {
  const state = activeDay();
  const id = state.queue[0];
  const removed = removePlayerPresence(state, id);
  assert.ok(!removed.presentPlayers.some(p => p.id === id));
  assert.ok(endPlayingDay(removed).attendanceHistory[0].presentPlayers.some(p => p.id === id));
});

test('Substituted player and substitute both receive one match', () => {
  let state = activeDay();
  state.currentMatch!.timer = { accumulatedSeconds: 0, isRunning: true, lastStartedAt: Date.now() };
  const outgoing = state.currentMatch!.teamA.playerIds[0];
  const incoming = state.queue[0];
  const sub = substituteCourtPlayer(state.currentMatch!, state.queue, outgoing, state.hasPlayedToday);
  state = { ...state, currentMatch: sub.updatedMatch, queue: sub.updatedQueue, hasPlayedToday: sub.updatedHasPlayed };
  state.currentMatch!.teamA.score = 1;
  const result = finishCurrentMatch(state).matchHistory[0];
  assert.ok(result.teamA.playerIds.includes(outgoing));
  assert.ok(result.teamA.playerIds.includes(incoming));
  assert.equal(new Set([...result.teamA.playerIds, ...result.teamB.playerIds]).size, 11);
});

test('Team swaps assign one result per player, using final team', () => {
  const state = activeDay();
  const a = state.currentMatch!.teamA.playerIds[0];
  const b = state.currentMatch!.teamB.playerIds[0];
  state.currentMatch = swapPlayersBetweenTeams(state.currentMatch!, a, b);
  state.currentMatch.teamA.score = 1;
  const result = finishCurrentMatch(state).matchHistory[0];
  assert.ok(result.teamA.playerIds.includes(b));
  assert.ok(!result.teamA.playerIds.includes(a));
  assert.ok(result.teamB.playerIds.includes(a));
  assert.equal(new Set([...result.teamA.playerIds, ...result.teamB.playerIds]).size, 10);
});

test('Invalid substitution does not consume the queue', () => {
  const state = activeDay();
  const sub = substituteCourtPlayer(state.currentMatch!, state.queue, 'missing', state.hasPlayedToday);
  assert.deepEqual(sub.updatedQueue, state.queue);
  assert.deepEqual(sub.updatedMatch, state.currentMatch);
});

test('The red winner stays on the right throughout rotation, with its own lineup', () => {
  const state = activeDay(15);
  const redRoster = state.currentMatch!.teamB.playerIds;
  state.currentMatch!.teamB.score = 1;
  const next = finishCurrentMatch(state).currentMatch!;
  assert.deepEqual(getCourtSides(state.currentMatch!), { blue: 'A', red: 'B' });
  assert.deepEqual(getCourtSides(next), { blue: 'A', red: 'B' });
  assert.deepEqual(next.teamB.playerIds, redRoster);
  assert.equal(next.teamB.consecutiveMatches, 1);

  const legacyMatch = { ...state.currentMatch!, teamA: state.currentMatch!.teamB, teamB: state.currentMatch!.teamA };
  const legacyNext = finishCurrentMatch({ ...state, currentMatch: legacyMatch }).currentMatch!;
  assert.deepEqual(getCourtSides(legacyNext), { blue: 'A', red: 'B' });
  assert.deepEqual(legacyNext.teamB.playerIds, redRoster);
});

test('Choosing a player farther down the queue preserves the order of the other players', () => {
  const state = activeDay(15);
  const match = state.currentMatch!;
  const outgoing = match.teamB.playerIds[0];
  const incoming = state.queue[2];
  const result = substituteCourtPlayer(match, state.queue, outgoing, state.hasPlayedToday, incoming);
  assert.equal(result.updatedMatch.teamB.playerIds[0], incoming);
  assert.deepEqual(result.updatedMatch.teamA.playerIds, match.teamA.playerIds);
  assert.deepEqual(result.updatedQueue, [...state.queue.slice(0, 2), ...state.queue.slice(3), outgoing]);
  assert.ok(!result.updatedHasPlayed.includes(incoming));
  const stale = substituteCourtPlayer(match, state.queue.filter(id => id !== incoming), outgoing, state.hasPlayedToday, incoming);
  assert.equal(stale.updatedMatch, match);
});

test('A swapped player who later leaves the court keeps the result of the last team', () => {
  const state = activeDay();
  state.currentMatch!.timer.accumulatedSeconds = 60;
  const a = state.currentMatch!.teamA.playerIds[0];
  const b = state.currentMatch!.teamB.playerIds[0];
  state.currentMatch = swapPlayersBetweenTeams(state.currentMatch!, a, b);
  const sub = substituteCourtPlayer(state.currentMatch, state.queue, a, state.hasPlayedToday);
  state.currentMatch = sub.updatedMatch;
  state.queue = sub.updatedQueue;
  state.currentMatch.teamB.score = 1;
  const result = finishCurrentMatch(state).matchHistory[0];
  assert.ok(result.teamB.playerIds.includes(a));
  assert.ok(!result.teamA.playerIds.includes(a));
});

test('Three-game limit keeps the winner until its third game', () => {
  let state = activeDay(20);
  state.settings.maxConsecutiveMatches = 3;
  const original = state.currentMatch!.teamA.playerIds;
  for (let i = 0; i < 2; i++) {
    state.currentMatch!.teamA.score = 1;
    state = finishCurrentMatch(state);
    assert.deepEqual(state.currentMatch!.teamA.playerIds, original);
    assert.equal(state.currentMatch!.teamA.consecutiveMatches, i + 1);
  }
  state.currentMatch!.teamA.score = 1;
  state = finishCurrentMatch(state);
  assert.ok(original.every(id => state.queue.includes(id)));
});

test('Both teams debut and exactly one stays after every result for either match limit', () => {
  for (const limit of [2, 3] as const) {
    const initial = activeDay(20);
    initial.settings.maxConsecutiveMatches = limit;
    assert.equal(initial.currentMatch!.teamA.consecutiveMatches, 0);
    assert.equal(initial.currentMatch!.teamB.consecutiveMatches, 0);
    const outcomes = [[1, 0], [0, 1], [0, 0]];
    const checkRotation = (state: typeof initial, remaining: number) => {
      if (!remaining) return;
      for (const [a, b] of outcomes) {
        const match = state.currentMatch!;
        const scored = { ...state, currentMatch: { ...match, teamA: { ...match.teamA, score: a }, teamB: { ...match.teamB, score: b } } };
        const next = finishCurrentMatch(scored, match.isFirstMatch && a === b ? 'B' : undefined);
        const staying = next.currentMatch!.teamA.consecutiveMatches ? 'teamA' : 'teamB';
        const entering = staying === 'teamA' ? 'teamB' : 'teamA';
        assert.equal(next.currentMatch![staying].consecutiveMatches, match[staying].consecutiveMatches + 1);
        assert.ok(next.currentMatch![staying].consecutiveMatches < limit);
        assert.equal(next.currentMatch![entering].consecutiveMatches, 0);
        assert.deepEqual(next.currentMatch![staying].playerIds, match[staying].playerIds);
        assert.deepEqual(next.currentMatch![entering].playerIds, state.queue.slice(0, state.settings.teamSize));
        assert.deepEqual(
          next.queue.slice(-state.settings.teamSize),
          sortExitingByWaitAndArrival(match[entering].playerIds, state.queueWaitCounts ?? {}, state.presentPlayers)
        );
        checkRotation(next, remaining - 1);
      }
    };
    checkRotation(initial, 4);
  }
});

test('Initial Match: draws 2 teams of size 5 when 10+ present, remainder to queue', () => {
  const state = getInitialState();
  state.dayActive = true;
  state.dayId = 'day-1';
  state.settings.teamSize = 5;

  // Add 12 players
  state.presentPlayers = Array.from({ length: 12 }, (_, i) => ({
    id: `p${i + 1}`,
    name: `Player ${i + 1}`,
    arrivedAt: i + 1
  }));

  const nextState = startInitialMatch(state);
  assert.ok(nextState.currentMatch);
  assert.equal(nextState.currentMatch.teamA.playerIds.length, 5);
  assert.equal(nextState.currentMatch.teamB.playerIds.length, 5);
  assert.equal(nextState.queue.length, 2);
  assert.deepEqual(nextState.hasPlayedToday, []);
});

test('Rotation: Winner stays for 2nd match, loser exits to end of queue', () => {
  let state = getInitialState();
  state.dayActive = true;
  state.dayId = 'day-1';
  state.settings.teamSize = 5;
  state.settings.maxConsecutiveMatches = 2;

  state.presentPlayers = Array.from({ length: 15 }, (_, i) => ({
    id: `p${i + 1}`,
    name: `Player ${i + 1}`,
    arrivedAt: i + 1
  }));

  state = startInitialMatch(state);
  // Team A: 5 players, Team B: 5 players, Queue: p11, p12, p13, p14, p15 (5 players)
  assert.ok(state.currentMatch);

  const teamAPlayers = [...state.currentMatch.teamA.playerIds];
  const teamBPlayers = [...state.currentMatch.teamB.playerIds];

  // Team A scores 2, Team B scores 1
  state.currentMatch.teamA.score = 2;
  state.currentMatch.teamB.score = 1;

  // Finish match 1
  state = finishCurrentMatch(state);

  // Check match history recorded with durationSeconds
  assert.equal(state.matchHistory.length, 1);
  assert.ok(state.matchHistory[0].durationSeconds !== undefined);

  // Team A won and was on match 0 -> now on match 1 (consecutiveMatches: 1)
  assert.ok(state.currentMatch);
  assert.equal(state.currentMatch.teamA.consecutiveMatches, 1);
  assert.deepEqual(state.currentMatch.teamA.playerIds, teamAPlayers);

  // Team B lost -> must be at the end of the queue, ordered by wait count and arrival
  assert.equal(state.queue.length, 5);
  assert.deepEqual(state.queue, sortExitingByWaitAndArrival(teamBPlayers, {}, state.presentPlayers));
});

test('Rotation: Team exits on reaching 2 consecutive matches even if they win again', () => {
  let state = getInitialState();
  state.dayActive = true;
  state.dayId = 'day-1';
  state.settings.teamSize = 5;
  state.settings.maxConsecutiveMatches = 2;

  // 20 players = 4 teams (A, B, C, D)
  state.presentPlayers = Array.from({ length: 20 }, (_, i) => ({
    id: `p${i + 1}`,
    name: `Player ${i + 1}`,
    arrivedAt: i + 1
  }));

  state = startInitialMatch(state);
  const teamAPlayers = [...state.currentMatch!.teamA.playerIds];

  // Match 1: Team A wins
  state.currentMatch!.teamA.score = 3;
  state.currentMatch!.teamB.score = 0;
  state = finishCurrentMatch(state);

  // Match 2: Team A plays their 2nd match and wins again
  assert.equal(state.currentMatch!.teamA.consecutiveMatches, 1);
  state.currentMatch!.teamA.score = 2;
  state.currentMatch!.teamB.score = 1;
  state = finishCurrentMatch(state);

  // Because maxConsecutiveMatches = 2, Team A must EXIT after 2nd match!
  // Team A cannot be teamA or teamB in match 3 (which will be Team D vs Team B)
  assert.ok(state.currentMatch);
  assert.ok(!state.currentMatch.teamA.playerIds.some(id => teamAPlayers.includes(id)));
  assert.ok(!state.currentMatch.teamB.playerIds.some(id => teamAPlayers.includes(id)));
  // In the queue, Team A must be present waiting their turn
  assert.ok(teamAPlayers.every(id => state.queue.includes(id)));
});

test('Draw handling: team with 2 matches exits; team on 1st match stays', () => {
  let state = getInitialState();
  state.dayActive = true;
  state.dayId = 'day-1';
  state.settings.teamSize = 5;
  state.settings.maxConsecutiveMatches = 3;

  state.presentPlayers = Array.from({ length: 15 }, (_, i) => ({
    id: `p${i + 1}`,
    name: `Player ${i + 1}`,
    arrivedAt: i + 1
  }));

  state = startInitialMatch(state);
  // Match 1: Team A wins
  state.currentMatch!.teamA.score = 2;
  state.currentMatch!.teamB.score = 0;
  state = finishCurrentMatch(state);

  // Match 2: Team A has 1 match played; Challenger (Team B) has 0 matches played
  assert.equal(state.currentMatch!.teamA.consecutiveMatches, 1);
  assert.equal(state.currentMatch!.teamB.consecutiveMatches, 0);

  // Both tie 1 x 1!
  state.currentMatch!.teamA.score = 1;
  state.currentMatch!.teamB.score = 1;

  // By rule "joga 2 jogos e sai": Team A has now completed 2 matches and exits!
  // Team B (challenger) was only on match 1, so Team B STAYS!
  const teamBChallengerIds = [...state.currentMatch!.teamB.playerIds];
  state = finishCurrentMatch(state);

  assert.ok(state.currentMatch);
  assert.deepEqual(state.currentMatch.teamB.playerIds, teamBChallengerIds);
  assert.equal(state.currentMatch.teamB.consecutiveMatches, 1);
  assert.equal(state.matchHistory[0].winner, 'DRAW');
});

test('First match draw: winner decided by penalties', () => {
  let state = getInitialState();
  state.dayActive = true;
  state.dayId = 'day-1';
  state.settings.teamSize = 5;
  state.settings.maxConsecutiveMatches = 2;

  state.presentPlayers = Array.from({ length: 15 }, (_, i) => ({
    id: `p${i + 1}`,
    name: `Player ${i + 1}`,
    arrivedAt: i + 1
  }));

  state = startInitialMatch(state);
  // Match 1 ties 2 x 2
  state.currentMatch!.teamA.score = 2;
  state.currentMatch!.teamB.score = 2;

  const teamBPlayers = [...state.currentMatch!.teamB.playerIds];

  // Team B wins penalties
  state = finishCurrentMatch(state, 'B');

  // Team B stays with 1 consecutive match; Team A went to queue
  assert.ok(state.currentMatch);
  assert.deepEqual(state.currentMatch.teamB.playerIds, teamBPlayers);
  assert.equal(state.currentMatch.teamB.consecutiveMatches, 1);
});

test('A later draw offers no penalties even when both lineups just entered', () => {
  const state = activeDay(20);
  state.currentMatch!.teamB.score = 1;
  const second = finishCurrentMatch(state);
  const challenger = second.currentMatch!.teamA.playerIds;
  const nextInLine = second.queue.slice(0, second.settings.teamSize);
  second.currentMatch!.teamB.score = 1;
  const third = finishCurrentMatch(second);
  assert.deepEqual(third.currentMatch!.teamA.playerIds, challenger);
  assert.deepEqual(third.currentMatch!.teamB.playerIds, nextInLine);
  assert.equal(third.currentMatch!.teamA.consecutiveMatches, 1);
  assert.equal(third.currentMatch!.teamB.consecutiveMatches, 0);
  assert.equal(requiresPenaltyDecision(third), false);

  // Legacy rotations could replace both teams when the winner reached the limit.
  const oldMatch = { ...third.currentMatch!, teamA: { ...third.currentMatch!.teamA, consecutiveMatches: 0 } };
  delete oldMatch.isFirstMatch;
  assert.equal(requiresPenaltyDecision({ ...third, currentMatch: oldMatch }), false);
  assert.equal(requiresPenaltyDecision({ ...third, currentMatch: oldMatch, matchHistory: [] }), false,
    'The day-local played-player list identifies an earlier game without loading reports');
  assert.equal(requiresPenaltyDecision({ ...third, currentMatch: oldMatch, matchHistory: [] }, true), false,
    'A targeted legacy lookup confirms that an earlier game was archived');
  assert.equal(requiresPenaltyDecision({ ...third, currentMatch: oldMatch, matchHistory: [] }, false), true,
    'A targeted legacy lookup confirms that no earlier game exists');
  const legacyState = { ...third, currentMatch: oldMatch, matchHistory: [] };
  const checkedPlan = planNextMatch(legacyState, undefined, true)!;
  assert.equal(checkedPlan.penalty, false);
  const finalized = finishCurrentMatch(legacyState, undefined, {
    plan: checkedPlan,
    blue: checkedPlan.blue.playerIds,
    red: checkedPlan.red.playerIds
  }, true);
  assert.ok(finalized.matchHistory.length > 0);

  const fourth = finishCurrentMatch(third);
  assert.deepEqual(fourth.currentMatch!.teamA.playerIds, third.queue.slice(0, third.settings.teamSize));
  assert.deepEqual(fourth.currentMatch!.teamB.playerIds, third.currentMatch!.teamB.playerIds);
  assert.equal(fourth.matchHistory[0].winner, 'DRAW');

  const fifth = finishCurrentMatch(fourth);
  assert.equal(fifth.currentMatch!.teamA.consecutiveMatches, 1);
  assert.equal(fifth.currentMatch!.teamB.consecutiveMatches, 0);
});

test('An older first-match record still asks for penalties after a substitution', () => {
  const state = activeDay(12);
  const oldMatch = { ...state.currentMatch! };
  delete oldMatch.isFirstMatch;
  oldMatch.hasStarted = true;
  state.currentMatch = oldMatch;
  state.hasPlayedToday = [oldMatch.teamA.playerIds[0]];

  assert.equal(requiresPenaltyDecision(state), true);
});

test('The reviewed lineup is saved without affecting the archived game or losing players from the queue', () => {
  const state = activeDay(14);
  const match = state.currentMatch!;
  match.teamB.score = 2;
  const plan = planNextMatch(state)!;
  const replacement = plan.pool.find(id => !plan.blue.playerIds.includes(id) && !plan.red.playerIds.includes(id))!;
  const blue = [replacement, ...plan.blue.playerIds.slice(1)];
  const selection = { plan, blue, red: plan.red.playerIds };
  const saved = finishCurrentMatch(state, undefined, selection);

  assert.deepEqual(saved.currentMatch!.teamA.playerIds, blue);
  assert.deepEqual(saved.currentMatch!.teamB.playerIds, match.teamB.playerIds);
  assert.deepEqual(saved.queue, plan.pool.filter(id => !blue.includes(id) && !selection.red.includes(id)));
  assert.deepEqual(saved.matchHistory[0].teamA.playerIds, match.teamA.playerIds);
  assert.equal(saved.matchHistory[0].teamB.score, 2);
  assert.throws(() => finishCurrentMatch({ ...state, queue: state.queue.slice(1) }, undefined, selection), /placar ou a fila mudou/);
  assert.throws(() => finishCurrentMatch({ ...state, currentMatch: { ...match, teamB: { ...match.teamB, score: 3 } } },
    undefined, selection), /placar ou a fila mudou/);
  assert.throws(() => finishCurrentMatch(state, undefined, { ...selection, blue: [blue[1], ...blue.slice(1)] }), /repetidos/);
  assert.throws(() => finishCurrentMatch(state, undefined, { ...selection, red: [blue[0], ...selection.red.slice(1)] }), /repetidos/);
  assert.throws(() => finishCurrentMatch(state, undefined, { ...selection, red: ['absent', ...selection.red.slice(1)] }), /indisponíveis/);
});

test('A legacy draw with equal counts keeps one team and both lineups remain editable', () => {
  const state = activeDay(12);
  const match = state.currentMatch!;
  match.isFirstMatch = false;
  const plan = planNextMatch(state)!;
  assert.ok(plan.blue.stays && !plan.red.stays);

  const [blueSwap, blueOut, ...blueRest] = plan.blue.playerIds;
  const [redSwap, redOut, ...redRest] = plan.red.playerIds;
  const reserves = plan.pool.filter(id => !plan.blue.playerIds.includes(id) && !plan.red.playerIds.includes(id));
  const blue = [redSwap, reserves[0], ...blueRest];
  const red = [blueSwap, reserves[1], ...redRest];
  const saved = finishCurrentMatch(state, undefined, { plan, blue, red });

  assert.deepEqual(saved.currentMatch!.teamA.playerIds, blue);
  assert.deepEqual(saved.currentMatch!.teamB.playerIds, red);
  assert.equal(saved.currentMatch!.teamA.consecutiveMatches, 1);
  assert.equal(saved.currentMatch!.teamB.consecutiveMatches, 0);
  assert.deepEqual(saved.queue, [redOut, blueOut]);
  assert.deepEqual(saved.matchHistory[0].teamA.playerIds, match.teamA.playerIds);
  assert.deepEqual(saved.matchHistory[0].teamB.playerIds, match.teamB.playerIds);
});

test('Substitutions: active court player replaced by 1st in queue', () => {
  let state = getInitialState();
  state.settings.teamSize = 5;
  state.presentPlayers = Array.from({ length: 11 }, (_, i) => ({
    id: `p${i + 1}`,
    name: `Player ${i + 1}`,
    arrivedAt: i + 1
  }));
  state = startInitialMatch(state);
  state.currentMatch!.timer.accumulatedSeconds = 10;

  const subInId = state.queue[0]; // p11
  const courtPlayerId = state.currentMatch!.teamA.playerIds[0];

  const { updatedMatch, updatedQueue, updatedHasPlayed } = substituteCourtPlayer(
    state.currentMatch!,
    state.queue,
    courtPlayerId,
    state.hasPlayedToday
  );

  assert.ok(updatedMatch.teamA.playerIds.includes(subInId));
  assert.ok(!updatedMatch.teamA.playerIds.includes(courtPlayerId));
  assert.equal(updatedQueue[updatedQueue.length - 1], courtPlayerId);
  assert.ok(updatedHasPlayed.includes(courtPlayerId));
  assert.ok(updatedHasPlayed.includes(subInId));
});

test('A player replaced before their first game rejoins the priority group after those already waiting', () => {
  const first = activeDay(12);
  first.currentMatch!.teamA.score = 1;
  const state = finishCurrentMatch(first);
  assert.equal(state.lastMatchResult?.id, state.matchHistory[0].id);
  const match = state.currentMatch!;
  const outgoing = match.teamB.playerIds[0];
  const queue = insertIntoQueueWithPriority(state.queue, 'p13', state.hasPlayedToday);
  const incoming = state.queue[0];
  const sub = substituteCourtPlayer(match, queue, outgoing, state.hasPlayedToday, incoming);

  assert.deepEqual(sub.updatedQueue, ['p13', outgoing, ...state.queue.slice(1)]);
  assert.ok(!sub.updatedHasPlayed.includes(outgoing));
  assert.deepEqual(insertIntoQueueWithPriority(sub.updatedQueue, 'p14', sub.updatedHasPlayed),
    ['p13', outgoing, 'p14', ...state.queue.slice(1)]);

  const finished = finishCurrentMatch({ ...state, currentMatch: sub.updatedMatch,
    queue: sub.updatedQueue, hasPlayedToday: sub.updatedHasPlayed });
  assert.ok(!finished.matchHistory[0].teamB.playerIds.includes(outgoing));
  assert.ok(!finished.hasPlayedToday.includes(outgoing));
  assert.ok(finished.matchHistory[0].teamB.playerIds.includes(incoming));
});

test('A player who already played goes to the end even if the next game has not started', () => {
  const first = activeDay(12);
  first.currentMatch!.teamA.score = 1;
  const state = finishCurrentMatch(first);
  const match = state.currentMatch!;
  const outgoing = match.teamA.playerIds[0];
  const queue = insertIntoQueueWithPriority(state.queue, 'p13', state.hasPlayedToday);
  const sub = substituteCourtPlayer(match, queue, outgoing, state.hasPlayedToday, state.queue[0]);

  assert.deepEqual(sub.updatedQueue, ['p13', ...state.queue.slice(1), outgoing]);
  assert.ok(sub.updatedHasPlayed.includes(outgoing));
  assert.ok(!sub.updatedMatch.teamA.participantIds?.includes(outgoing));
});

test('Voluntary deferral: move player to end of queue', () => {
  const queue = ['p1', 'p2', 'p3'];
  const deferred = movePlayerToEndOfQueue(queue, 'p1');
  assert.deepEqual(deferred, ['p2', 'p3', 'p1']);
});

test('Player swap between teams during match', () => {
  let state = getInitialState();
  state.settings.teamSize = 5;
  state.presentPlayers = Array.from({ length: 10 }, (_, i) => ({
    id: `p${i + 1}`,
    name: `Player ${i + 1}`,
    arrivedAt: i + 1
  }));
  state = startInitialMatch(state);

  const playerA = state.currentMatch!.teamA.playerIds[0];
  const playerB = state.currentMatch!.teamB.playerIds[0];

  const swapped = swapPlayersBetweenTeams(state.currentMatch!, playerA, playerB);
  assert.ok(swapped.teamA.playerIds.includes(playerB));
  assert.ok(swapped.teamB.playerIds.includes(playerA));
});

test('Wait-compensation queue: waiting players keep position and exiting players sort by accumulated waits then arrival', () => {
  // 17 players: p1..p17 arrived in order.
  let state = getInitialState();
  state.dayActive = true;
  state.dayId = 'day-wait';
  state.settings.teamSize = 5;
  state.settings.maxConsecutiveMatches = 2;
  state.presentPlayers = Array.from({ length: 17 }, (_, i) => ({
    id: `p${i + 1}`,
    name: `Player ${i + 1}`,
    arrivedAt: (i + 1) * 100
  }));

  // Set deterministic initial court and queue:
  // Court: A (p1..p5), B (p6..p10); Queue: p11..p17 (7 waiting)
  state = startInitialMatch(state);
  state.currentMatch!.teamA.playerIds = ['p1', 'p2', 'p3', 'p4', 'p5'];
  state.currentMatch!.teamB.playerIds = ['p6', 'p7', 'p8', 'p9', 'p10'];
  state.queue = ['p11', 'p12', 'p13', 'p14', 'p15', 'p16', 'p17'];

  // Match 1: Team A wins, Team B (p6..p10) exits.
  // All 7 in queue waited 1 match; p11..p15 enter, p16 & p17 remain in front of queue.
  state.currentMatch!.teamA.score = 1;
  state = finishCurrentMatch(state);
  assert.deepEqual(state.queue, ['p16', 'p17', 'p6', 'p7', 'p8', 'p9', 'p10']);
  assert.equal(state.queueWaitCounts?.p11, 1);
  assert.equal(state.queueWaitCounts?.p16, 1);
  assert.equal(state.queueWaitCounts?.p17, 1);
  assert.equal(state.queueWaitCounts?.p6 ?? 0, 0);

  // Match 2: Team A reaches 2 consecutive matches and exits.
  // p16 & p17 waited a 2nd match (waitCount = 2), p6..p10 waited 1 (waitCount = 1).
  // p16, p17, p6, p7, p8 enter; p9 & p10 remain in front of p1..p5.
  state.currentMatch!.teamA.score = 1;
  state = finishCurrentMatch(state);
  assert.deepEqual(state.currentMatch!.teamA.playerIds, ['p16', 'p17', 'p6', 'p7', 'p8']);
  assert.deepEqual(state.queue, ['p9', 'p10', 'p1', 'p2', 'p3', 'p4', 'p5']);
  assert.equal(state.queueWaitCounts?.p16, 2);
  assert.equal(state.queueWaitCounts?.p17, 2);

  // Later, p11, p12, p13 (1 wait) and p16, p17 (2 waits) play on the same team and exit together.
  // Even though p11..p13 arrived earlier, p16 & p17 accumulated more waits so they go ahead.
  const sorted = sortExitingByWaitAndArrival(
    ['p11', 'p12', 'p13', 'p16', 'p17'],
    state.queueWaitCounts ?? {},
    state.presentPlayers
  );
  assert.deepEqual(sorted, ['p16', 'p17', 'p11', 'p12', 'p13']);

  // End day clears wait counts
  const ended = endPlayingDay(state);
  assert.deepEqual(ended.queueWaitCounts, {});
});
