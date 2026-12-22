import { expect, test } from 'bun:test';
import { stepNow, type StepWords } from '../../web/src/chat/stepNow.js';

const words: StepWords = {
  commands: { 'task.delete': 'Delete a task' },
  tools: { draft: 'Preparing a draft', list_tasks: 'Looking over the tasks', Read: 'Reading a file' },
  command: 'Running a DuckDock command',
  other: (tool) => `Using ${tool}`,
};

test('the running step of the lead reads in plain words, never as a tool name with its input', () => {
  expect(stepNow(words, { name: 'draft', target: 'I split the todo app into an epic' })).toBe('Preparing a draft');
  expect(stepNow(words, { name: 'command', target: 'task.delete' })).toBe('Delete a task');
  expect(stepNow(words, { name: 'list_tasks', target: '' })).toBe('Looking over the tasks');
  expect(stepNow(words, { name: 'Read', target: 'src/app.ts' })).toBe('Reading a file');
  expect(stepNow(words, { name: 'command', target: 'unknown.thing' })).toBe('Running a DuckDock command');
  expect(stepNow(words, { name: 'command', target: 'constructor' })).toBe('Running a DuckDock command');
  expect(stepNow(words, { name: 'some_new_tool', target: '{"x":1}' })).toBe('Using some new tool');
});
