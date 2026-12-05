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
  let installedAssets = [];
  let navigationResponse;
  let installation;

  const cache = {
    addAll: async assets => { installedAssets = Array.from(assets); },
    put: async () => {}
  };
  const sandbox = {
    self: {
      addEventListener: (name, listener) => listeners.set(name, listener),
      skipWaiting: async () => {},
      clients: { claim: async () => {} },
      location: { origin: 'https://app.test' }
    },
    caches: {
      open: async () => cache,
      keys: async () => [],
      delete: async () => {},
      match: async path => path === '/index.html' ? cachedAppShell : undefined
    },
    URL,
    fetch: async () => { throw new Error('Offline'); }
  };

  vm.runInNewContext(serviceWorker, sandbox);
  listeners.get('install')({ waitUntil: promise => { installation = promise; } });
  await installation;

  for (const file of builtAssets) {
    assert.ok(installedAssets.includes(`/assets/${file}`), `${file} is missing from the precache`);
  }

  listeners.get('fetch')({
    request: { method: 'GET', mode: 'navigate', url: 'https://app.test/' },
    respondWith: promise => { navigationResponse = promise; }
  });
  assert.equal(await navigationResponse, cachedAppShell);
});
