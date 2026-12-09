import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import { after, before, beforeEach, test } from 'node:test';
import { assertFails, assertSucceeds, initializeTestEnvironment } from '@firebase/rules-unit-testing';
import type { RulesTestEnvironment } from '@firebase/rules-unit-testing';
import { collection, doc, getDoc, getDocs, setDoc, updateDoc } from 'firebase/firestore';
import type { Firestore } from 'firebase/firestore';
import { getInitialState, startInitialMatch, finishCurrentMatch, planNextMatch, endPlayingDay, insertIntoQueueWithPriority,
  substituteCourtPlayer, setTimerRunning } from '../src/utils/domain.ts';
import { readAppState } from '../src/utils/state.ts';
import { commitPelada, hasPreviousMatchOnDay, subscribePelada } from '../src/data/peladaStore.ts';

let env: RulesTestEnvironment;
let guest: Firestore;
let stranger: Firestore;
let member: Firestore;
let otherMember: Firestore;
let admin: Firestore;
const seed = () => {
  const state = getInitialState();
  state.dayActive = true; state.dayId = 'day-test'; state.historyEpoch = 'legacy';
  state.presentPlayers = Object.values(state.players).slice(0, 12).map(p => ({ id: p.id, name: p.name, arrivedAt: 1 }));
  state.dayAttendees = [...state.presentPlayers];
  return startInitialMatch(state);
};
before(async () => {
  env = await initializeTestEnvironment({ projectId: 'demo-app-futsal', firestore: {
    rules: readFileSync('firestore.rules', 'utf8')
  } });
  guest = env.unauthenticatedContext().firestore() as unknown as Firestore;
  stranger = env.authenticatedContext('stranger-uid').firestore() as unknown as Firestore;
  member = env.authenticatedContext('member-uid').firestore() as unknown as Firestore;
  otherMember = env.authenticatedContext('member-uid').firestore() as unknown as Firestore;
  admin = env.authenticatedContext('admin-uid').firestore() as unknown as Firestore;
});
beforeEach(async () => {
  await env.clearFirestore();
  await env.withSecurityRulesDisabled(async context => {
    const db = context.firestore() as unknown as Firestore;
    await setDoc(doc(db, 'accessControl', 'admin'), { uid: 'admin-uid' });
    await setDoc(doc(db, 'accessControl', 'member'), { uid: 'member-uid' });
    await setDoc(doc(db, 'peladas', 'current'), seed());
  });
});
after(async () => { await env?.cleanup(); });

test('Unauthenticated guests and strangers cannot read or write pelada or accessControl', async () => {
  for (const outsider of [guest, stranger]) {
    await assertFails(getDoc(doc(outsider, 'peladas', 'current')));
    await assertFails(updateDoc(doc(outsider, 'peladas', 'current'), { 'currentMatch.teamA.score': 1 }));
    await assertFails(getDocs(collection(outsider, 'peladas', 'current', 'history')));
    await assertFails(getDoc(doc(outsider, 'accessControl', 'admin')));
    await assertFails(getDoc(doc(outsider, 'accessControl', 'member')));
  }
});

test('Group member reads and game controls work without admin password, but admin doc is hidden', async () => {
  const ref = doc(member, 'peladas', 'current');
  await assertSucceeds(getDoc(doc(member, 'accessControl', 'member')));
  await assertFails(getDoc(doc(member, 'accessControl', 'admin')));
  await assertSucceeds(getDoc(ref));
  await assertSucceeds(updateDoc(ref, { 'currentMatch.teamA.score': 1 }));
  await assertSucceeds(updateDoc(ref, { 'currentMatch.hasStarted': true,
    'currentMatch.timer': { accumulatedSeconds: 0, isRunning: true, lastStartedAt: Date.now() } }));
  await assertSucceeds(updateDoc(ref, { queue: ['p12', 'p11'] }));
  await assertSucceeds(updateDoc(ref, { queueWaitCounts: { p11: 1, p12: 2 } }));
});

