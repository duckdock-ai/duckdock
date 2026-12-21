import { expect, test } from 'bun:test';
import { archiveFromText } from '../../web/src/projects/archive.js';

test('a project file is taken only whole, keeping every part the import reads', () => {
  const whole = { format: 'duckdock-project', version: 1, project: { name: 'Pond', remote: '' }, memory: [], memory_versions: [], tasks: [{ id: 't' }], pipelines: [], agents: [], chat: [], events: [] };
  expect(archiveFromText(JSON.stringify(whole))).toEqual(whole);
  expect(archiveFromText(JSON.stringify({ format: 'duckdock-project', project: { name: 'Pond' } }))).toBeNull();
  expect(archiveFromText(JSON.stringify({ ...whole, format: 'other' }))).toBeNull();
  expect(archiveFromText('{ not json')).toBeNull();
});
