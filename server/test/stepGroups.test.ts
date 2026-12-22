import './kit/core.js';
import { afterAll, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import '../src/flows/dispatcher.js';
import { createPipeline, createProject, getPipeline, type Stage } from '../src/db.js';
import { run, type Actor } from '../src/platform/command.js';
import { pipelineGroup, pipelineUngroup } from '../src/flows/groupCommands.js';
import { pipelineGraphSave } from '../src/flows/pipelineCommands.js';
import { groupProblem } from '../src/shapes/stepGroups.shared.js';
import { END, START } from '../src/shapes/pipeline.shared.js';

const folder = mkdtempSync(join(tmpdir(), 'duckdock-groups-'));
afterAll(() => rmSync(folder, { recursive: true, force: true }));
createProject({ name: 'Groups', repo_path: folder, base_branch: 'main', slots: 1 });
const operator: Actor = { kind: 'operator' };
const step = (id: string, name: string): Stage => ({ id, name, kind: 'command', agent_id: '', settings: { command: 'true' } });
const chain = [{ from: START, to: 'a', on: 'pass' }, { from: 'a', to: 'b', on: 'pass' }, { from: 'b', to: 'c', on: 'pass' }, { from: 'c', to: END, on: 'pass' }];
const known = new Set(['a', 'b', 'c']);

test('a group is one connected section with one way in and one way out, without the start or the end', () => {
  expect(groupProblem(['a', 'b'], known, chain, [])).toBeNull();
  expect(groupProblem(['b'], known, chain, [])).toBeNull();
  expect(groupProblem(['a', 'c'], known, chain, [])).toBe('entries');
  expect(groupProblem([START, 'a'], known, chain, [])).toBe('terminal');
  expect(groupProblem(['a'], known, chain, [{ name: 'Other', steps: ['a'] }])).toBe('grouped');
  const side = [...chain, { from: START, to: 'b', on: 'fail' }];
  expect(groupProblem(['a', 'b'], known, side, [])).toBe('entries');
  const leaves = [...chain, { from: 'a', to: END, on: 'fail' }];
  expect(groupProblem(['a', 'b'], known, leaves, [])).toBe('exits');
  const loop = [...chain, { from: 'b', to: 'a', on: 'fail' }];
  expect(groupProblem(['a', 'b'], known, loop, [])).toBeNull();
});

test('the lead agent frames steps by name, and a save that breaks the rule is refused', () => {
  const made = createPipeline({ name: 'Framed', stages: [step('a', 'Build'), step('b', 'Test'), step('c', 'Ship')], edges: chain });
  const framed = run(pipelineGroup, { id: made.id, steps: ['Build', 'Test'], description: 'Make sure it works' }, operator);
  expect(framed.groups[framed.group]).toEqual({ name: 'Group 1', description: 'Make sure it works', steps: ['a', 'b'] });
  expect(() => run(pipelineGroup, { id: made.id, steps: ['Build', 'Ship'] }, operator)).toThrow();
  const layout = getPipeline(made.id)?.layout;
  expect(layout).toBeDefined();
  if (!layout) return;
  expect(() => run(pipelineGraphSave, { id: made.id, layout: { ...layout, groups: { bad: { name: 'Bad', steps: ['a', 'c'] } } } }, operator)).toThrow();
  run(pipelineGraphSave, { id: made.id, stages: [{ id: 'a', name: 'Build', kind: 'command', settings: { command: 'true' } }, { id: 'c', name: 'Ship', kind: 'command', settings: { command: 'true' } }], edges: [{ from: START, to: 'a', on: 'pass' }, { from: 'a', to: 'c', on: 'pass' }, { from: 'c', to: END, on: 'pass' }] }, operator);
  expect(getPipeline(made.id)?.layout.groups?.[framed.group]?.steps).toEqual(['a']);
  run(pipelineUngroup, { id: made.id, group: framed.group }, operator);
  expect(getPipeline(made.id)?.layout.groups).toEqual({});
});
