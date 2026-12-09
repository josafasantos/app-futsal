import assert from 'node:assert/strict';
import { readFileSync } from 'node:fs';
import test from 'node:test';
import vm from 'node:vm';
import ts from 'typescript';
import { getInitialState, startInitialMatch } from '../src/utils/domain.ts';
import * as domain from '../src/utils/domain.ts';
import * as reports from '../src/utils/reports.ts';
import * as testSession from '../src/data/testSession.ts';
import { readAppState } from '../src/utils/state.ts';

test('Opening match settings always requires password, including after an unlocked session and after reopening', () => {
  let hook = 0;
  let lockCalls = 0;
  const hooks: unknown[] = [];
  const jsx = (type: unknown, props: any) => ({ type, props });
  const module = { exports: {} as { Header: () => any } };
  const requireMock = (id: string) => {
    if (id === 'react') return { useEffect: () => {}, useRef: (value: unknown) => ({ current: value }), useState: (initial: unknown) => {
      const index = hook++;
      if (!(index in hooks)) hooks[index] = initial;
      return [hooks[index], (value: unknown) => { hooks[index] = value; }];
    } };
    if (id === 'react/jsx-runtime') return { jsx, jsxs: jsx, Fragment: 'fragment' };
    if (id === 'lucide-react') return new Proxy({}, { get: (_target, property) => String(property) });
    if (id.includes('context/AppContext')) return { useApp: () => ({ state: getInitialState(), syncStatus: 'synced' }) };
    if (id.includes('auth')) return { lockAdmin: () => { lockCalls += 1; }, signOutMember: () => {} };
    if (id.includes('PasswordPromptModal')) return { PasswordPromptModal: 'PasswordPromptModal', isSessionUnlocked: () => true };
    if (id.includes('SettingsModal')) return { SettingsModal: 'SettingsModal' };
    if (id.includes('ConfirmModal')) return { ConfirmModal: 'ConfirmModal' };
    if (id.includes('InstallAppButton')) return { InstallAppButton: 'InstallAppButton' };
    throw new Error(`Unexpected import ${id}`);
  };
  const source = ts.transpileModule(readFileSync('src/components/Header.tsx', 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true }
  }).outputText;
  vm.runInNewContext(source, { exports: module.exports, require: requireMock });
  const nodes = (element: any): any[] => !element || typeof element !== 'object' ? []
    : Array.isArray(element) ? element.flatMap(nodes) : [element, ...nodes(element.props?.children)];
  const render = () => { hook = 0; return nodes(module.exports.Header()); };
  const open = () => render().find(n => n.type === 'button' && n.props.title === 'Configurações (Requer Senha)').props.onClick();
  open();
  let tree = render();
  let prompt = tree.find(n => n.type === 'PasswordPromptModal');
  assert.equal(prompt.props.title, 'Configurações da Partida');
  assert.ok(!tree.some(n => n.type === 'SettingsModal'));
  prompt.props.onClose();
  assert.ok(!render().some(n => n.type === 'SettingsModal'), 'Cancelling must not open settings');
  open();
  prompt = render().find(n => n.type === 'PasswordPromptModal');
  prompt.props.onSuccess();
  tree = render();
  assert.ok(tree.some(n => n.type === 'SettingsModal'));
  assert.ok(!tree.some(n => n.type === 'PasswordPromptModal'));
  tree.find(n => n.type === 'SettingsModal').props.onClose();
  assert.equal(lockCalls, 1, 'Closing settings must lock admin session');
  open();
  tree = render();
  assert.ok(tree.some(n => n.type === 'PasswordPromptModal'));
  assert.ok(!tree.some(n => n.type === 'SettingsModal'));
});

