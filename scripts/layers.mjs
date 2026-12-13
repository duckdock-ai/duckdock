import { spawnSync } from 'node:child_process';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

const home = mkdtempSync(join(tmpdir(), 'duckdock-layers-'));
const ran = spawnSync('bun', ['server/src/proofs/layers.ts'], { stdio: 'inherit', env: { ...process.env, DUCKDOCK_HOME: home } });
rmSync(home, { recursive: true, force: true });
process.exit(ran.status ?? 1);
