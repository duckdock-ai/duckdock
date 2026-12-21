import { expect, test } from 'bun:test';
import { Database } from 'bun:sqlite';
import { migrate } from '../src/db/migrate.js';
import { MIGRATIONS } from '../src/db/migrations.gen.js';

const DROP = '20261221125923_drop_unsandboxed_reads';

test('a project that allowed reads without a sandbox keeps loading once the setting is gone', () => {
  const db = new Database(':memory:');
  const upTo = MIGRATIONS.findIndex((one) => one.id === DROP);
  expect(upTo).toBeGreaterThan(0);
  migrate(db, () => undefined, MIGRATIONS.slice(0, upTo));
  db.run("INSERT INTO projects (id, name, repo_path, base_branch, created, unsandboxed_reads) VALUES ('p1', 'Windows box', '/nowhere', 'main', 1, 'on')");
  migrate(db, () => undefined, MIGRATIONS);
  const columns = db.query<{ name: string }, []>('PRAGMA table_info(projects)').all().map((one) => one.name);
  expect(columns).not.toContain('unsandboxed_reads');
  expect(db.query<{ name: string; isolation: string }, []>("SELECT name, isolation FROM projects WHERE id = 'p1'").get()).toEqual({ name: 'Windows box', isolation: 'on' });
});