// Exercise the real provider handlers, with the network/auth boundaries replaced.
test('Editing rules always asks for password even in an unlocked session and after saving', () => {
  let hook = 0;
  const hooks: unknown[] = [];
  const writes: string[] = [];
  const jsx = (type: unknown, props: any) => ({ type, props });
  const module = { exports: {} as { RulesView: () => any } };
  const requireMock = (id: string) => {
    if (id === 'react') return { useState: (initial: unknown) => {
      const index = hook++;
      if (!(index in hooks)) hooks[index] = initial;
      return [hooks[index], (value: unknown) => { hooks[index] = value; }];
    } };
    if (id === 'react/jsx-runtime') return { jsx, jsxs: jsx, Fragment: 'fragment' };
    if (id === 'lucide-react') return new Proxy({}, { get: (_target, property) => String(property) });
    if (id.includes('context/AppContext')) return { useApp: () => ({ state: getInitialState(), updateRules: (value: string) => writes.push(value) }) };
    if (id.includes('utils/domain')) return domain;
    if (id.includes('PasswordPromptModal')) return { PasswordPromptModal: 'PasswordPromptModal', isSessionUnlocked: () => true };
    if (id.includes('ConfirmModal')) return { ConfirmModal: 'ConfirmModal' };
    throw new Error(`Unexpected import ${id}`);
  };
  const source = ts.transpileModule(readFileSync('src/components/RulesView.tsx', 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true }
  }).outputText;
  vm.runInNewContext(source, { exports: module.exports, require: requireMock });
  const nodes = (element: any): any[] => !element || typeof element !== 'object' ? []
    : Array.isArray(element) ? element.flatMap(nodes) : [element, ...nodes(element.props?.children)];
  const render = () => { hook = 0; return nodes(module.exports.RulesView()); };
  const open = () => render().find(n => n.type === 'button' && nodes(n.props.children).some(c => c.props?.children === 'Editar Regras')).props.onClick();
  open();
  let tree = render();
  assert.ok(tree.some(n => n.type === 'PasswordPromptModal'));
  assert.ok(!tree.some(n => n.type === 'textarea'));
  tree.find(n => n.type === 'PasswordPromptModal').props.onClose();
  assert.ok(!render().some(n => n.type === 'textarea'));
  open();
  render().find(n => n.type === 'PasswordPromptModal').props.onSuccess();
  tree = render();
  assert.ok(tree.some(n => n.type === 'textarea'));
  tree.find(n => n.type === 'button' && nodes(n.props.children).some(c => c.props?.children === 'Salvar')).props.onClick();
  assert.equal(writes.length, 1);
  open();
  tree = render();
  assert.ok(tree.some(n => n.type === 'PasswordPromptModal'));
  assert.ok(!tree.some(n => n.type === 'textarea'));
});

