import { expect, test } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { outsideReach } from '../src/chat/leadReach.js';

const project = mkdtempSync(join(tmpdir(), 'duckdock-reach-'));
const skills = mkdtempSync(join(tmpdir(), 'duckdock-skills-'));
const roots = [project, skills];

test('the lead reads inside the project and the skill library only', () => {
  expect(outsideReach('Read', { file_path: join(project, 'src/a.ts') }, roots)).toBeNull();
  expect(outsideReach('Read', { file_path: 'src/a.ts' }, roots)).toBeNull();
  expect(outsideReach('Read', { file_path: join(skills, 'tdd/SKILL.md') }, roots)).toBeNull();
  expect(outsideReach('Grep', { pattern: '/etc', path: 'src' }, roots)).toBeNull();
  expect(outsideReach('Glob', { pattern: '**/*.ts' }, roots)).toBeNull();
});

test('a path outside the project is refused, however it is written', () => {
  expect(outsideReach('Read', { file_path: '/Users/someone/localprojects/reference/x.ts' }, roots)).toBe('/Users/someone/localprojects/reference/x.ts');
  expect(outsideReach('Read', { file_path: '../elsewhere/x.ts' }, roots)).not.toBeNull();
  expect(outsideReach('Grep', { pattern: 'x', path: '/Users/someone' }, roots)).not.toBeNull();
  expect(outsideReach('Glob', { pattern: '/Users/someone/**/*.md' }, roots)).not.toBeNull();
  expect(outsideReach('Glob', { pattern: '../../**/*.md' }, roots)).not.toBeNull();
});
