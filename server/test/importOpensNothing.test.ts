import { expect, test } from 'bun:test';
import { readdirSync, rmSync, writeFileSync } from 'node:fs';
import { join, relative } from 'node:path';
import { scratch } from './kit/temp.js';
import { runProgram } from './kit/process.js';

const SOURCE = join(import.meta.dir, '..', 'src');
const ENTRY_POINTS = ['index.ts', 'proofs/prove.ts', 'proofs/layers.ts', 'db/proveSchema.ts', 'knowledge/searchEval.ts', 'map/mapEval.ts', 'agents/adapters/duckdock/bwrapRun.ts', 'places/relayInside.ts'];
const IMPORT_WITHIN_MS = 120_000;

const modules = () => readdirSync(SOURCE, { recursive: true, encoding: 'utf8' })
  .filter((path) => /\.tsx?$/.test(path) && !path.endsWith('.d.ts') && !ENTRY_POINTS.includes(path));

test('importing every server module opens no database and creates nothing in the data folder', () => {
  const home = scratch('no-home');
  const script = join(scratch('imports'), 'imports.ts');
  writeFileSync(script, modules().map((path) => `await import(${JSON.stringify(join(SOURCE, path))});`).join('\n'));
  const ran = runProgram([process.execPath, script], { env: { ...process.env, HOME: home, DUCKDOCK_HOME: join(home, 'data'), BUN_RUNTIME_TRANSPILER_CACHE_PATH: '0' }, cwd: home });
  const made = readdirSync(home, { recursive: true, encoding: 'utf8' }).map((path) => relative(home, join(home, path)));
  rmSync(home, { recursive: true, force: true });
  rmSync(join(script, '..'), { recursive: true, force: true });
  expect(ran.stderr).toBe('');
  expect(ran.status).toBe(0);
  expect(made).toEqual([]);
}, IMPORT_WITHIN_MS);