test('Registration and player editing ask for password on every opening despite an unlocked session', () => {
  let hook = 0;
  let lockCalls = 0;
  const hooks: unknown[] = [];
  const jsx = (type: unknown, props: any) => ({ type, props });
  const module = { exports: {} as { PresenceView: () => any } };
  const requireMock = (id: string) => {
    if (id === 'react') return { useEffect: () => {}, useRef: (value: unknown) => ({ current: value }), useState: (initial: unknown) => {
      const index = hook++;
      if (!(index in hooks)) hooks[index] = initial;
      return [hooks[index], (value: unknown) => { hooks[index] = value; }];
    } };
    if (id === 'react/jsx-runtime') return { jsx, jsxs: jsx, Fragment: 'fragment' };
    if (id === 'lucide-react') return new Proxy({}, { get: (_target, property) => String(property) });
    if (id.includes('context/AppContext')) return { useApp: () => ({ state: getInitialState() }) };
    if (id.includes('auth')) return { lockAdmin: () => { lockCalls += 1; } };
    if (id.includes('utils/domain')) return domain;
    if (id.includes('PasswordPromptModal')) return { PasswordPromptModal: 'PasswordPromptModal', isSessionUnlocked: () => true };
    if (id.includes('ConfirmModal')) return { ConfirmModal: 'ConfirmModal' };
    throw new Error(`Unexpected import ${id}`);
  };
  const source = ts.transpileModule(readFileSync('src/components/PresenceView.tsx', 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true }
  }).outputText;
  vm.runInNewContext(source, { exports: module.exports, require: requireMock });
  const nodes = (element: any): any[] => !element || typeof element !== 'object' ? []
    : Array.isArray(element) ? element.flatMap(nodes) : [element, ...nodes(element.props?.children)];
  const render = () => { hook = 0; return nodes(module.exports.PresenceView()); };
  const open = () => render().find(n => n.type === 'button' && nodes(n.props.children).some(c => c.props?.children === 'Cadastros & Jogadores')).props.onClick();
  open();
  let tree = render();
  assert.ok(!tree.some(n => n.props?.['aria-labelledby'] === 'manage-players-title'));
  tree.find(n => n.type === 'PasswordPromptModal').props.onSuccess();
  tree = render();
  assert.ok(tree.some(n => n.props?.['aria-labelledby'] === 'manage-players-title'));
  tree.find(n => n.props?.['aria-label'] === 'Fechar cadastros').props.onClick();
  assert.equal(lockCalls, 1, 'Closing player management must lock admin session');
  open();
  tree = render();
  assert.ok(tree.some(n => n.type === 'PasswordPromptModal'));
  assert.ok(!tree.some(n => n.props?.['aria-labelledby'] === 'manage-players-title'));
  tree.find(n => n.type === 'PasswordPromptModal').props.onSuccess();
  render().find(n => n.props?.title === 'Editar cadastro').props.onClick();
  tree = render();
  let prompt = tree.find(n => n.type === 'PasswordPromptModal');
  assert.equal(prompt.props.title, 'Editar Jogador');
  assert.ok(!tree.some(n => n.props?.['aria-label'] === 'Nome do jogador'));
  prompt.props.onClose();
  assert.ok(!render().some(n => n.props?.['aria-label'] === 'Nome do jogador'));
  render().find(n => n.props?.title === 'Editar cadastro').props.onClick();
  render().find(n => n.type === 'PasswordPromptModal').props.onSuccess();
  tree = render();
  assert.ok(tree.some(n => n.props?.['aria-label'] === 'Nome do jogador'));
  tree.find(n => n.type === 'button' && n.props.children === 'Cancelar').props.onClick();
  render().find(n => n.props?.title === 'Editar cadastro').props.onClick();
  tree = render();
  assert.ok(tree.some(n => n.type === 'PasswordPromptModal'));
  assert.ok(!tree.some(n => n.props?.['aria-label'] === 'Nome do jogador'));
});

