import { expect, test } from 'bun:test';
import { settledMarkdown } from '../src/chat/markdownStream.shared.js';
import { withDeltas, withoutSettled } from '../src/chat/turnParts.shared.js';
import { stepCounts, stepTarget } from '../src/chat/steps.shared.js';

test('an unfinished code block is shown closed while it streams', () => {
  expect(settledMarkdown('Here:\n```ts\nconst a = 1;')).toBe('Here:\n```ts\nconst a = 1;\n```');
  expect(settledMarkdown('Done:\n```\nx\n```\nafter')).toBe('Done:\n```\nx\n```\nafter');
});

test('a table is held back until its header rule and each row are complete', () => {
  expect(settledMarkdown('Rows:\n| a | b |')).toBe('Rows:');
  expect(settledMarkdown('Rows:\n| a | b |\n|---|---|\n| 1 | 2 |\n| 3')).toBe('Rows:\n| a | b |\n|---|---|\n| 1 | 2 |');
});

test('an open emphasis, inline code or link on the last line does not break the text', () => {
  expect(settledMarkdown('This is **very')).toBe('This is **very**');
  expect(settledMarkdown('Run `bun te')).toBe('Run `bun te`');
  expect(settledMarkdown('See [the docs](https://exa')).toBe('See ');
  expect(settledMarkdown('Whole line.\n')).toBe('Whole line.\n');
});

test('streamed pieces are joined per part and a settled part leaves the live view', () => {
  const parts = withDeltas([], [{ key: '1:0', kind: 'thinking', delta: 'Hm' }, { key: '1:1', kind: 'text', delta: 'Hel' }, { key: '1:1', kind: 'text', delta: 'lo' }]);
  expect(parts).toEqual([{ key: '1:0', kind: 'thinking', text: 'Hm' }, { key: '1:1', kind: 'text', text: 'Hello' }]);
  expect(withoutSettled(parts, 'thinking')).toEqual([{ key: '1:1', kind: 'text', text: 'Hello' }]);
});

test('a step names what it touched, even when its input was cut short', () => {
  expect(stepTarget('{"file_path":"/repo/src/app.ts","limit":20}')).toBe('/repo/src/app.ts');
  expect(stepTarget('{"pattern":"todo","path":"src","glob":"*.ts","output_mode":"conte')).toBe('todo');
  expect(stepTarget('{"summary":"I split the app into four tasks.","changes":[{"command":"task.cre')).toBe('I split the app into four tasks.');
  expect(stepCounts(['Read', 'Read', 'Grep', 'Glob', 'create_task'])).toEqual({ read: 2, search: 2, action: 1 });
});
