import { expect, test } from 'bun:test';
import { mkdtempSync, readdirSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join, relative } from 'node:path';

const SOURCE = join(import.meta.dir, '..', 'src');
const ENTRY_POINTS = ['index.ts', 'proofs/prove.ts', 'proofs/layers.ts', 'db/proveSchema.ts', 'knowledge/searchEval.ts', 'map/mapEval.ts', 'agents/adapters/duckdock/bwrapRun.ts', 'places/relayInside.ts'];
const IMPORT_WITHIN_MS = 120_000;

const modules = () => readdirSync(SOURCE, { recursive: true, encoding: 'utf8' })
  .filter((path) => /\.tsx?$/.test(path) && !path.endsWith('.d.ts') && !ENTRY_POINTS.includes(path));

test('importing every server module opens no database and creates nothing in the data folder', () => {
  const home = mkdtempSync(join(tmpdir(), 'duckdock-no-home-'));
  const script = join(mkdtempSync(join(tmpdir(), 'duckdock-imports-')), 'imports.ts');
  writeFileSync(script, modules().map((path) => `await import(${JSON.stringify(join(SOURCE, path))});`).join('\n'));
  const ran = Bun.spawnSync([process.execPath, script], { env: { ...process.env, HOME: home, DUCKDOCK_HOME: join(home, 'data'), BUN_RUNTIME_TRANSPILER_CACHE_PATH: '0' }, cwd: home, stdout: 'pipe', stderr: 'pipe' });
  const made = readdirSync(home, { recursive: true, encoding: 'utf8' }).map((path) => relative(home, join(home, path)));
  rmSync(home, { recursive: true, force: true });
  rmSync(join(script, '..'), { recursive: true, force: true });
  expect(ran.stderr.toString()).toBe('');
  expect(ran.exitCode).toBe(0);
  expect(made).toEqual([]);
}, IMPORT_WITHIN_MS);