function harness(active = false, testMode = false) {
  let state = getInitialState();
  if (active) {
    state.dayActive = true; state.dayId = 'day-test';
    state.presentPlayers = Object.values(state.players).slice(0, 11).map(p => ({ id: p.id, name: p.name, arrivedAt: 1 }));
    state = startInitialMatch(state);
  }
  let authenticated = false;
  const session = new Map<string, string>();
  if (testMode) session.set(testSession.TEST_SESSION_KEY, JSON.stringify(testSession.newTestDay()));
  let hook = 0;
  const hooks: unknown[] = [];
  const writes: { admin?: boolean }[] = [];
  const react = {
    createContext: () => ({ Provider: 'Provider' }), useEffect: () => {}, useContext: () => {},
    useState(initial: unknown) {
      const index = hook++;
      if (!(index in hooks)) hooks[index] = typeof initial === 'function' ? initial() : initial;
      return [hooks[index], (value: unknown) => { hooks[index] = typeof value === 'function' ? value(hooks[index]) : value; }];
    },
    useRef(value: unknown) {
      const index = hook++;
      if (!(index in hooks)) hooks[index] = { current: value };
      return hooks[index];
    }
  };
  const module = { exports: {} as { AppProvider: (props: unknown) => any } };
  const requireMock = (id: string) => {
    if (id === 'react') return react;
    if (id === 'react/jsx-runtime') return { jsx: (type: unknown, props: unknown) => ({ type, props }), jsxs: (type: unknown, props: unknown) => ({ type, props }) };
    if (id.includes('utils/domain')) return domain;
    if (id.includes('utils/state')) return { readAppState };
    if (id.includes('data/testSession')) return testSession;
    if (id.includes('PasswordPromptModal')) return { PasswordPromptModal: 'PasswordPromptModal' };
    if (id.includes('auth')) return { isSessionUnlocked: () => authenticated, lockAdmin: () => { authenticated = false; } };
    if (id.includes('data/peladaStore')) return { subscribePelada: () => () => {}, commitPelada: async (_fallback: unknown, updater: (s: typeof state) => typeof state, options: { admin?: boolean }) => { writes.push(options); state = updater(state); } };
    throw new Error(`Unexpected import ${id}`);
  };
  const source = ts.transpileModule(readFileSync('src/context/AppContext.tsx', 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX, esModuleInterop: true }
  }).outputText;
  vm.runInNewContext(source, { exports: module.exports, require: requireMock, console, Date, Math, Set,
    crypto: globalThis.crypto, navigator: { onLine: !testMode },
    sessionStorage: { getItem: (key: string) => session.get(key), setItem: (key: string, value: string) => session.set(key, value) },
    localStorage: { getItem: () => JSON.stringify(state), setItem: () => {} } });
  const render = () => { hook = 0; return module.exports.AppProvider({ children: null, testMode }); };
  return { render, writes, savedState: () => state, authorize: () => { authenticated = true; },
    modal: () => render().props.children.find((child: any) => child?.type === 'PasswordPromptModal') };
}

test('Test password matches exactly and the local match never commits to the official store', async () => {
  assert.equal(await testSession.acceptsTestPassword('teste123'), true);
  for (const wrong of ['Teste123', 'teste 123', 'teste123 ']) assert.equal(await testSession.acceptsTestPassword(wrong), false);
  const app = harness(false, true);
  const official = structuredClone(app.savedState());
  const actions = app.render().props.value;
  actions.startInitialGame();
  actions.addGoal('B');
  actions.confirmMatchResult();
  assert.equal(await actions.checkPreviousMatchOnDay(), true);
  actions.endDay();
  const closed = app.render().props.value.state;
  assert.equal(closed.dayActive, false);
  assert.equal(closed.matchHistory.length, 1);
  assert.equal(closed.lastMatchResult.teamB.score, 1);
  actions.clearAllHistories();
  assert.equal(app.render().props.value.state.matchHistory.length, 0);
  assert.equal(app.writes.length, 0);
  assert.deepEqual(app.savedState(), official);
});

test('Both start-day entry points use a handler that requires password before writing', async () => {
  const app = harness();
  app.render().props.value.startDay();
  assert.equal(app.writes.length, 0);
  const modal = app.modal();
  assert.equal(modal.props.title, 'Iniciar dia de pelada');
  app.authorize(); modal.props.onSuccess();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(app.writes.length, 1);
  assert.equal(app.writes[0].admin, true);
  app.render().props.value.startDay();
  assert.ok(app.modal(), 'Starting day asks again even in an unlocked session');
});

test('End day asks for password even after settings have been unlocked', async () => {
  const app = harness(true);
  app.authorize();
  app.render().props.value.endDay();
  assert.equal(app.writes.length, 0);
  app.modal().props.onSuccess();
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(app.writes[0].admin, true);
});

test('Settings and registrations cannot write before password authorization', () => {
  for (const invoke of [(a: any) => a.updateSettings({ teamSize: 4 }),
    (a: any) => a.registerPlayer('Novo jogador'), (a: any) => a.deletePlayer('p1'),
    (a: any) => a.updateRules('Novas regras'), (a: any) => a.clearAllHistories()]) {
    const app = harness();
    invoke(app.render().props.value);
    assert.equal(app.writes.length, 0);
    assert.ok(app.modal());
  }
});

