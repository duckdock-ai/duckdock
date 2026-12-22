import './kit/core.js';
import { expect, test } from 'bun:test';
import { runToolsOf } from '../src/flows/bridge.js';
import { emptyOutcome } from '../src/flows/runtools.js';
import { stepType } from '../src/flows/stepRegistry.js';
import { STEP } from '../src/shapes/steps.shared.js';
import type { ToolContext } from '../src/knowledge/memory.js';
import type { Skill } from '../src/knowledge/skills.js';
import '../src/tasks/taskTools.js';
import { m } from '../src/platform/i18n.js';
import '../src/improve/problems.js';
import { errorText } from './kit/errorText.js';

const base: ToolContext = { projectId: 'p', taskId: 't', author: 'Coder', readOnly: false, role: 'work', outcome: emptyOutcome() };
const reviewer: ToolContext = { ...base, readOnly: true, role: 'review' };
const skill: Skill = { name: 'doubt', description: '', scope: 'bundled', origin: '', learned: '', path: '', enabled: true, sourceOn: true, pinned: false, loaded: 0, lastLoaded: null, stale: false, archived: false, unmet: [], shadowed: [] };
const loaded = (ctx: ToolContext) => runToolsOf(ctx).filter((tool) => tool.loaded).map((tool) => tool.name).sort();
const offered = (ctx: ToolContext) => runToolsOf(ctx).map((tool) => tool.name);

const WORKING_SET = ['ask_operator', 'block_task', 'leave_note', 'memory_read', 'memory_search', 'propose_task', 'report_problem', 'report_result', 'submit_review', 'task_context'];

test('a work step and a review step start with one working set loaded, so both send the same tool list, and keep the rest of their tools deferred behind tool search', () => {
  expect(loaded(base)).toEqual(WORKING_SET);
  expect(loaded(reviewer)).toEqual(WORKING_SET);
  const names = offered(base);
  for (const deferred of ['memory_save', 'diagram_create', 'skill_create', 'start_process', 'map_search', 'map_area', 'map_explain', 'map_impact', 'map_path', 'map_diff', 'ask_doubter', 'attach_file', 'skill_read']) expect(names).toContain(deferred);
});

test('a work step and a review step are offered the same tools, and a tool of the other role is refused when it is called', async () => {
  expect(offered(reviewer)).toEqual(offered(base));
  const refusedFor = (ctx: ToolContext, name: string) => Promise.resolve().then(() => runToolsOf(ctx).find((tool) => tool.name === name)?.run({}, ctx));
  for (const writer of ['memory_save', 'diagram_create', 'skill_create', 'plan_change', 'attach_file']) expect(refusedFor(reviewer, writer)).rejects.toThrow();
  expect(refusedFor(base, 'submit_review')).rejects.toThrow();
});

test('what a step asks for leaves the loaded tools as they are: the knowledge step, a doubt step, an output file and attached skills', () => {
  const knowledge: ToolContext = { ...reviewer, stepTools: stepType(STEP.knowledge)?.tools ?? [] };
  for (const asking of [knowledge, { ...base, contract: { doubt: true, marks: false } }, { ...base, output: { file: 'file' } }, { ...base, skills: [skill] }]) expect(loaded(asking)).toEqual(WORKING_SET);
});

test('the knowledge step may call the memory writers it names although it only reads code', async () => {
  const knowledge: ToolContext = { ...reviewer, stepTools: stepType(STEP.knowledge)?.tools ?? [] };
  const answerOf = async (ctx: ToolContext) => { try { return String(await runToolsOf(ctx).find((tool) => tool.name === 'memory_save')?.run({}, ctx)); } catch (e) { return errorText(e); } };
  const refusal = m().toolOfOtherStep('memory_save', 'submit_review');
  expect(await answerOf(reviewer)).toBe(refusal);
  expect(await answerOf(knowledge)).not.toBe(refusal);
});

test('the linked project readers exist only in a project with linked projects', () => {
  expect(offered(base)).not.toContain('linked_read');
  expect(offered({ ...base, linked: [{ id: 'q', name: 'other', note: '', repo_path: '/tmp', base_branch: 'main' }] })).toContain('linked_read');
});
