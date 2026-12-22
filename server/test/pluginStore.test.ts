import { expect, test } from 'bun:test';
import { existsSync, readdirSync } from 'node:fs';
import { join } from 'node:path';
import { count, sql } from 'drizzle-orm';
import { integer, sqliteTable, text } from 'drizzle-orm/sqlite-core';
import { createProject, createTask, setSetting, writeExt } from '../src/db.js';
import { orm } from '../src/db/connection.js';
import { pluginState as pluginStateTable } from '../src/db/schema/index.js';
import { openPluginStore, pluginDataDir, readStoreSpec, type PluginMigration } from '../src/plugins/store.js';
import { MAX_STATE_NAMESPACE_BYTES, MAX_STATE_ROWS, MAX_STATE_VALUE_BYTES, pluginState } from '../src/plugins/state.js';
import { dataWithoutPlugin, forgetPluginData, pluginDataOf } from '../src/plugins/pluginData.js';
import { fakeClock } from './kit/clock.js';

const EXPIRES_AFTER_MS = 5;
const WAIT_PAST_MS = 30;
const NEAR_LIMIT_BYTES = 1_000_000;
const INSERT_BATCH = 1000;

const notes = sqliteTable('notes', { text: text().notNull(), at: integer().notNull().default(0) });
const first: PluginMigration = { id: '0001_notes', up: ['CREATE TABLE notes (text TEXT NOT NULL)'] };
const second: PluginMigration = { id: '0002_note_time', up: ['ALTER TABLE notes ADD COLUMN at INTEGER NOT NULL DEFAULT 0'] };
const seeded: PluginMigration = { id: '0003_seed', up: (db) => { db.insert(notes).values({ text: 'seeded', at: 3 }).run(); } };

function opened(plugin: string, migrations: PluginMigration[]) {
  const store = openPluginStore(plugin, readStoreSpec({ migrations }));
  const journal = store.db.all(sql`SELECT id FROM duckdock_migration ORDER BY id`);
  return { ...store, journal };
}

test('store migrations are known by id: only the new ones run, each once, after a copy of the store', () => {
  const one = opened('ids', [first]);
  one.db.run(sql`INSERT INTO notes (text) VALUES ('kept')`);
  one.close();
  const two = opened('ids', [second, first, seeded]);
  expect(two.journal).toEqual([{ id: '0001_notes' }, { id: '0002_note_time' }, { id: '0003_seed' }]);
  expect(two.db.select().from(notes).all()).toEqual([{ text: 'kept', at: 0 }, { text: 'seeded', at: 3 }]);
  two.close();
  expect(readdirSync(join(pluginDataDir('ids'), 'backups')).length).toBe(1);
  const three = opened('ids', [first, second, seeded]);
  expect(three.db.select({ n: count() }).from(notes).get()?.n).toBe(2);
  three.close();
  expect(readdirSync(join(pluginDataDir('ids'), 'backups')).length).toBe(1);
});

test('a store written by a newer version of the plugin is not opened', () => {
  opened('newer', [first, second]).close();
  expect(() => opened('newer', [first])).toThrow('0002_note_time');
});

test('a failing migration is rolled back whole and the earlier ones stay', () => {
  const broken: PluginMigration = { id: '0002_broken', up: ['CREATE TABLE tags (name TEXT)', 'INSERT INTO missing VALUES (1)'] };
  expect(() => opened('rolled', [first, broken])).toThrow('0002_broken');
  const fixed: PluginMigration = { id: '0002_broken', up: ['CREATE TABLE tags (name TEXT)'] };
  const again = opened('rolled', [first, fixed]);
  expect(again.journal).toEqual([{ id: '0001_notes' }, { id: '0002_broken' }]);
  again.close();
});