test('Goals, timer, queue and result controls stay available without a password', async () => {
  for (const invoke of [(a: any) => a.addGoal('A'), (a: any) => a.toggleTimer(),
    (a: any) => a.deferPlayerInQueue('p11'), (a: any) => a.confirmMatchResult('A')]) {
    const app = harness(true);
    invoke(app.render().props.value);
    await new Promise(resolve => setImmediate(resolve));
    assert.equal(app.modal(), undefined);
    assert.equal(app.writes.length, 1);
    assert.notEqual(app.writes[0].admin, true);
  }
});

test('Pausing and resetting a started game keeps a substituted player behind first-time arrivals', async () => {
  const app = harness(true);
  const { toggleTimer, resetTimer, substitutePlayer, checkInPlayer } = app.render().props.value;
  const outgoing = app.savedState().currentMatch!.teamA.playerIds[0];
  toggleTimer();
  toggleTimer();
  resetTimer();
  substitutePlayer(outgoing, 'p11');
  checkInPlayer('p12');
  await new Promise(resolve => setImmediate(resolve));

  const saved = app.savedState();
  assert.equal(saved.currentMatch!.timer.accumulatedSeconds, 0);
  assert.equal(saved.currentMatch!.timer.isRunning, false);
  assert.ok(saved.hasPlayedToday.includes(outgoing));
  assert.deepEqual(Array.from(saved.queue), ['p12', outgoing]);
  assert.equal(app.modal(), undefined);
});

test('Repeated timer commands from two devices preserve the requested running state', async () => {
  const app = harness(true);
  const { toggleTimer } = app.render().props.value;
  toggleTimer(true);
  toggleTimer(true);
  await new Promise(resolve => setImmediate(resolve));

  const startedAt = app.savedState().currentMatch!.timer.lastStartedAt;
  assert.equal(app.savedState().currentMatch!.timer.isRunning, true);
  assert.ok(startedAt);

  app.render().props.value.toggleTimer(false);
  app.render().props.value.toggleTimer(false);
  await new Promise(resolve => setImmediate(resolve));
  assert.equal(app.savedState().currentMatch!.timer.isRunning, false);
  assert.equal(app.savedState().currentMatch!.timer.lastStartedAt, null);
  assert.ok(app.savedState().currentMatch!.timer.accumulatedSeconds >= 0);
});

