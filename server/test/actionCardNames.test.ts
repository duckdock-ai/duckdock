import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { actionItemName } from '../src/chat/action.shared.js';

const LABELS: Record<string, string> = { check_command: 'Check command', prepare_command: 'Prepare command', commands: 'Project commands' };
const DICTIONARY = readFileSync(join(import.meta.dir, '../../web/src/platform/i18n.tsx'), 'utf8');

test('a setting change in the chat names each setting by its label, not its key', () => {
  for (const [key, label] of Object.entries(LABELS)) {
    expect(DICTIONARY).toContain(`${key}: '${label}'`);
    expect(actionItemName('setting', { command: 'project.update', title: 'Todo app', id: key }, LABELS)).toBe(label);
  }
});

test('a setting without a label keeps its key, and other changes keep their title', () => {
  expect(actionItemName('setting', { command: 'release.set', title: '', id: 'release' }, LABELS)).toBe('release');
  expect(actionItemName('task', { command: 'task.create', title: 'Scaffold the project', id: 'a1b2c3d4' }, LABELS)).toBe('Scaffold the project');
});
