import { readdir, readFile, writeFile } from 'node:fs/promises';
import { dirname, join, resolve } from 'node:path';
import { fileURLToPath } from 'node:url';

const projectRoot = resolve(dirname(fileURLToPath(import.meta.url)), '..');
const outputDir = join(projectRoot, 'dist');
const assetsDir = join(outputDir, 'assets');
const serviceWorkerPath = join(outputDir, 'sw.js');
const assetFiles = await readdir(assetsDir);
const buildAssets = assetFiles
  .filter(file => /\.(?:js|css)$/.test(file))
  .sort()
  .map(file => `/assets/${file}`);

if (buildAssets.length === 0) {
  throw new Error('O build não gerou arquivos JavaScript ou CSS para o pré-cache.');
}

const serviceWorker = await readFile(serviceWorkerPath, 'utf8');
const placeholder = 'const BUILD_ASSETS = [];';

if (!serviceWorker.includes(placeholder)) {
  throw new Error('Não foi possível encontrar a lista de arquivos do pré-cache no service worker.');
}

await writeFile(
  serviceWorkerPath,
  serviceWorker.replace(placeholder, `const BUILD_ASSETS = ${JSON.stringify(buildAssets)};`)
);
