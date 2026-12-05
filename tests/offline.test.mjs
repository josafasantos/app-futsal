import assert from 'node:assert/strict';
import { readdir, readFile } from 'node:fs/promises';
import { resolve } from 'node:path';
import test from 'node:test';
import vm from 'node:vm';

test('The production service worker precaches the build and serves its app shell offline', async () => {
  const serviceWorker = await readFile(resolve('dist/sw.js'), 'utf8');
  const assetFiles = await readdir(resolve('dist/assets'));
  const builtAssets = assetFiles.filter(file => /\.(?:js|css)$/.test(file));
  const listeners = new Map();
  const cachedAppShell = { name: 'cached index.html' };
  const onlineAppShell = { status: 200, clone: () => ({ name: 'newer index.html' }) };
  let installedAssets = [];
  let navigationResponse;
  let installation;
  let activation;
  let online = true;
  let openedCache;
  const deletedCaches = [];

  const cache = {
    addAll: async assets => { installedAssets = Array.from(assets); },
    match: async path => path === '/index.html' ? cachedAppShell : undefined,
    put: async () => { assert.fail('Navigation must not overwrite the precached HTML'); }
  };
  const sandbox = {
    self: {
      addEventListener: (name, listener) => listeners.set(name, listener),
      skipWaiting: async () => {},
      clients: { claim: async () => {} },
      location: { origin: 'https://app.test' }
    },
    caches: {
      open: async name => { openedCache = name; return cache; },
      keys: async () => ['another-app', 'na-quadra-futsal-v3', openedCache],
      delete: async name => { deletedCaches.push(name); }
    },
    URL,
    fetch: async () => {
      if (!online) throw new Error('Offline');
      return onlineAppShell;
    }
  };

  vm.runInNewContext(serviceWorker, sandbox);
  listeners.get('install')({ waitUntil: promise => { installation = promise; } });
  await installation;
  assert.match(openedCache, /^na-quadra-futsal-[a-f0-9]{16}$/);
  listeners.get('activate')({ waitUntil: promise => { activation = promise; } });
  await activation;
  assert.deepEqual(deletedCaches, ['na-quadra-futsal-v3']);

  for (const file of builtAssets) {
    assert.ok(installedAssets.includes(`/assets/${file}`), `${file} is missing from the precache`);
  }

  const navigate = () => listeners.get('fetch')({
    request: { method: 'GET', mode: 'navigate', url: 'https://app.test/' },
    respondWith: promise => { navigationResponse = promise; }
  });
  navigate();
  assert.equal(await navigationResponse, onlineAppShell);
  online = false;
  navigate();
  assert.equal(await navigationResponse, cachedAppShell);
});
