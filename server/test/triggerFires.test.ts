import { afterAll, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import '../src/flows/dispatcher.js';
import { createPipeline, createProject, getTrigger, listAgents, listTasks, putTrigger, updateProject } from '../src/db.js';
import { watchTriggers } from '../src/tasks/triggers.js';

const MINUTE_MS = 60_000;
const folder = mkdtempSync(join(tmpdir(), 'duckdock-schedule-'));
afterAll(() => rmSync(folder, { recursive: true, force: true }));

test('a schedule fires on its own once its time has come, and records the task it made', async () => {
  const project = createProject({ name: 'Schedules', repo_path: folder, base_branch: 'main', slots: 1 });
  const pipeline = createPipeline({ name: 'Only a person', stages: [{ id: 's1', name: 'Accept', kind: 'human', agent_id: '', settings: {} }], edges: [] });
  const trigger = putTrigger({ project_id: project.id, name: 'Every minute', cron: '* * * * *', title: 'Made by the schedule', description: '', pipeline_id: pipeline.id, agent_id: null, enabled: 1, connection: '', event: '', inputs: '{}' });
  await watchTriggers(trigger.since);
  expect(listTasks().filter((t) => t.title === 'Made by the schedule')).toHaveLength(0);
  await watchTriggers(trigger.since + 2 * MINUTE_MS);
  const made = listTasks().filter((t) => t.title === 'Made by the schedule');
  expect(made).toHaveLength(1);
  expect(getTrigger(trigger.id)?.last_task).toBe(made[0]?.id ?? '');
});

test('a schedule that names one agent starts its task with that agent alone, not on the project pipeline', async () => {
  const project = createProject({ name: 'Weekly summary', repo_path: folder, base_branch: 'main', slots: 1 });
  const code = createPipeline({ name: 'Code', stages: [{ id: 'w', name: 'Build', kind: 'work', agent_id: listAgents().find((a) => a.name === 'Coder')?.id ?? '' }, { id: 'm', name: 'Merge', kind: 'merge', agent_id: '' }], edges: [] });
  updateProject(project.id, { pipeline_id: code.id });
  const researcher = listAgents().find((a) => a.name === 'Researcher');
  const trigger = putTrigger({ project_id: project.id, name: 'Mondays', cron: '* * * * *', title: 'Summarize the week', description: '', pipeline_id: null, agent_id: researcher?.id ?? null, enabled: 1, connection: '', event: '', inputs: '{}' });
  await watchTriggers(trigger.since + 2 * MINUTE_MS);
  const made = listTasks().find((t) => t.title === 'Summarize the week');
  expect(made?.pipeline_id).toBeNull();
  expect(made?.agent_id).toBe(researcher?.id ?? 'missing');
});
