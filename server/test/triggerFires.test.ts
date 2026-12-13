import { afterAll, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import '../src/flows/dispatcher.js';
import { createPipeline, createProject, getTrigger, listTasks, putTrigger } from '../src/db.js';
import { watchTriggers } from '../src/tasks/triggers.js';

const MINUTE_MS = 60_000;
const folder = mkdtempSync(join(tmpdir(), 'duckdock-schedule-'));
afterAll(() => rmSync(folder, { recursive: true, force: true }));

test('a schedule fires on its own once its time has come, and records the task it made', async () => {
  const project = createProject({ name: 'Schedules', repo_path: folder, base_branch: 'main', slots: 1 });
  const pipeline = createPipeline({ name: 'Only a person', stages: [{ id: 's1', name: 'Accept', kind: 'human', agent_id: '', settings: {} }], edges: [] });
  const trigger = putTrigger({ project_id: project.id, name: 'Every minute', cron: '* * * * *', title: 'Made by the schedule', description: '', pipeline_id: pipeline.id, enabled: 1, connection: '', event: '', inputs: '{}' });
  await watchTriggers(trigger.since);
  expect(listTasks().filter((t) => t.title === 'Made by the schedule')).toHaveLength(0);
  await watchTriggers(trigger.since + 2 * MINUTE_MS);
  const made = listTasks().filter((t) => t.title === 'Made by the schedule');
  expect(made).toHaveLength(1);
  expect(getTrigger(trigger.id)?.last_task).toBe(made[0]?.id ?? '');
});
