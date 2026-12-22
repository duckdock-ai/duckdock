import { createConnection, type Connection } from '../../src/db.js';

export const claudeCodeConnection = (): Connection => createConnection({ name: 'Claude Code', runtime: 'claude-code', provider: 'claude' });
