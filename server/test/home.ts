import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';

process.env.DUCKDOCK_HOME = mkdtempSync(join(tmpdir(), 'duckdock-test-'));
const { setSetting } = await import('../src/db.js');
setSetting('knowledge_terms_model', '');
await import('../src/plugins/core/index.js');
