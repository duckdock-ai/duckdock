import { chmodSync, mkdirSync, readdirSync } from 'node:fs';
import { homedir } from 'node:os';
import { join, resolve } from 'node:path';

export const OWNER_ONLY = 0o600;
export const OWNER_ONLY_FOLDER = 0o700;
export const DEFAULT_HOME = join(homedir(), '.duckdock');
const TEST_RUN = 'test';

function resolveHome(): string {
  const home = process.env.DUCKDOCK_HOME ?? DEFAULT_HOME;
  if (process.env.NODE_ENV === TEST_RUN && resolve(home) === resolve(DEFAULT_HOME)) {
    throw new Error(`a test run must not open the live data folder ${DEFAULT_HOME}: set DUCKDOCK_HOME to a temporary folder, or run the tests through the preload server/test/kit/preload.ts (bun run test)`);
  }
  return home;
}

export const DUCKDOCK_HOME = resolveHome();

export function ensureHome(): void {
  mkdirSync(DUCKDOCK_HOME, { recursive: true, mode: OWNER_ONLY_FOLDER });
  chmodSync(DUCKDOCK_HOME, OWNER_ONLY_FOLDER);
  for (const entry of readdirSync(DUCKDOCK_HOME, { withFileTypes: true })) if (entry.isFile()) chmodSync(join(DUCKDOCK_HOME, entry.name), OWNER_ONLY);
}
