import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.DUCKDOCK_HOME = mkdtempSync(join(tmpdir(), 'duckdock-test-'));
await import('../src/plugins/core/index.js');
