import { Database } from 'bun:sqlite';
import { expect, test } from 'bun:test';
import { migrate, type Migration } from '../src/db/migrate.js';

const linked = (): Database => {
  const db = new Database(':memory:');
  db.exec('PRAGMA foreign_keys = ON');
  migrate(db, () => undefined, [{ id: '1_start', statements: [
    'CREATE TABLE `parents` (`id` text PRIMARY KEY, `name` text NOT NULL)',
    'CREATE TABLE `children` (`id` text PRIMARY KEY, `parent_id` text NOT NULL REFERENCES `parents`(`id`) ON DELETE CASCADE)',
  ] }]);
  db.exec("INSERT INTO parents VALUES ('p1', 'one'), ('p2', 'two')");
  db.exec("INSERT INTO children VALUES ('c1', 'p1'), ('c2', 'p1'), ('c3', 'p2')");
  return db;
};

const start: Migration = { id: '1_start', statements: [] };
const count = (db: Database, table: string) => (db.prepare(`SELECT count(*) AS n FROM ${table}`).get() as { n: number }).n;
const foreignKeys = (db: Database) => (db.prepare('PRAGMA foreign_keys').get() as { foreign_keys: number }).foreign_keys;

const rebuildParents: Migration = { id: '2_rebuild', statements: [
  'PRAGMA foreign_keys=OFF;',
  'CREATE TABLE `__new_parents` (`id` text PRIMARY KEY, `name` text NOT NULL, `note` text DEFAULT \'\' NOT NULL)',
  'INSERT INTO `__new_parents`(`id`, `name`) SELECT `id`, `name` FROM `parents`',
  'DROP TABLE `parents`',
  'ALTER TABLE `__new_parents` RENAME TO `parents`',
  'PRAGMA foreign_keys=ON;',
] };

test('a migration that rebuilds a table keeps the rows of tables that point at it', () => {
  const db = linked();
  migrate(db, () => undefined, [start, rebuildParents]);
  expect(count(db, 'parents')).toBe(2);
  expect(count(db, 'children')).toBe(3);
  expect(foreignKeys(db)).toBe(1);
});

test('a migration that leaves rows pointing at nothing is rolled back and keys stay on', () => {
  const db = linked();
  const dropsParent: Migration = { id: '2_drop', statements: [
    'CREATE TABLE `__new_parents` (`id` text PRIMARY KEY, `name` text NOT NULL)',
    "INSERT INTO `__new_parents` SELECT * FROM `parents` WHERE `id` = 'p1'",
    'DROP TABLE `parents`',
    'ALTER TABLE `__new_parents` RENAME TO `parents`',
  ] };
  expect(() => migrate(db, () => undefined, [start, dropsParent])).toThrow(/children/);
  expect(count(db, 'parents')).toBe(2);
  expect(count(db, 'children')).toBe(3);
  expect(foreignKeys(db)).toBe(1);
});
