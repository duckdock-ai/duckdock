import { expect, test } from 'bun:test';
import { addEvent, createProject, createTask, forgetSettingsStartingWith, type Agent } from '../src/db.js';
import type { Place } from '../src/agents/connections.js';
import { serviceRun, serviceModelSet } from '../src/settings/config.js';
import { MOVE_REASON, RESEARCH_MOVED, moveReasonOf, researchModel } from '../src/flows/researchModel.js';
import { run, type Actor } from '../src/platform/command.js';

const operator: Actor = { kind: 'operator' };
const task = { model: 'claude-sonnet-5-5', connectionId: 'task-account' };
const reported = { summary: 'found', checks: [], criteria: [], unfinished: '' };
const finished = { ok: true, outcome: { result: reported } as never };

test('the research role runs on a small model until a person empties it, and then on the model of the agent', () => {
  forgetSettingsStartingWith('service_research');
  expect(serviceRun('research', task)).toEqual({ model: 'haiku', connectionId: 'task-account' });
  run(serviceModelSet, { role: 'research', model: '', connection_id: '' }, operator);
  expect(serviceRun('research', task)).toEqual(task);
  forgetSettingsStartingWith('service_research');
});

test('a small research run moves up for the web, for turns, for a missing report and for a failure, and for nothing else', () => {
  expect(moveReasonOf({ ...finished })).toBeNull();
  expect(moveReasonOf({ ...finished, webRead: true })).toBe(MOVE_REASON.web);
  expect(moveReasonOf({ ...finished, outOfTurns: 40 })).toBe(MOVE_REASON.turns);
  expect(moveReasonOf({ ok: true, outcome: { result: null } as never })).toBe(MOVE_REASON.noReport);
  expect(moveReasonOf({ ok: false, outcome: { result: null } as never })).toBe(MOVE_REASON.failed);
  expect(moveReasonOf({ ok: false, limited: true, outcome: { result: null } as never })).toBeNull();
  expect(moveReasonOf({ ok: false, refused: 'no key', outcome: { result: null } as never })).toBeNull();
});

test('a task whose research moved up stays on the model of its agent, also after a restart', async () => {
  const project = createProject({ name: 'Research', repo_path: '/nowhere/research', base_branch: 'main', slots: 1 });
  const researcher = { role: 'researcher', model: '' } as Agent;
  const place = { runtime: 'claude-code', model: 'claude-sonnet-5-5', connection: { id: 'task-account' } } as Place;
  const fresh = createTask({ project_id: project.id, title: 'Find the limits' });
  expect((await researchModel(researcher, fresh, place)).model).toBe('haiku');
  const movedTask = createTask({ project_id: project.id, title: 'Find the prices' });
  addEvent(movedTask.id, 'system', 'dock', 'The research moved up.', { detail: RESEARCH_MOVED });
  expect(await researchModel(researcher, movedTask, place)).toEqual({ model: 'claude-sonnet-5-5', own: null });
});