test('Group members cannot change settings, registrations, rules, day state or histories', async () => {
  const ref = doc(member, 'peladas', 'current');
  for (const update of [{ 'settings.teamSize': 4 }, { players: {} }, { rules: 'changed' },
    { dayActive: false, dayId: null, currentMatch: null }, { dayId: 'another-day' },
    { preparedConfirmed: { p1: { id: 'p1', name: 'Lucas Silva', confirmedAt: 1 } } },
    { dayConfirmed: { p1: { id: 'p1', name: 'Lucas Silva', confirmedAt: 1 } } },
    { matchHistory: [{}] }, { historyEpoch: 'reset' }]) {
    await assertFails(updateDoc(ref, update));
  }
  await assertFails(setDoc(doc(member, 'accessControl', 'admin'), { uid: 'attacker' }));
  await assertFails(setDoc(doc(member, 'accessControl', 'member'), { uid: 'attacker' }));
});

test('Administrator can configure, register, end and start days', async () => {
  const ref = doc(admin, 'peladas', 'current');
  await assertSucceeds(updateDoc(ref, { 'settings.teamSize': 4 }));
  await assertSucceeds(updateDoc(ref, { 'players.custom': { id: 'custom', name: 'Teste', createdAt: 1 } }));
  let saved = readAppState((await getDoc(ref)).data());
  await assertSucceeds(commitPelada(saved, endPlayingDay, { admin: true }, admin));
  saved = readAppState((await getDoc(ref)).data());
  assert.equal(saved.dayActive, false);
  await assertSucceeds(commitPelada(saved, prev => ({ ...prev, dayActive: true, dayId: 'new-day' }), { admin: true }, admin));
});

test('Malformed state and duplicate court/queue players are rejected by the server', async () => {
  const ref = doc(member, 'peladas', 'current');
  const state = readAppState((await getDoc(ref)).data());
  const oversizedWaitCounts = Object.fromEntries(Array.from({ length: 201 }, (_, i) => [`p${i}`, 1]));
  for (const update of [{ currentMatch: {} }, { 'currentMatch.teamA.score': -1 },
    { 'currentMatch.timer': { isRunning: 'yes' } }, { queue: [state.currentMatch!.teamA.playerIds[0]] },
    { queueWaitCounts: 'invalid' }, { queueWaitCounts: oversizedWaitCounts }]) {
    await assertFails(updateDoc(ref, update));
  }
});

test('Concurrent devices keep both goals rather than overwriting each other', async () => {
  const ref = doc(member, 'peladas', 'current');
  const initial = readAppState((await getDoc(ref)).data());
  const score = (prev: ReturnType<typeof seed>) => ({ ...prev, currentMatch: { ...prev.currentMatch!,
    teamA: { ...prev.currentMatch!.teamA, score: prev.currentMatch!.teamA.score + 1 }
  } });
  await Promise.all([
    commitPelada(initial, score, { matchId: initial.currentMatch!.id }, member),
    commitPelada(initial, score, { matchId: initial.currentMatch!.id }, otherMember)
  ]);
  assert.equal((await getDoc(ref)).data()!.currentMatch.teamA.score, 2);
});

test('Concurrent timer start and pause requests keep the first requested state', async () => {
  const ref = doc(member, 'peladas', 'current');
  const initial = readAppState((await getDoc(ref)).data());
  const startedAt = Date.now();
  await Promise.all([
    commitPelada(initial, prev => setTimerRunning(prev, true, startedAt), { matchId: initial.currentMatch!.id }, member),
    commitPelada(initial, prev => setTimerRunning(prev, true, startedAt), { matchId: initial.currentMatch!.id }, otherMember)
  ]);

  const started = readAppState((await getDoc(ref)).data());
  assert.equal(started.currentMatch!.timer.isRunning, true);
  assert.equal(started.currentMatch!.timer.lastStartedAt, startedAt);

  const pausedAt = startedAt + 5_000;
  await Promise.all([
    commitPelada(started, prev => setTimerRunning(prev, false, pausedAt), { matchId: started.currentMatch!.id }, member),
    commitPelada(started, prev => setTimerRunning(prev, false, pausedAt), { matchId: started.currentMatch!.id }, otherMember)
  ]);

  const paused = readAppState((await getDoc(ref)).data());
  assert.equal(paused.currentMatch!.timer.isRunning, false);
  assert.equal(paused.currentMatch!.timer.accumulatedSeconds, 5);
  assert.equal(paused.currentMatch!.timer.lastStartedAt, null);
});

