import { join } from 'node:path';
import { Database } from 'bun:sqlite';
import { drizzle } from 'drizzle-orm/bun-sqlite';
import { DUCKDOCK_HOME } from '../platform/home.js';

export const db = new Database(join(DUCKDOCK_HOME, 'duckdock.db'));
export const orm = drizzle({ client: db });
