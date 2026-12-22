import { expect, test } from 'bun:test';
import { createPermissionRule, getPermissionRule } from '../src/db.js';
import { orm } from '../src/db/connection.js';
import { permissionRules } from '../src/db/schema/index.js';
import { errorText } from './kit/errorText.js';

test('a failed query in a test names the SQLite reason, not only the query', () => {
  const rule = createPermissionRule({
    kind: 'command', pattern: 'ls', match: '', effect: 'allow', place: 'any', scope: 'project', scope_id: 'error-text', origin: 'template',
    template: '', category: '', risk: '', remember: 1, once: 0, note: '', by: '', ask_id: null,
  });
  const same = getPermissionRule(rule.id);
  if (!same) throw new Error('the rule was not stored');
  let said = '';
  try { orm.insert(permissionRules).values(same).run(); } catch (e) { said = errorText(e); }
  expect(said).toContain('Failed query: insert into "permission_rules"');
  expect(said).toContain('UNIQUE constraint failed: permission_rules.id');
});

test('a plain refusal reads as its message alone', () => {
  expect(errorText(new Error('no settings block'))).toBe('no settings block');
  expect(errorText('text')).toBe('text');
});