test('A targeted legacy match lookup detects an archived result for the current day', async () => {
  const initial = readAppState((await getDoc(doc(member, 'peladas', 'current'))).data());
  await commitPelada(initial, previous => finishCurrentMatch(previous, 'A'),
    { matchId: initial.currentMatch!.id }, member);

  const later = readAppState((await getDoc(doc(member, 'peladas', 'current'))).data());
  later.matchHistory = [];
  if (later.currentMatch) delete later.currentMatch.isFirstMatch;
  assert.equal(await hasPreviousMatchOnDay(later, member), true);
});

test('A guest substitution keeps a first-time player in the priority group even when saved from a stale view', async () => {
  const ref = doc(member, 'peladas', 'current');
  const first = readAppState((await getDoc(ref)).data());
  await assertSucceeds(commitPelada(first, prev => finishCurrentMatch(prev, 'A'), { matchId: first.currentMatch!.id }, member));
  const match = readAppState((await getDoc(ref)).data());
  const outgoing = match.currentMatch!.teamB.playerIds[0];
  const incoming = match.queue[0];
  const waiting = 'p13';
  await assertSucceeds(commitPelada(match, prev => ({ ...prev,
    presentPlayers: [...prev.presentPlayers, { id: waiting, name: prev.players[waiting].name, arrivedAt: 2 }],
    queue: insertIntoQueueWithPriority(prev.queue, waiting, prev.hasPlayedToday)
  }), {}, otherMember));

  await assertSucceeds(commitPelada(match, prev => {
    const sub = substituteCourtPlayer(prev.currentMatch!, prev.queue, outgoing, prev.hasPlayedToday, incoming);
    return { ...prev, currentMatch: sub.updatedMatch, queue: sub.updatedQueue, hasPlayedToday: sub.updatedHasPlayed };
  }, { matchId: match.currentMatch!.id }, member));

  const saved = readAppState((await getDoc(ref)).data());
  assert.deepEqual(saved.queue, [waiting, outgoing, ...match.queue.slice(1)]);
  assert.ok(!saved.hasPlayedToday.includes(outgoing));
});

test('Concurrent goal and check-in preserve an already archived game', async () => {
  const ref = doc(member, 'peladas', 'current');
  const first = readAppState((await getDoc(ref)).data());
  await commitPelada(first, prev => finishCurrentMatch(prev, 'A'), { matchId: first.currentMatch!.id }, member);
  const archiveCollection = collection(admin, 'peladas', 'current', 'history');
  const archivedBefore = (await getDocs(archiveCollection)).docs[0].data();
  const saved = readAppState((await getDoc(ref)).data());
  await Promise.all([
    commitPelada(saved, prev => ({ ...prev, currentMatch: { ...prev.currentMatch!,
      teamA: { ...prev.currentMatch!.teamA, score: prev.currentMatch!.teamA.score + 1 }
    } }), { matchId: saved.currentMatch!.id }, member),
    commitPelada(saved, prev => ({ ...prev,
      presentPlayers: [...prev.presentPlayers, { id: 'p13', name: prev.players.p13.name, arrivedAt: 2 }],
      queue: [...prev.queue, 'p13']
    }), {}, otherMember)
  ]);
  const latest = (await getDoc(ref)).data()!;
  assert.equal(latest.currentMatch.teamA.score, 1);
  assert.ok(latest.presentPlayers.some((p: { id: string }) => p.id === 'p13'));
  const archivedAfter = await getDocs(archiveCollection);
  assert.equal(archivedAfter.size, 1);
  assert.deepEqual(archivedAfter.docs[0].data(), archivedBefore);
});

test('Two devices confirming the same match archive it exactly once', async () => {
  const ref = doc(member, 'peladas', 'current');
  const saved = readAppState((await getDoc(ref)).data());
  const attempts = await Promise.allSettled([
    commitPelada(saved, prev => finishCurrentMatch(prev, 'A'), { matchId: saved.currentMatch!.id }, member),
    commitPelada(saved, prev => finishCurrentMatch(prev, 'A'), { matchId: saved.currentMatch!.id }, otherMember)
  ]);
  assert.equal(attempts.filter(a => a.status === 'fulfilled').length, 1);
  assert.equal(attempts.filter(a => a.status === 'rejected').length, 1);
  const archives = await getDocs(collection(admin, 'peladas', 'current', 'history'));
  assert.equal(archives.size, 1);
  assert.equal(archives.docs[0].data().record.id, saved.currentMatch!.id);
  assert.notEqual((await getDoc(ref)).data()!.currentMatch.id, saved.currentMatch!.id);
});

