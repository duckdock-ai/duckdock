import type { Database } from 'bun:sqlite';
import { MIGRATIONS } from './migrations.gen.js';

export const NEWER_DATA_EXIT = 76;
export class NewerData extends Error {}

export interface Migration { id: string; statements: string[] }
export interface JournaledStep { id: string; apply: (db: Database) => void }
export interface Ledger { journal: string; newer: (unknown: string[]) => string; unjournaled: string; failed: (id: string, reason: string) => string }

const CORE_LEDGER: Ledger = {
  journal: 'migration',
  newer: (unknown) => `this database was written by a newer DuckDock (migrations ${unknown.join(', ')} are unknown to this build). Update DuckDock, or put back a copy of the database made before the update.`,
  unjournaled: 'this database has tables but no migration journal: it was written before DuckDock kept one. Start with a fresh data folder.',
  failed: (id, reason) => `database migration ${id} failed and was rolled back: ${reason}`,
};

const hasTables = (db: Database, journal: string) => !!db.prepare(`SELECT 1 FROM sqlite_master WHERE type = 'table' AND name NOT LIKE 'sqlite_%' AND name <> '${journal}' LIMIT 1`).get();
const appliedIn = (db: Database, journal: string): string[] => (db.prepare(`SELECT id FROM ${journal} ORDER BY id`).all() as { id: string }[]).map((row) => row.id);

export const appliedMigrations = (db: Database, journal = CORE_LEDGER.journal): string[] => {
  db.exec(`CREATE TABLE IF NOT EXISTS ${journal} (id TEXT PRIMARY KEY, applied INTEGER NOT NULL)`);
  return appliedIn(db, journal);
};

interface BrokenLink { table: string; parent: string }

const linksOn = (db: Database) => (db.prepare('PRAGMA foreign_keys').get() as { foreign_keys: number } | null)?.foreign_keys === 1;

function checkLinks(db: Database) {
  const broken = db.prepare('PRAGMA foreign_key_check').all() as BrokenLink[];
  if (!broken.length) return;
  const pairs = [...new Set(broken.map((link) => `${link.table} -> ${link.parent}`))];
  throw new Error(`rows point at rows that are gone: ${pairs.join(', ')}`);
}

function applyInTransaction(db: Database, step: JournaledStep, ledger: Ledger) {
  db.exec('BEGIN');
  try {
    step.apply(db);
    checkLinks(db);
    db.prepare(`INSERT INTO ${ledger.journal} (id, applied) VALUES (?, ?)`).run(step.id, Date.now());
    db.exec('COMMIT');
  } catch (e) {
    db.exec('ROLLBACK');
    throw new Error(ledger.failed(step.id, e instanceof Error ? e.message : String(e)));
  }
}

function apply(db: Database, step: JournaledStep, ledger: Ledger) {
  const linked = linksOn(db);
  db.exec('PRAGMA foreign_keys = OFF');
  try {
    applyInTransaction(db, step, ledger);
  } finally {
    if (linked) db.exec('PRAGMA foreign_keys = ON');
  }
}

export function applyJournaled(db: Database, steps: JournaledStep[], ledger: Ledger, keepCopy: () => void): string[] {
  const fresh = !hasTables(db, ledger.journal);
  const applied = appliedMigrations(db, ledger.journal);
  const known = new Set(steps.map((step) => step.id));
  const unknown = applied.filter((id) => !known.has(id));
  if (unknown.length) throw new NewerData(ledger.newer(unknown));
  if (!fresh && !applied.length) throw new Error(ledger.unjournaled);
  const pending = steps.filter((step) => !applied.includes(step.id));
  if (!pending.length) return [];
  if (!fresh) keepCopy();
  for (const step of pending) apply(db, step, ledger);
  return pending.map((step) => step.id);
}

const statementsRun = (migration: Migration): JournaledStep => ({ id: migration.id, apply: (db) => { for (const statement of migration.statements) db.exec(statement); } });

export function migrate(db: Database, keepCopy: () => void, migrations: Migration[] = MIGRATIONS) {
  applyJournaled(db, migrations.map(statementsRun), CORE_LEDGER, keepCopy);
}
