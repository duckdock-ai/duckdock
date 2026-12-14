import { expect, test } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createProject, saveMemory, setSetting } from '../src/db.js';
import { knowledgeNear } from '../src/knowledge/nearFiles.js';
import { knowledgeOnce } from '../src/agents/adapters/projectRules.js';

setSetting('knowledge_terms_model', '');

const OVERVIEW_PATHS = 14;
const root = mkdtempSync(join(tmpdir(), 'duckdock-near-'));
const project = createProject({ name: 'Near files', repo_path: root, base_branch: 'main', slots: 1 });
const gotcha = saveMemory({ project_id: project.id, kind: 'gotcha', title: 'Fees are rounded once', body: 'Round the fee only in `src/billing/fees.ts:12`; rounding twice lost a cent per order.', author: 'operator', origin: 'person' });
const folderNote = saveMemory({ project_id: project.id, kind: 'note', title: 'Exports are slow', body: 'Everything under `src/exports/` streams rows; do not load a whole table.', author: 'worker', origin: 'agent' });
saveMemory({ project_id: project.id, kind: 'note', title: 'Map of the code', body: Array.from({ length: OVERVIEW_PATHS }, (_, i) => `- \`src/area${i}/index.ts\``).join('\n'), author: 'operator', origin: 'person' });
const touch = (path: string) => ({ file_path: join(root, path) });

test('an agent that opens a file named in a confirmed gotcha gets the gotcha once', () => {
  const known = knowledgeOnce(knowledgeNear(project.id, root));
  const first = known.touched(touch('src/billing/fees.ts'));
  expect(first).toContain(`[${gotcha.id}] gotcha: Fees are rounded once (rule)`);
  expect(first).toContain('rounding twice lost a cent per order');
  expect(known.touched(touch('src/billing/fees.ts'))).toBe('');
  known.forget();
  expect(known.touched(touch('src/billing/fees.ts'))).toContain(gotcha.id);
});

test('a page that names a folder points to itself for every file inside it, as a note to check', () => {
  const known = knowledgeOnce(knowledgeNear(project.id, root));
  const said = known.touched({ command: 'cat src/exports/orders.ts' });
  expect(said).toContain(`[${folderNote.id}] note: Exports are slow (note)`);
  expect(said).toContain(`memory_read ${folderNote.id}`);
});

test('a page that names many paths is an overview and is not handed out for one of them', () => {
  const known = knowledgeOnce(knowledgeNear(project.id, root));
  expect(known.touched(touch('src/area3/index.ts'))).toBe('');
});

test('the own engine does not hand out again what its context already holds', () => {
  const near = knowledgeNear(project.id, root);
  const [one] = near([join(root, 'src/billing/fees.ts')], () => false);
  expect(one?.key).toBe(gotcha.id);
  expect(near([join(root, 'src/billing/fees.ts')], (_, text) => text === one?.text)).toEqual([]);
});
