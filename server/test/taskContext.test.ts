import { afterAll, beforeAll, expect, test } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createPipeline, createProject, createTask, getSetting, getTask, noteReport, saveMemory, setSetting, setTask } from '../src/db.js';
import { peopleStore } from '../src/db/people.js';
import { runToolsOf } from '../src/flows/bridge.js';
import { emptyOutcome } from '../src/flows/runtools.js';
import type { ToolContext } from '../src/knowledge/memory.js';
import { getLanguage, setLanguage } from '../src/platform/i18n.js';
import { END, PASS, START } from '../src/shapes/pipeline.shared.js';
import { DECIDER_SETTING } from '../src/shapes/decider.shared.js';
import '../src/tasks/taskTools.js';

const ACCESS = 'access';
const before = { language: getLanguage(), access: getSetting(ACCESS) ?? '' };
const people = [
  { id: 'person-anna', name: 'Anna', role: 'owner' },
  { id: 'person-boris', name: 'Boris', role: 'member' },
  { id: 'person-vera', name: 'Vera', role: 'viewer' },
];
beforeAll(() => {
  setLanguage('en');
  for (const one of people) peopleStore.savePerson({ ...one, created: Date.now(), last_seen: 0, disabled: 0, pending: 0 });
});
afterAll(() => {
  setLanguage(before.language);
  setSetting(ACCESS, before.access);
  for (const one of people) peopleStore.dropPerson(one.id);
});

const project = createProject({ name: 'Bridge', repo_path: mkdtempSync(join(tmpdir(), 'duckdock-context-')), base_branch: 'main', slots: 1 });
const pipeline = createPipeline({
  name: 'Build and decide',
  stages: [{ id: 'build', name: 'Build', kind: 'agent', agent_id: '', settings: {} }, { id: 'person', name: 'Owner decides', kind: 'human', agent_id: '', settings: {} }],
  edges: [{ from: START, to: 'build', on: PASS }, { from: 'build', to: 'person', on: PASS }, { from: 'person', to: END, on: PASS }],
});
const decision = saveMemory({ project_id: project.id, kind: 'decision', title: 'Keycloak for sign-in', body: 'We keep Keycloak because the bank requires it.', author: 'Anna', origin: 'person' });
const epic = createTask({ project_id: project.id, title: 'Liquidity bridge', description: 'Move liquidity between the two venues.', kind: 'epic' });
const earlier = createTask({ project_id: project.id, title: 'Slice 4: quotes feed', parent_id: epic.id });
noteReport(earlier.id, { work: { by: 'Coder', ts: 1, summary: 'The quotes feed reads both venues.', checks: [], criteria: [], unfinished: '' } });
const task = createTask({ project_id: project.id, title: 'Slice 5: settlement', description: `Settle trades the way [the decision](/p/${project.id}/memory?page=${decision.id}) says.`, pipeline_id: pipeline.id, parent_id: epic.id, author: 'person-boris' });
setTask(task.id, { stage_id: 'build' }, false);
noteReport(task.id, { work: { by: 'Coder', ts: 2, summary: 'Settlement table and its migration.', checks: [], criteria: [], unfinished: 'The retry of a failed transfer.' } });

const ctx: ToolContext = { projectId: project.id, taskId: task.id, author: 'Coder', readOnly: false, role: 'work', outcome: emptyOutcome() };
const contextNow = async (): Promise<string> => {
  const tool = runToolsOf(ctx).find((one) => one.name === 'task_context');
  if (!tool) throw new Error('a task agent has no task_context');
  expect(tool.loaded).toBe(true);
  return tool.run({}, ctx);
};

test('task_context gives the ground truth of the task: brief, route and step, epic, done work, references and knowledge', async () => {
  const said = await contextNow();
  expect(said).toContain(`[${task.id}]: Slice 5: settlement`);
  expect(said).toContain('The current step: "Build" (agent)');
  expect(said).toContain('This is the step "Build" (agent) of the pipeline "Build and decide"');
  expect(said).toContain('Settle trades the way');
  expect(said).toContain('The epic "Liquidity bridge"');
  expect(said).toContain('Slice 4: quotes feed');
  expect(said).toContain('The quotes feed reads both venues.');
  expect(said).toContain('Settlement table and its migration.');
  expect(said).toContain('The retry of a failed transfer.');
  expect(said).toContain(`[Keycloak for sign-in](/p/${project.id}/memory?page=${decision.id})`);
  expect(said).toContain('We keep Keycloak because the bank requires it.');
});

test('task_context names who the task is for and who decides at its person steps by display name, never by id', async () => {
  setSetting(ACCESS, 'shared');
  const shared = await contextNow();
  expect(shared).toContain('The task is for Boris.');
  expect(shared).toContain('"Owner decides" (human)');
  expect(shared).toContain('owner, member');
  expect(shared).toContain('Anna');
  expect(shared).not.toContain('Vera');
  expect(shared).toContain('not to "the user"');
  for (const one of people) expect(shared).not.toContain(one.id);
  setSetting(ACCESS, before.access);
});

test('task_context names the decider each person step sets, and falls back to the rights only for a step open to anyone', async () => {
  setSetting(ACCESS, 'shared');
  const stepped = createPipeline({
    name: 'Named deciders',
    stages: [
      { id: 'boris', name: 'Boris signs', kind: 'human', agent_id: '', settings: { [DECIDER_SETTING]: 'person:person-boris' } },
      { id: 'viewers', name: 'Viewers look', kind: 'human', agent_id: '', settings: { [DECIDER_SETTING]: 'role:viewer' } },
      { id: 'open', name: 'Anyone decides', kind: 'human', agent_id: '', settings: {} },
    ],
    edges: [{ from: START, to: 'boris', on: PASS }, { from: 'boris', to: 'viewers', on: PASS }, { from: 'viewers', to: 'open', on: PASS }, { from: 'open', to: END, on: PASS }],
  });
  const named = createTask({ project_id: project.id, title: 'Named', pipeline_id: stepped.id });
  const said = await (async () => {
    const tool = runToolsOf({ ...ctx, taskId: named.id }).find((one) => one.name === 'task_context');
    return tool?.run({}, { ...ctx, taskId: named.id }) ?? '';
  })();
  const lineOf = (step: string) => said.split('\n').find((line) => line.includes(`"${step}"`)) ?? '';
  expect(lineOf('Boris signs')).toContain('Boris');
  expect(lineOf('Boris signs')).not.toContain('owner, member');
  expect(lineOf('Viewers look')).toContain('Vera');
  expect(lineOf('Viewers look')).not.toContain('Anna');
  expect(lineOf('Anyone decides')).toContain('owner, member');
  for (const one of people) expect(said).not.toContain(one.id);
  setSetting(ACCESS, before.access);
});

test('task_context of an unknown task says so instead of failing', async () => {
  const tool = runToolsOf(ctx).find((one) => one.name === 'task_context');
  expect(await tool?.run({}, { ...ctx, taskId: 'nowhere' })).toBe(await tool?.run({}, { ...ctx, taskId: null }));
  expect(getTask('nowhere')).toBeUndefined();
});
