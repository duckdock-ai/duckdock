import { mkdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join } from 'node:path';

export const OWNER_ONLY = 0o600;
export const DEFAULT_HOME = join(homedir(), '.duckdock');
export const DUCKDOCK_HOME = process.env.DUCKDOCK_HOME ?? DEFAULT_HOME;
export const ensureHome = (): void => { mkdirSync(DUCKDOCK_HOME, { recursive: true }); };