test('Member match completion archives atomically and blocks forged recordId or mismatched winner', async () => {
  const ref = doc(member, 'peladas', 'current');
  await assertSucceeds(updateDoc(ref, { 'currentMatch.teamA.score': 2 }));
  const saved = readAppState((await getDoc(ref)).data());
  const proposed = finishCurrentMatch(saved, 'A');
  await assertFails(updateDoc(ref, { lastMatchResult: proposed.lastMatchResult }));
  await assertFails(updateDoc(ref, { currentMatch: proposed.currentMatch, lastMatchResult: proposed.lastMatchResult }));
  // Forged history recordId or wrong winner must be rejected
  await assertFails(setDoc(doc(member, 'peladas', 'current', 'history', 'forged_id'), {
    epoch: 'legacy', kind: 'match', record: proposed.lastMatchResult
  }));
  await assertFails(setDoc(doc(member, 'peladas', 'current', 'history', `legacy_match_${saved.currentMatch!.id}`), {
    epoch: 'legacy', kind: 'match', record: { ...proposed.lastMatchResult!, winner: 'B' }
  }));
  await assertSucceeds(commitPelada(saved, prev => finishCurrentMatch(prev, 'A'), { matchId: saved.currentMatch!.id }, member));
  assert.deepEqual((await getDoc(ref)).data()!.matchHistory, []);
  const archives = await getDocs(collection(admin, 'peladas', 'current', 'history'));
  assert.equal(archives.size, 1);
  assert.equal(archives.docs[0].data().record.id, saved.currentMatch!.id);
  assert.deepEqual((await getDoc(ref)).data()!.lastMatchResult, archives.docs[0].data().record);
  await assertFails(updateDoc(doc(member, archives.docs[0].ref.path), { kind: 'tampered' }));
});

test('An old match action is rejected after another device rotates the queue', async () => {
  const ref = doc(member, 'peladas', 'current');
  const saved = readAppState((await getDoc(ref)).data());
  await commitPelada(saved, prev => finishCurrentMatch(prev, 'A'), {}, member);
  await assert.rejects(commitPelada(saved, prev => prev, { matchId: saved.currentMatch!.id }, otherMember), /partida mudou/);
});

test('Confirming an edited lineup archives the result and refuses an outdated review', async () => {
  const ref = doc(member, 'peladas', 'current');
  await assertSucceeds(updateDoc(ref, { 'currentMatch.teamB.score': 1 }));
  const before = readAppState((await getDoc(ref)).data());
  const stalePlan = planNextMatch(before)!;
  await assertSucceeds(updateDoc(doc(otherMember, 'peladas', 'current'), { queue: [...before.queue].reverse() }));
  await assert.rejects(commitPelada(before, prev => finishCurrentMatch(prev, undefined, {
    plan: stalePlan, blue: stalePlan.blue.playerIds, red: stalePlan.red.playerIds
  }), { matchId: before.currentMatch!.id }, member), /placar ou a fila mudou/);
  assert.equal((await getDocs(collection(admin, 'peladas', 'current', 'history'))).size, 0);

  const reloaded = readAppState((await getDoc(ref)).data());
  const plan = planNextMatch(reloaded)!;
  const reserve = plan.pool.find(id => !plan.blue.playerIds.includes(id) && !plan.red.playerIds.includes(id))!;
  const red = [reserve, ...plan.red.playerIds.slice(1)];
  await assertSucceeds(commitPelada(reloaded, prev => finishCurrentMatch(prev, undefined, {
    plan, blue: plan.blue.playerIds, red
  }), { matchId: reloaded.currentMatch!.id }, member));
  const saved = readAppState((await getDoc(ref)).data());
  assert.deepEqual(saved.currentMatch!.teamA.playerIds, plan.blue.playerIds);
  assert.deepEqual(saved.currentMatch!.teamB.playerIds, red);
  assert.equal(saved.currentMatch!.isFirstMatch, false);
  assert.deepEqual(saved.queue, plan.pool.filter(id => !plan.blue.playerIds.includes(id) && !red.includes(id)));
  assert.equal(saved.queue.at(-1), before.currentMatch!.teamB.playerIds[0]);
  assert.equal((await getDocs(collection(admin, 'peladas', 'current', 'history'))).size, 1);
});

