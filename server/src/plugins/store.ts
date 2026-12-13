import { mkdirSync } from 'node:fs';
import { join } from 'node:path';
import { Database } from 'bun:sqlite';
import { drizzle, type SQLiteBunDatabase } from 'drizzle-orm/bun-sqlite';
import { z } from 'zod';
import { DUCKDOCK_HOME } from '../platform/home.js';
import { applyJournaled, type JournaledStep, type Ledger } from '../db/migrate.js';
import { copyDatabase } from '../db/backup.js';

export type PluginDb = SQLiteBunDatabase;
export interface PluginMigration { id: string; up: string[] | ((db: PluginDb) => void) }
export interface StoreSpec { migrations: PluginMigration[] }

const OWNER_FOLDER = 0o700;
const DATA_FILE = 'data.db';
const BACKUPS = 'backups';
const KEPT_BACKUPS = 5;
const BUSY_WAIT_MS = 5000;
const MAX_MIGRATION_ID_CHARS = 100;
const MIGRATION_ID = new RegExp(`^[A-Za-z0-9][A-Za-z0-9_.-]{0,${MAX_MIGRATION_ID_CHARS - 1}}$`);

const runsUp = z.custom<(db: PluginDb) => void>((value) => typeof value === 'function');
const specShape = z.object({
  migrations: z.array(z.object({ id: z.string().regex(MIGRATION_ID), up: z.union([z.array(z.string().min(1)), runsUp]) })),
});

const open = new Map<string, () => void>();
export const pluginDataRoot = () => join(DUCKDOCK_HOME, 'plugin-data');
export const pluginDataDir = (plugin: string) => join(pluginDataRoot(), plugin);
export const closePluginStore = (plugin: string) => { open.get(plugin)?.(); };

const ledgerOf = (plugin: string): Ledger => ({
  journal: 'duckdock_migration',
  newer: (unknown) => `the store of "${plugin}" was written by a newer version of the plugin (migrations ${unknown.join(', ')} are unknown to this one)`,
  unjournaled: `the store of "${plugin}" has tables but no migration journal; remove it with plugin.remove with data, or move ${join(pluginDataDir(plugin), DATA_FILE)} away`,
  failed: (id, reason) => `the store migration "${id}" of "${plugin}" failed and was rolled back: ${reason}`,
});

function stepsOf(migrations: PluginMigration[], orm: PluginDb): JournaledStep[] {
  return migrations.map(({ id, up }) => ({ id, apply: (db) => { if (typeof up === 'function') up(orm); else for (const statement of up) db.exec(statement); } }));
}

export function readStoreSpec(given: unknown): StoreSpec {
  const read = specShape.safeParse(given);
  if (!read.success) throw new Error(`store takes { migrations: [{ id, up }] } where up is a list of SQL statements or a function: ${read.error.issues.map((issue) => `${issue.path.join('.') || 'store'} ${issue.message}`).join('; ')}`);
  const ids = read.data.migrations.map((one) => one.id);
  const twice = ids.find((id, at) => ids.indexOf(id) !== at);
  if (twice) throw new Error(`the store migration id "${twice}" is given twice`);
  return read.data;
}

export function openPluginStore(plugin: string, spec: StoreSpec): { db: PluginDb; close: () => void } {
  if (open.has(plugin)) throw new Error(`the plugin "${plugin}" opened its store already`);
  const dir = pluginDataDir(plugin);
  mkdirSync(dir, { recursive: true, mode: OWNER_FOLDER });
  const client = new Database(join(dir, DATA_FILE), { create: true });
  client.exec('PRAGMA journal_mode = WAL');
  client.exec('PRAGMA foreign_keys = ON');
  client.exec(`PRAGMA busy_timeout = ${BUSY_WAIT_MS}`);
  const orm = drizzle({ client });
  try {
    applyJournaled(client, stepsOf(spec.migrations, orm), ledgerOf(plugin), () => copyDatabase(client, { dir: join(dir, BACKUPS), prefix: 'data-', kept: KEPT_BACKUPS }));
  } catch (e) {
    client.close();
    throw e;
  }
  const close = () => { if (open.get(plugin) !== close) return; open.delete(plugin); client.close(); };
  open.set(plugin, close);
  return { db: orm, close };
}