test('Result review waits for first-game penalties, then submits the edited next lineup with fixed colors', () => {
  let state = getInitialState();
  state.dayActive = true;
  state.dayId = 'day-test';
  state.presentPlayers = Object.values(state.players).slice(0, 12).map(p => ({ id: p.id, name: p.name, arrivedAt: 1 }));
  state = startInitialMatch(state);
  const red = state.currentMatch!.teamB.playerIds;
  const hooks: unknown[] = [];
  let hook = 0;
  let confirmed: ReturnType<typeof getInitialState> | undefined;
  const jsx = (type: unknown, props: any) => ({ type, props });
  const module = { exports: {} as { MatchResultModal: (props: { onClose: () => void }) => any } };
  const requireMock = (id: string) => {
    if (id === 'react') return { useEffect: () => {}, useRef: () => ({ current: null }), useState: (initial: unknown) => {
      const index = hook++;
      if (!(index in hooks)) hooks[index] = initial;
      return [hooks[index], (value: unknown) => { hooks[index] = value; }];
    } };
    if (id === 'react/jsx-runtime') return { jsx, jsxs: jsx };
    if (id === 'lucide-react') return { CheckCircle2: 'Check', X: 'X' };
    if (id.includes('utils/domain')) return domain;
    if (id.includes('context/AppContext')) return { useApp: () => ({ state, historyLoading: false,
      confirmMatchResult: (winner: 'A' | 'B', selection: domain.NextMatchSelection) => {
        confirmed = domain.finishCurrentMatch(state, winner, selection);
      }
    }) };
    throw new Error(`Unexpected import ${id}`);
  };
  const source = ts.transpileModule(readFileSync('src/components/MatchResultModal.tsx', 'utf8'), {
    compilerOptions: { module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX }
  }).outputText;
  vm.runInNewContext(source, { exports: module.exports, require: requireMock });
  const nodes = (element: any): any[] => !element || typeof element !== 'object' ? []
    : Array.isArray(element) ? element.flatMap(nodes) : [element, ...nodes(element.props?.children)];
  const render = () => { hook = 0; return nodes(module.exports.MatchResultModal({ onClose: () => {} })); };
  assert.equal(render().find(n => n.props?.type === 'submit').props.disabled, true);
  render().find(n => n.props?.type === 'radio' && n.props.value === 'B').props.onChange();
  const preview = render();
  assert.deepEqual(Array.from(preview.filter(n => n.type === 'section' && n.props['aria-label']), n => n.props['aria-label']),
    ['Time Azul', 'Time Vermelho']);
  const firstBlue = preview.find(n => n.props?.['aria-label'] === 'Time Azul, jogador 1');
  const plan = domain.planNextMatch(state, 'B')!;
  const reserve = plan.pool.find(id => !plan.blue.playerIds.includes(id) && !red.includes(id))!;
  firstBlue.props.onChange({ target: { value: red[0] } });
  assert.equal(render().find(n => n.props?.['aria-label'] === 'Time Vermelho, jogador 1').props.value, plan.blue.playerIds[0]);
  render().find(n => n.props?.['aria-label'] === 'Time Vermelho, jogador 2').props.onChange({ target: { value: reserve } });
  render().find(n => n.type === 'form').props.onSubmit({ preventDefault() {} });
  assert.equal(confirmed?.currentMatch?.teamA.playerIds[0], red[0]);
  assert.deepEqual(Array.from(confirmed?.currentMatch?.teamB.playerIds ?? []), [plan.blue.playerIds[0], reserve, ...red.slice(2)]);
  assert.equal(confirmed?.queue.at(-1), red[1]);

  state = confirmed!;
  hooks.length = 0;
  assert.ok(!render().some(n => n.props?.type === 'radio'));
  assert.equal(render().find(n => n.props?.type === 'submit').props.disabled, false);
});

