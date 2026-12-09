import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
import { getInitialState, startInitialMatch, finishCurrentMatch } from '../src/utils/domain.ts';
import * as validation from '../src/utils/state.ts';

function listenerHarness() {
  const listeners: { target: string; next: (snapshot: any) => void; stopped: boolean }[] = [];
  const events: { state: ReturnType<typeof getInitialState>; cached: boolean; historyReady: boolean }[] = [];
  const errors: unknown[] = [];
  const module = { exports: {} as { subscribePelada: (...args: any[]) => () => void } };
  let setHistoryActive = (_active: boolean) => {};
  const sdk = {
    doc: () => 'current', collection: () => 'history', query: () => 'query', where: () => null,
    orderBy: () => null, limit: () => null,
    onSnapshot: (target: string, _options: unknown, next: (snapshot: any) => void) => {
      const listener = { target, next, stopped: false };
      listeners.push(listener);
      return () => { listener.stopped = true; };
    }
  };
  const requireMock = (id: string) => id === 'firebase/firestore' ? sdk
    : id.includes('utils/state') ? validation : id.includes('firebase.ts') ? { db: {}, adminDb: {} } : {};
  const source = ts.transpileModule(readFileSync('src/data/peladaStore.ts', 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, target: ts.ScriptTarget.ES2022 }
  }).outputText;
  vm.runInNewContext(source, { exports: module.exports, require: requireMock, Map, JSON });
  const stop = module.exports.subscribePelada((state: any, cached: boolean, historyReady: boolean) => {
    events.push({ state, cached, historyReady });
  }, (error: unknown) => errors.push(error), undefined, undefined,
  (setActive: (active: boolean) => void) => { setHistoryActive = setActive; });
  const sendRoot = (state: unknown, fromCache = false) => listeners[0].next({
    exists: () => true, data: () => structuredClone(state), metadata: { fromCache, hasPendingWrites: false }
  });
  const sendHistory = (records: unknown[], changed = true, fromCache = false) => {
    const current = listeners.filter(l => l.target === 'query' && !l.stopped).at(-1)!;
    current.next({ docs: records.map(record => ({ data: () => record })),
      docChanges: () => changed ? records : [], metadata: { fromCache, hasPendingWrites: false } });
  };
  return { events, errors, sendRoot, sendHistory, stop, loadHistory: () => setHistoryActive(true),
    unloadHistory: () => setHistoryActive(false), listenerCount: () => listeners.length,
    historyListenerStopped: () => listeners.filter(l => l.target === 'query').at(-1)?.stopped };
}

test('Live state does not query history until reports request it', () => {
  const h = listenerHarness();
  h.sendRoot(getInitialState());
  assert.equal(h.events.length, 1);
  assert.equal(h.events[0].historyReady, true);
  assert.equal(h.events[0].cached, false);
  assert.equal(h.listenerCount(), 1, 'Only the live document listener should be active');
  h.loadHistory();
  assert.equal(h.events.at(-1)!.historyReady, false);
  assert.equal(h.listenerCount(), 2);
  h.sendHistory([]);
  assert.equal(h.events.at(-1)!.historyReady, true);
  assert.deepEqual(h.errors, []);
  h.stop();
});

test('Leaving reports releases the Firestore history listener', () => {
  const h = listenerHarness();
  h.sendRoot(getInitialState());
  h.loadHistory();
  h.unloadHistory();
  assert.equal(h.historyListenerStopped(), true);
  h.stop();
});

test('Metadata-only snapshots reuse state and history arrays instead of triggering storage and render work', () => {
  const h = listenerHarness();
  const initial = getInitialState();
  h.sendRoot(initial, true);
  h.loadHistory();
  h.sendHistory([], true, true);
  const previous = h.events.at(-1)!.state;
  h.sendRoot(initial, false);
  assert.equal(h.events.at(-1)!.state, previous);
  assert.equal(h.events.at(-1)!.cached, false);
  h.sendHistory([], false, false);
  assert.equal(h.events.at(-1)!.state, previous);
  assert.equal(h.events.at(-1)!.historyReady, true);
  h.stop();
});

test('Live changes keep already loaded histories intact and reuse their arrays', () => {
  const h = listenerHarness();
  let initial = getInitialState();
  initial.dayActive = true; initial.dayId = 'sync-day';
  initial.presentPlayers = Object.values(initial.players).slice(0, 10).map(p => ({ id: p.id, name: p.name, arrivedAt: 1 }));
  initial = startInitialMatch(initial);
  const record = finishCurrentMatch(initial, 'A').matchHistory[0];
  h.sendRoot(initial);
  h.loadHistory();
  h.sendHistory([{ epoch: 'legacy', kind: 'match', record }]);
  const previous = h.events.at(-1)!.state;
  initial.currentMatch!.teamA.score = 1;
  h.sendRoot(initial);
  const next = h.events.at(-1)!.state;
  assert.equal(next.currentMatch!.teamA.score, 1);
  assert.equal(next.matchHistory, previous.matchHistory);
  assert.equal(next.matchHistory[0].id, record.id);
  h.stop();
});
