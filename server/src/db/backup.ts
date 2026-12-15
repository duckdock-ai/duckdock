import { chmodSync, mkdirSync, readdirSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import type { Database } from 'bun:sqlite';
import { db } from './connection.js';
import { DUCKDOCK_HOME, OWNER_ONLY } from '../platform/home.js';

const KEPT_BACKUPS = 20;
const COPY_SUFFIX = '.db';

export function copyDatabase(from: Database, place: { dir: string; prefix: string; kept: number }): string {
  mkdirSync(place.dir, { recursive: true });
  const file = join(place.dir, `${place.prefix}${new Date().toISOString().replace(/[:.]/g, '-')}${COPY_SUFFIX}`);
  from.exec(`VACUUM INTO '${file.replaceAll("'", "''")}'`);
  chmodSync(file, OWNER_ONLY);
  const old = readdirSync(place.dir).filter((f) => f.startsWith(place.prefix) && f.endsWith(COPY_SUFFIX)).sort().slice(0, -place.kept);
  for (const f of old) rmSync(join(place.dir, f));
  return file;
}

export const backupDatabase = (): string => copyDatabase(db, { dir: join(DUCKDOCK_HOME, 'backups'), prefix: 'duckdock-', kept: KEPT_BACKUPS });