test('All three reports use current player names and drop deleted player identities', () => {
  const state = getInitialState();
  const original = state.players.p1;
  const deleted = state.players.p2;
  const oldDay = new Date(2026, 0, 10, 20, 0, 0).getTime();
  const recentDay = new Date(2026, 11, 1, 20, 0, 0).getTime();
  state.matchHistory = [
    {
      id: 'match-reports', dayId: 'day-2026-12-01-a', playedAt: '09:00', timestamp: recentDay, winner: 'DRAW',
      teamA: { name: 'Time Azul', playerIds: [original.id], playerNames: [original.name], score: 1 },
      teamB: { name: 'Time Vermelho', playerIds: [deleted.id], playerNames: [deleted.name], score: 1 },
      goals: [
        { id: 'goal-1', team: 'A', playerId: original.id, playerName: original.name, minute: 2, timestamp: recentDay },
        { id: 'goal-2', team: 'B', playerId: deleted.id, playerName: deleted.name, minute: 7, timestamp: recentDay + 1 }
      ]
    },
    {
      id: 'match-old', dayId: 'day-2026-01-10-b', playedAt: '08:00', timestamp: oldDay, winner: 'A',
      teamA: { name: 'Time Azul', playerIds: [original.id], playerNames: [original.name], score: 3 },
      teamB: { name: 'Time Vermelho', playerIds: [deleted.id], playerNames: [deleted.name], score: 0 },
      goals: []
    }
  ];

  state.attendanceHistory = [
    {
      dayId: 'day-2026-12-01-a', date: '01/12/2026', completed: true,
      confirmedPlayers: [{ id: original.id, name: original.name }, { id: deleted.id, name: deleted.name }],
      presentPlayers: [{ id: original.id, name: original.name }, { id: deleted.id, name: deleted.name }]
    },
    {
      dayId: 'day-2026-01-10-b', date: '10/01/2026', completed: true,
      confirmedPlayers: [{ id: original.id, name: original.name }],
      presentPlayers: [{ id: original.id, name: original.name }]
    }
  ];

  let hook = 0;
  const hooks: unknown[] = [];
  const jsx = (type: unknown, props: any) => ({ type, props });
  const module = { exports: {} as { ReportsView: () => any } };
  const requireMock = (id: string) => {
    if (id === 'react') return { useState: (initial: unknown) => {
      const index = hook++;
      if (!(index in hooks)) hooks[index] = initial;
      return [hooks[index], (value: unknown) => { hooks[index] = value; }];
    } };
    if (id === 'react/jsx-runtime') return { jsx, jsxs: jsx };
    if (id === 'lucide-react') return { BarChart3: 'Chart', Clock: 'Clock' };
    if (id.includes('utils/reports')) return reports;
    if (id.includes('context/AppContext')) return { useApp: () => ({ state, historyLoading: false, hasMoreHistory: false, loadMoreHistory: () => {} }) };
    throw new Error(`Unexpected import ${id}`);
  };
  const source = ts.transpileModule(readFileSync('src/components/ReportsView.tsx', 'utf8'), {
    compilerOptions: { target: ts.ScriptTarget.ES2022, module: ts.ModuleKind.CommonJS, jsx: ts.JsxEmit.ReactJSX }
  }).outputText;
  vm.runInNewContext(source, { exports: module.exports, require: requireMock });
  const render = () => { hook = 0; return module.exports.ReportsView(); };
  const nodes = (element: any): any[] => !element || typeof element !== 'object' ? []
    : Array.isArray(element) ? element.flatMap(nodes) : [element, ...nodes(element.props?.children)];
  const content = (element: any): string => {
    if (typeof element === 'string' || typeof element === 'number') return String(element);
    if (Array.isArray(element)) return element.map(content).join('');
    return element?.props ? content(element.props.children) : '';
  };
  const openTab = (label: string) => nodes(render()).find(node =>
    node.type === 'button' && content(node).includes(label)).props.onClick();

  // Filter to Último dia so match-reports (draw 1x1) is isolated for 33% assertion
  openTab('Último dia');
  for (const label of ['Artilharia', 'Vitórias & Jogos', 'Histórico']) {
    openTab(label);
    const before = content(render());
    assert.ok(before.includes(original.name), label);
    assert.ok(before.includes(deleted.name), label);
    if (label === 'Vitórias & Jogos') {
      assert.ok(before.includes('33%'), 'Draw must count 1/3 points (33%)');
    }
    if (label === 'Histórico') {
      assert.ok(!before.includes('08:00'), 'Older match must be excluded in Último dia');
    }
  }

  openTab('Tempo total');
  openTab('Histórico');
  assert.ok(content(render()).includes('08:00'), 'Tempo total includes older match');

  const updatedName = 'Lucas Atualizado';
  state.players[original.id] = { ...original, name: updatedName };
  delete state.players[deleted.id];
  for (const label of ['Artilharia', 'Vitórias & Jogos', 'Histórico']) {
    openTab(label);
    const after = content(render());
    assert.ok(after.includes(updatedName));
    assert.ok(!after.includes(original.name));
    assert.ok(!after.includes(deleted.name));
  }
  openTab('Histórico');
  const history = content(render());
  assert.ok(history.includes('Time Azul (1)'));
  assert.ok(history.includes('(1) Time Vermelho'));
  assert.ok(history.includes("Time Vermelho (7')"));
  assert.equal(state.matchHistory[0].goals[0].playerName, original.name);
  assert.equal(state.matchHistory[0].goals[1].playerName, deleted.name);
});
