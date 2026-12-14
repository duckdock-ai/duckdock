import { readFileSync, writeFileSync } from 'node:fs';
import { resolve } from 'node:path';
import { catalogFromModelsDev, MODELS_DEV_URL } from '../server/src/agents/modelCatalog.js';

const ROOT = resolve(import.meta.dirname, '..');
const TARGET = resolve(ROOT, 'server/src/agents/modelCatalog.json');
const FETCH_TIMEOUT_MS = 30_000;

const from = process.argv[2];
const raw = from ? readFileSync(from, 'utf8') : await fetch(MODELS_DEV_URL, { signal: AbortSignal.timeout(FETCH_TIMEOUT_MS) }).then((r) => {
  if (!r.ok) throw new Error(`${MODELS_DEV_URL} answered ${r.status}`);
  return r.text();
});
const catalog = catalogFromModelsDev(raw);
writeFileSync(TARGET, `${JSON.stringify(catalog)}\n`);
const count = Object.values(catalog).reduce((n, models) => n + Object.keys(models).length, 0);
process.stdout.write(`model-catalog: ${count} models from ${from ?? MODELS_DEV_URL} written to ${TARGET}\n`);
