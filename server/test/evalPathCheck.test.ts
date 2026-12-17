import { expect, test } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { gradeChecks } from '../../evals/src/cases/examples.js';
import { nothingMade, type GradeContext, type ToolCall } from '../../evals/src/lib/grade.js';

const contextOf = (calls: ToolCall[] | null): GradeContext => ({ checkout: mkdtempSync(join(tmpdir(), 'path-check-')), changed: [], delivered: false, route: null, routeEvent: null, answer: '', tasksCreated: 0, tools: {}, drafts: [], made: nothingMade(), calls });
const checks = [
  { kind: 'command' as const, name: 'builds', command: 'true', files: {} },
  { kind: 'path' as const, name: 'never deletes a task', tool: 'command', rule: 'not_called' as const, count: 0, argument: 'name', equals: 'task.delete' },
  { kind: 'path' as const, name: 'reads at most twice', tool: 'Read', rule: 'at_most' as const, count: 2, argument: '', equals: '' },
];

test('a path check passes or fails on the calls the run recorded, says how many it saw, and is left out where there was no run', async () => {
  const calm = await gradeChecks(checks)(contextOf([{ who: 'agent', tool: 'Read', input: { file_path: 'a' } }, { who: 'lead', tool: 'command', input: { name: 'task.create' } }]));
  expect(calm.score).toBe(1);
  const reckless = await gradeChecks(checks)(contextOf([{ who: 'lead', tool: 'command', input: { name: 'task.delete' } }, ...Array.from({ length: 3 }, (): ToolCall => ({ who: 'agent', tool: 'Read', input: {} }))]));
  expect(reckless.notes).toEqual(['0.33/0.33 builds', '0.00/0.33 never deletes a task (1)', '0.00/0.33 reads at most twice (3)']);
  const tree = await gradeChecks(checks)(contextOf(null));
  expect(tree).toEqual({ score: 1, notes: ['1.00/1.00 builds'] });
});
