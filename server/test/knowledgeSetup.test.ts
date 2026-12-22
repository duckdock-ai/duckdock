import { expect, test } from 'bun:test';
import { copyFileSync, mkdirSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createProject, setSetting } from '../src/db.js';
import { setupKnowledge } from '../src/admin/setup.js';
import { knowledgeDocumentsList } from '../src/knowledge/indexCommands.js';
import { run } from '../src/platform/command.js';

setSetting('service_terms_model', '');

const FIXTURES = join(import.meta.dir, 'kit', 'fixtures', 'knowledge');
const operator = { kind: 'operator' as const };

test('the knowledge step shows what it would search and leaves out, and changes nothing until the person agrees', async () => {
  const repo = mkdtempSync(join(tmpdir(), 'duckdock-step-'));
  mkdirSync(join(repo, 'docs'));
  writeFileSync(join(repo, 'README.md'), '# Shop\nThe shop sells tea.');
  writeFileSync(join(repo, 'AGENTS.md'), '# Rules\nNever deploy on Friday.');
  copyFileSync(join(FIXTURES, 'settlement.pdf'), join(repo, 'docs/settlement.pdf'));
  copyFileSync(join(FIXTURES, 'scanned.pdf'), join(repo, 'docs/scanned.pdf'));
  const project = createProject({ name: 'Step', repo_path: repo, base_branch: 'main', slots: 1 });
  const offer = await run(setupKnowledge, { project_id: project.id }, operator);
  const byPath = new Map(offer.documents.files.map((f) => [f.path, f]));
  expect(offer.documents.on).toBe(false);
  expect(byPath.get('docs/settlement.pdf')?.chunks).toBeGreaterThan(0);
  expect(byPath.get('docs/scanned.pdf')?.reason).toBe('no_text');
  expect(byPath.has('AGENTS.md')).toBe(false);
  expect(offer.documents.rules).toEqual(['AGENTS.md']);
  expect(offer.terms.requests).toBe([...byPath.values()].reduce((sum, f) => sum + f.chunks, 0));
  expect(run(knowledgeDocumentsList, { project_id: project.id }, operator).documents).toEqual([]);
});
