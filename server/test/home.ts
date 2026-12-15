import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.DUCKDOCK_HOME = mkdtempSync(join(tmpdir(), 'duckdock-test-'));
const { createConnection, openDatabase, setSetting } = await import('../src/db.js');
openDatabase();
setSetting('knowledge_terms_model', '');
createConnection({ name: 'Claude Code', runtime: 'claude-code', provider: 'claude' });
await import('../src/plugins/core/index.js');
