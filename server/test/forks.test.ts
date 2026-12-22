import './kit/core.js';
import { expect, test } from 'bun:test';
import '../src/flows/dispatcher.js';
import { flowProblems, moveBy, outcomeKind } from '../src/flows/route.js';
import { STEP } from '../src/shapes/steps.shared.js';
import { PASS, START, type Stage } from '../src/shapes/pipeline.shared.js';
import type { PipelineEdge } from '../src/db.js';
import { END } from '../src/flows/steps.js';
import { BRANCH_STATE, JOIN_VERDICT, joinVerdict } from '../src/shapes/join.shared.js';
import { joinFor, linesFrom } from '../src/shapes/fork.shared.js';
import { stepType } from '../src/flows/stepRegistry.js';

const step = (id: string, kind: string, settings?: Record<string, string>): Stage => ({ id, name: id, agent_id: '', kind, ...(settings ? { settings } : {}) });
const ask = step('ask', STEP.command, { command: 'true' });
const a = step('a', STEP.command, { command: 'true' });
const b = step('b', STEP.command, { command: 'true' });
const c = step('c', STEP.command, { command: 'true' });
const join = step('join', STEP.join);
const line = (from: string, to: string, on = PASS): PipelineEdge => ({ from, to, on });
const failsTo = (from: string, to: string) => line(from, to, 'fail');
const council = {
  stages: [ask, a, b, c, join],
  edges: [line(START, 'ask'), line('ask', 'a'), line('ask', 'b'), line('ask', 'c'), failsTo('ask', END), line('a', 'join'), failsTo('a', END), line('b', 'join'), failsTo('b', END), line('c', 'join'), failsTo('c', END), line('join', END)],
};
const isJoin = (s: Stage) => stepType(s.kind)?.joins === true;

test('an outcome may lead to several ducks, and the move is a fork that names where its lines meet', () => {
  expect(linesFrom(council.edges, 'ask', PASS)).toEqual(['a', 'b', 'c']);
  expect(joinFor(council, 'ask', PASS, isJoin)).toBe('join');
  expect(flowProblems(council)).toEqual([]);
  const move = moveBy({ ...council, max_loops: 1 }, ask, PASS, 0, () => false);
  expect(move).toMatchObject({ kind: 'fork', lines: ['a', 'b', 'c'], join: { id: 'join' } });
});

test('a fork whose lines never meet at a join, loop back to the fork, or share a join with another fork cannot be published', () => {
  const apart = { stages: [ask, a, b], edges: [line(START, 'ask'), line('ask', 'a'), line('ask', 'b'), failsTo('ask', END), line('a', END), failsTo('a', END), line('b', END), failsTo('b', END)] };
  expect(flowProblems(apart)).toContainEqual({ kind: 'forkNoJoin', step: 'ask', outcome: PASS });
  const back = { ...council, edges: council.edges.map((e) => (e.from === 'a' && e.on === 'fail' ? failsTo('a', 'ask') : e)) };
  expect(flowProblems(back)).toContainEqual({ kind: 'forkLoops', step: 'ask', outcome: PASS });
  const inner = { stages: [ask, a, b, c, join], edges: [line(START, 'ask'), line('ask', 'a'), line('ask', 'join'), failsTo('ask', END), line('a', 'b'), line('a', 'c'), failsTo('a', END), line('b', 'join'), failsTo('b', END), line('c', 'join'), failsTo('c', END), line('join', END)] };
  expect(flowProblems(inner)).toContainEqual({ kind: 'joinShared', step: 'join' });
});

test('the outcomes a join has follow its settings', () => {
  expect(outcomeKind(join, 'changes')).toBeUndefined();
  expect(outcomeKind(step('j', STEP.join, { returns: 'on' }), 'changes')?.rework).toBe(true);
  expect(outcomeKind(join, 'conflict')).toBeUndefined();
  expect(outcomeKind(step('j', STEP.join, { files: 'together' }), 'conflict')).toBeDefined();
});

test('a join waits only while a branch is alive, so a skipped branch never makes it wait', () => {
  const arrived = { state: BRANCH_STATE.arrived, returned: false };
  const skipped = { state: BRANCH_STATE.skipped };
  const live = { state: BRANCH_STATE.live };
  const failed = { state: BRANCH_STATE.failed };
  const all = { wait: 'all', returns: false } as const;
  expect(joinVerdict([arrived, skipped], all)).toBe(JOIN_VERDICT.pass);
  expect(joinVerdict([arrived, live], all)).toBe(JOIN_VERDICT.wait);
  expect(joinVerdict([skipped, skipped], all)).toBe(JOIN_VERDICT.pass);
  expect(joinVerdict([arrived, failed], all)).toBe(JOIN_VERDICT.fail);
  expect(joinVerdict([arrived, live], { wait: 'first', returns: false })).toBe(JOIN_VERDICT.pass);
  expect(joinVerdict([{ state: BRANCH_STATE.arrived, returned: true }, arrived], { wait: 'all', returns: true })).toBe(JOIN_VERDICT.return);
  expect(joinVerdict([{ state: BRANCH_STATE.arrived, returned: true }, arrived], all)).toBe(JOIN_VERDICT.pass);
});

test('the shipped templates are made only of general ducks and pass the publish check', async () => {
  const { SHIPPED_PIPELINES } = await import('../src/flows/shippedPipelines.js');
  for (const template of SHIPPED_PIPELINES) {
    const stages = template.steps.map((one) => ({ id: one.id, name: one.id, kind: one.kind, agent_id: '', ...(one.settings ? { settings: one.settings } : {}), ...(one.limits ? { limits: one.limits } : {}) }));
    expect(stages.every((one) => stepType(one.kind) !== undefined)).toBe(true);
    expect(flowProblems({ stages, edges: template.lines })).toEqual([]);
  }
});

test('a step that only reads needs no proof before a person, and a person alone still needs a line for the return', () => {
  const options = { id: 'options', name: 'Options', kind: 'work', agent_id: '', limits: { files: 'read' as const } };
  const decide = { id: 'decide', name: 'Decide', kind: 'human', agent_id: '' };
  expect(flowProblems({ stages: [options, decide], edges: [{ from: START, to: 'options', on: PASS }, { from: 'options', to: 'decide', on: PASS }, { from: 'decide', to: END, on: PASS }, { from: 'decide', to: 'options', on: 'changes' }] })).toEqual([]);
  expect(flowProblems({ stages: [decide], edges: [{ from: START, to: 'decide', on: PASS }, { from: 'decide', to: END, on: PASS }] })).toEqual([{ kind: 'noLine', step: 'Decide', outcome: 'changes' }]);
});
