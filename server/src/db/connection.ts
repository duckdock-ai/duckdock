import { closeSync, openSync } from 'node:fs';
import { join } from 'node:path';
import { Database } from 'bun:sqlite';
import { drizzle } from 'drizzle-orm/bun-sqlite';
import { DUCKDOCK_HOME, OWNER_ONLY, ensureHome } from '../platform/home.js';
import { lastWhenServerStops } from '../platform/serverStop.js';

export const DATABASE_FILE = 'duckdock.db';
const NOT_OPEN = 'The database is not open: the entry point opens it with openDatabase before anything reads or writes data';

const ormOf = (client: Database) => drizzle({ client });
type Orm = ReturnType<typeof ormOf>;
interface Opened { client: Database; orm: Orm }
let opened: Opened | null = null;

function current(): Opened {
  if (!opened) throw new Error(NOT_OPEN);
  return opened;
}

function forwardedTo<T extends object>(blank: T, pick: (one: Opened) => T): T {
  return new Proxy(blank, {
    get: (_, key) => {
      const target = pick(current());
      const value: unknown = Reflect.get(target, key);
      return typeof value === 'function' ? value.bind(target) : value;
    },
  });
}

export const db: Database = forwardedTo(Object.create(Database.prototype), (one) => one.client);
export const orm: Orm = forwardedTo(Object.create(null), (one) => one.orm);

export function openConnection(): Database {
  if (opened) return opened.client;
  ensureHome();
  const file = join(DUCKDOCK_HOME, DATABASE_FILE);
  closeSync(openSync(file, 'a', OWNER_ONLY));
  const client = new Database(file);
  opened = { client, orm: ormOf(client) };
  lastWhenServerStops(closeConnection);
  return client;
}

export function closeConnection(): void {
  const closing = opened;
  opened = null;
  closing?.client.close();
}
