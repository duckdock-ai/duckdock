import { expect, test } from 'bun:test';
import { addEvalCase, createConnection, createProject, setConnection, setEvalCase } from '../src/db.js';
import { dollarsOf, weighedOf } from '../src/agents/prices.js';
import { evalEstimate } from '../src/evals/runCommands.js';
import { run } from '../src/platform/command.js';

const SPENT = { tokens_in: 40_000, tokens_out: 6_000, cache_read: 30_000, cache_write: 2_000, cache_write_hour: 0, weighted: 0 };
const BUDGET_TIMES = 3;

test('the price of a check is known before it starts: what the example tasks spent, priced at the chosen model, with a cap three times that', async () => {
  const project = createProject({ name: 'priced', repo_path: '/nowhere', base_branch: 'main', slots: 1 });
  const connection = createConnection({ name: 'API', runtime: 'claude-code', auth: 'api_key' });
  setConnection(connection.id, { ok: 1 });
  for (const title of ['one', 'two']) {
    const made = addEvalCase({ project_id: project.id, task_id: null, title, request: title, start_commit: 'abc', started_at: 0, reference: '', checks: '[]', rubric: '[]', pipeline_id: null, agent_id: null, ...SPENT });
    setEvalCase(made.id, { state: 'ready' });
  }
  addEvalCase({ project_id: project.id, task_id: null, title: 'draft', request: 'draft', start_commit: 'abc', started_at: 0, reference: '', checks: '[]', rubric: '[]', pipeline_id: null, agent_id: null, ...SPENT });
  const priced = await run(evalEstimate, { project_id: project.id, connection_id: connection.id, model: 'haiku' }, { kind: 'operator' });
  const each = weighedOf('haiku', SPENT);
  expect(priced).toMatchObject({ cases: 2, weighted: 2 * each, dollars: dollarsOf(2 * each), budget_weighted: 2 * each * BUDGET_TIMES });
});