test('a store is opened once per plugin and its description is checked', () => {
  const open = opened('once', [first]);
  expect(() => opened('once', [first])).toThrow('already');
  open.close();
  expect(() => readStoreSpec(['CREATE TABLE notes (text TEXT)'])).toThrow('migrations');
  expect(() => readStoreSpec({ migrations: [first, first] })).toThrow('twice');
  expect(() => readStoreSpec({ migrations: [{ id: '../escape', up: [] }] })).toThrow('id');
});

test('plugin state keeps JSON per plugin and namespace, forgets expired keys and stays within its limits', async () => {
  const mine = pluginState('stateful', 'counts');
  const theirs = pluginState('other', 'counts');
  mine.set('seen', { n: 1 });
  theirs.set('seen', 'other');
  expect(mine.get('seen')).toEqual({ n: 1 });
  expect(pluginState('stateful').get('seen')).toBeUndefined();
  const clock = fakeClock();
  mine.set('brief', true, { ttl_ms: EXPIRES_AFTER_MS });
  clock.advance(WAIT_PAST_MS);
  expect(mine.get('brief')).toBeUndefined();
  expect(mine.entries().map((one) => one.key)).toEqual(['seen']);
  clock.restore();
  expect(() => mine.set('nothing', undefined)).toThrow('JSON');
  expect(() => mine.set('big', 'x'.repeat(MAX_STATE_VALUE_BYTES))).toThrow(String(MAX_STATE_VALUE_BYTES));
  expect(() => pluginState('stateful', 'Bad Namespace')).toThrow('namespace');
  expect(mine.delete('seen')).toBe(true);
  expect(theirs.get('seen')).toBe('other');

  const roomy = pluginState('stateful', 'roomy');
  const fits = Math.floor(MAX_STATE_NAMESPACE_BYTES / NEAR_LIMIT_BYTES);
  for (let i = 0; i < fits; i += 1) roomy.set(`k${i}`, 'x'.repeat(NEAR_LIMIT_BYTES));
  expect(() => roomy.set('one-more', 'x'.repeat(NEAR_LIMIT_BYTES))).toThrow(String(MAX_STATE_NAMESPACE_BYTES));
  roomy.set('k0', 'small');
  roomy.clear();
  expect(roomy.entries()).toEqual([]);

  const many = pluginState('stateful', 'many');
  const rows = Array.from({ length: MAX_STATE_ROWS }, (_, i) => ({ plugin_id: 'stateful', namespace: 'many', key: `k${i}`, value: String(i), created: Date.now(), expires: null }));
  for (let at = 0; at < rows.length; at += INSERT_BATCH) orm.insert(pluginStateTable).values(rows.slice(at, at + INSERT_BATCH)).run();
  expect(() => many.set('over', 1)).toThrow(String(MAX_STATE_ROWS));
  many.set('k1', 'replaced');
  expect(many.get('k1')).toBe('replaced');
});

test('the data of a plugin is listed when the plugin is gone and forgotten whole', () => {
  const project = createProject({ name: 'Data', repo_path: '/tmp/duckdock-plugin-data', base_branch: 'main', slots: 1 });
  const task = createTask({ project_id: project.id, title: 'Carries a value' });
  writeExt(task.id, [{ plugin: 'leaver', key: 'mood', value: '"calm"', v: 1 }]);
  pluginState('leaver').set('k', 1);
  setSetting('plugin.leaver.token', '"t"');
  opened('leaver', [first]).close();
  expect(pluginDataOf('leaver')).toEqual({ id: 'leaver', files: true, state_rows: 1, task_values: 1, settings: 1 });
  expect(dataWithoutPlugin(['leaver']).some((one) => one.id === 'leaver')).toBe(false);
  expect(dataWithoutPlugin([]).find((one) => one.id === 'leaver')).toMatchObject({ files: true, state_rows: 1, task_values: 1, settings: 1 });
  forgetPluginData('leaver');
  expect(pluginDataOf('leaver')).toEqual({ id: 'leaver', files: false, state_rows: 0, task_values: 0, settings: 0 });
  expect(existsSync(pluginDataDir('leaver'))).toBe(false);
});
