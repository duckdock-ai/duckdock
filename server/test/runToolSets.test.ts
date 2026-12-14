import { expect, test } from 'bun:test';
import { runToolsOf } from '../src/flows/bridge.js';
import { emptyOutcome } from '../src/flows/runtools.js';
import { stepType } from '../src/flows/stepRegistry.js';
import { STEP } from '../src/shapes/steps.shared.js';
import type { ToolContext } from '../src/knowledge/memory.js';
import type { Skill } from '../src/knowledge/skills.js';
import '../src/tasks/taskTools.js';

const base: ToolContext = { projectId: 'p', taskId: 't', author: 'Coder', readOnly: false, role: 'work', outcome: emptyOutcome() };
const reviewer: ToolContext = { ...base, readOnly: true, role: 'review' };
const skill: Skill = { name: 'doubt', description: '', scope: 'bundled', origin: '', learned: '', path: '', enabled: true, pinned: false, loaded: 0, lastLoaded: null, stale: false, archived: false, unmet: [] };
const loaded = (ctx: ToolContext) => runToolsOf(ctx).filter((tool) => tool.loaded).map((tool) => tool.name).sort();
const offered = (ctx: ToolContext) => runToolsOf(ctx).map((tool) => tool.name);

const WORKING_SET = ['ask_doubter', 'ask_operator', 'attach_file', 'block_task', 'leave_note', 'memory_read', 'memory_search', 'propose_task', 'report_result', 'skill_read', 'submit_review'];

test('a work step and a review step start with one working set loaded, so both send the same tool list, and keep the rest of their tools deferred behind tool search', () => {
  expect(loaded(base)).toEqual(WORKING_SET);
  expect(loaded(reviewer)).toEqual(WORKING_SET);
  const names = offered(base);
  for (const deferred of ['memory_save', 'diagram_create', 'skill_create', 'start_process', 'code_graph']) expect(names).toContain(deferred);
  expect(loaded({ ...base, contract: { doubt: true, marks: false }, output: { file: 'file' }, skills: [skill] })).toEqual(WORKING_SET);
});

test('a review step sees the same tools, and a tool that changes what it reviews is refused when called', async () => {
  expect(offered(reviewer)).toEqual(offered(base));
  for (const refused of ['memory_save', 'memory_edit_section', 'diagram_create', 'skill_create', 'skill_patch', 'model_confirm', 'ask_doubter', 'plan_change', 'service_request', 'attach_file']) {
    const tool = runToolsOf(reviewer).find((one) => one.name === refused);
    expect(await Promise.resolve().then(() => tool?.run({}, reviewer)).then(() => 'ran', (e: unknown) => String(e))).toContain('submit_review');
  }
});

test('a step type loads the tools it names: the knowledge step its memory writers', () => {
  const knowledge: ToolContext = { ...reviewer, stepTools: stepType(STEP.knowledge)?.tools ?? [] };
  expect(loaded(knowledge)).toEqual(expect.arrayContaining(['memory_edit_section', 'memory_save', 'submit_review']));
});

test('the linked project readers exist only in a project with linked projects', () => {
  expect(offered(base)).not.toContain('linked_read');
  expect(offered({ ...base, linked: [{ id: 'q', name: 'other', note: '', repo_path: '/tmp', base_branch: 'main' }] })).toContain('linked_read');
});
