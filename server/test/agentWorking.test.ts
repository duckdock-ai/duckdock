import { expect, test } from 'bun:test';
import { agentWorking } from '../src/agents/agentCommands.js';
import { createProject, createTask, endRunRow, newId, NOTHING_SPENT, RUN_KIND, startRunRow } from '../src/db.js';
import { run, type Actor } from '../src/platform/command.js';

const operator: Actor = { kind: 'operator' };
const working = () => run(agentWorking, {}, operator);

test('agent.working lists the tasks an agent runs on and the lead answers being written, and forgets them when they end', () => {
  const project = createProject({ name: 'Working', repo_path: '/nowhere', base_branch: 'main', slots: 2 });
  const task = createTask({ project_id: project.id, title: 'Write the importer' });
  const idle = createTask({ project_id: project.id, title: 'Not started' });
  const before = working();
  const work = newId();
  const review = newId();
  const lead = newId();
  startRunRow({ id: work, kind: RUN_KIND.work, projectId: project.id, taskId: task.id, agent: 'Coder', runtime: 'claude-code', model: '', connectionId: null });
  startRunRow({ id: review, kind: RUN_KIND.review, projectId: project.id, taskId: task.id, agent: 'Reviewer', runtime: 'claude-code', model: '', connectionId: null });
  startRunRow({ id: lead, kind: RUN_KIND.lead, projectId: project.id, agent: 'Lead', runtime: 'claude-code', model: '', connectionId: null });
  const now = working();
  expect(now.tasks.filter((one) => one.id === task.id)).toEqual([{ id: task.id, title: 'Write the importer' }]);
  expect(now.tasks.some((one) => one.id === idle.id)).toBe(false);
  expect(now.lead_turns).toBe(before.lead_turns + 1);
  for (const id of [work, review, lead]) endRunRow(id, 'ok', NOTHING_SPENT);
  const after = working();
  expect(after.tasks.some((one) => one.id === task.id)).toBe(false);
  expect(after.lead_turns).toBe(before.lead_turns);
});
