import { afterAll, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { adrBrief, glossaryBrief, guideName, workerGuides } from '../src/flows/projectGuides.js';

const root = mkdtempSync(join(tmpdir(), 'duckdock-guides-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));

test('a task agent gets the shared worker guide, its own guide, the glossary and the ADR list', () => {
  mkdirSync(join(root, 'docs', 'agents'), { recursive: true });
  mkdirSync(join(root, 'docs', 'adr'), { recursive: true });
  writeFileSync(join(root, 'docs', 'agents', 'worker.md'), 'Stop when the tests fail twice.');
  writeFileSync(join(root, 'docs', 'agents', 'code-reviewer.md'), 'Read the diff first.');
  writeFileSync(join(root, 'GLOSSARY.md'), '**Duck** — a step.\n_Avoid_: node');
  writeFileSync(join(root, 'docs', 'adr', '0001-sqlite.md'), '# Keep SQLite\nStatus: accepted\n');
  writeFileSync(join(root, 'docs', 'adr', 'notes.md'), '# not an ADR');
  expect(guideName('Code Reviewer')).toBe('code-reviewer.md');
  const guides = workerGuides(root, 'Code Reviewer');
  expect(guides).toContain('Stop when the tests fail twice.');
  expect(guides).toContain('Read the diff first.');
  expect(workerGuides(root, 'Coder')).not.toContain('Read the diff first.');
  expect(glossaryBrief(root)).toContain('_Avoid_: node');
  expect(adrBrief(root)).toContain('docs/adr/0001-sqlite.md: Keep SQLite (accepted)');
  expect(adrBrief(root)).not.toContain('notes.md');
  expect(adrBrief(mkdtempSync(join(tmpdir(), 'duckdock-none-')))).toBe('');
});
