import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const home = mkdtempSync(join(tmpdir(), 'duckdock-search-eval-'));
const models = process.argv.slice(2);
const ran = spawnSync('bun', ['server/src/knowledge/searchEval.ts', ...models], { stdio: 'inherit', env: { ...process.env, DUCKDOCK_HOME: home } });
rmSync(home, { recursive: true, force: true });
process.exit(ran.status ?? 1);