test('Administrator clear removes archived records and can recover a corrupted live document', async () => {
  const ref = doc(member, 'peladas', 'current');
  const saved = readAppState((await getDoc(ref)).data());
  await commitPelada(saved, prev => finishCurrentMatch(prev, 'A'), {}, member);
  const latest = readAppState((await getDoc(ref)).data());
  const clear = (prev: typeof latest) => ({ ...prev, matchHistory: [], attendanceHistory: [] });
  await assertFails(commitPelada(latest, clear, { admin: true, clearHistory: true }, member));
  await assertSucceeds(commitPelada(latest, clear, { admin: true, clearHistory: true }, admin));
  assert.equal((await getDocs(collection(admin, 'peladas', 'current', 'history'))).size, 0);

  // Corrupt queueWaitCounts via rules-disabled write (simulates malformed write) and verify admin recovery
  await env.withSecurityRulesDisabled(async context => {
    await updateDoc(doc(context.firestore() as unknown as Firestore, 'peladas', 'current'), { queueWaitCounts: { p1: 'corrupted' } });
  });
  await assertSucceeds(commitPelada(getInitialState(), () => getInitialState(), { admin: true, clearHistory: true }, admin));
  const recovered = readAppState((await getDoc(doc(admin, 'peladas', 'current'))).data());
  assert.equal(recovered.dayActive, false);
});

test('Legacy histories migrate in bounded groups and remain visible to member readers', async () => {
  const previous = seed();
  const example = finishCurrentMatch(previous, 'A').matchHistory[0];
  previous.matchHistory = Array.from({ length: 105 }, (_, i) => ({ ...example, id: `legacy-${i}`, timestamp: i + 1 }));
  delete previous.historyEpoch; // Old deployed clients did not persist this field.
  await env.withSecurityRulesDisabled(async context => {
    await setDoc(doc(context.firestore() as unknown as Firestore, 'peladas', 'current'), previous);
  });
  // Member gameplay must work before the first administrative migration.
  await assertSucceeds(commitPelada(previous, p => ({ ...p, queue: [...p.queue].reverse() }), {}, member));
  assert.equal((await getDoc(doc(member, 'peladas', 'current'))).data()!.matchHistory.length, 105);
  await assertSucceeds(commitPelada(previous, p => ({ ...p, rules: p.rules + '\nAtualizada' }), { admin: true }, admin));
  assert.equal((await getDoc(doc(member, 'peladas', 'current'))).data()!.matchHistory.length, 5);
  const visible = await new Promise<ReturnType<typeof seed>>((resolve, reject) => {
    const timeout = setTimeout(() => { stop(); reject(new Error('History listener timed out')); }, 10000);
    const stop = subscribePelada(state => {
      if (state.matchHistory.length === 105) { clearTimeout(timeout); stop(); resolve(state); }
    }, error => { clearTimeout(timeout); stop(); reject(error); }, () => {}, member,
    setHistoryActive => setHistoryActive(true));
  });
  assert.equal(new Set(visible.matchHistory.map(m => m.id)).size, 105);
});

test('Ending an active day archives both the game and attendance outside the live document', async () => {
  const ref = doc(admin, 'peladas', 'current');
  await updateDoc(ref, { 'currentMatch.teamB.score': 2 });
  const previous = readAppState((await getDoc(ref)).data());
  await assertSucceeds(commitPelada(previous, endPlayingDay, { admin: true }, admin));
  const saved = (await getDoc(ref)).data()!;
  assert.equal(saved.currentMatch, null);
  assert.deepEqual(saved.matchHistory, []);
  assert.deepEqual(saved.attendanceHistory, []);
  const records = await getDocs(collection(admin, 'peladas', 'current', 'history'));
  assert.deepEqual(records.docs.map(d => d.data().kind).sort(), ['attendance', 'match']);
  assert.equal(records.docs.find(d => d.data().kind === 'match')!.data().record.teamB.score, 2);
});
