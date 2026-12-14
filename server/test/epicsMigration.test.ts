import { Database } from 'bun:sqlite';
import { expect, test } from 'bun:test';
import { migrate } from '../src/db/migrate.js';
import { MIGRATIONS } from '../src/db/migrations.gen.js';

const EPICS = /_epics$/;

test('stories become epics, and a saved filter by story filters by epic', () => {
  const db = new Database(':memory:');
  const at = MIGRATIONS.findIndex((one) => EPICS.test(one.id));
  migrate(db, () => undefined, MIGRATIONS.slice(0, at));
  db.exec("INSERT INTO projects (id, name, repo_path, base_branch, created) VALUES ('p', 'P', '/p', 'main', 1)");
  db.exec("INSERT INTO tasks (id, project_id, title, created, updated, kind) VALUES ('s', 'p', 'Goal', 1, 1, 'story'), ('t', 'p', 'Part', 1, 1, 'task')");
  db.exec(`INSERT INTO views (id, project_id, collection, name, settings, created, updated) VALUES ('v', 'p', 'tasks', 'By goal', '{"filter":{"property":"$story","op":"is_not_empty"}}', 1, 1)`);
  migrate(db, () => undefined, MIGRATIONS);
  expect(db.query('SELECT id, kind FROM tasks ORDER BY id').all()).toEqual([{ id: 's', kind: 'epic' }, { id: 't', kind: 'task' }]);
  expect(db.query("SELECT settings FROM views WHERE id = 'v'").get()).toEqual({ settings: '{"filter":{"property":"$epic","op":"is_not_empty"}}' });
});
