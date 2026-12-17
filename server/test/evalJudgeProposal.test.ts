import { expect, test } from 'bun:test';
import { addEvalRun, createProject, getImprovement, keepEvalTrial, setEvalRun } from '../src/db.js';
import { judgeAfter } from '../src/evals/checkCommands.js';
import { proposeImprovement } from '../src/improve/improvements.js';
import { present } from '../src/platform/present.shared.js';

const ARMS = JSON.stringify([{ name: 'before', seed: null }, { name: 'after', seed: { commands: [] } }]);
const project = createProject({ name: 'judged', repo_path: '/nowhere', base_branch: 'main', slots: 1 });
const proposal = (skill: string) => proposeImprovement({ projectId: project.id, source: 'person', author: 'Ada', kind: 'skill', title: `Turn on ${skill}`, why: '', attempted: '', evidence: [], change: [{ command: 'skill.enable', input: { name: skill, enabled: true } }], runId: null });

function checkWith(examples: number, beforePasses: boolean, afterPasses: boolean) {
  const ids = Array.from({ length: examples }, (_, at) => `example-${at}`);
  const run = addEvalRun({ project_id: project.id, improvement_id: null, arms: ARMS, case_ids: JSON.stringify(ids), connection_id: null, model: 'haiku', estimate: 0, budget: 0, started_by: 'Ada' });
  for (const id of ids) {
    keepEvalTrial({ run_id: run.id, case_id: id, arm: 'before', rep: 1, score: beforePasses ? 1 : 0, outcome: 'done', weighted: 0, wall_s: 0, error: '', notes: '[]', record: '' });
    keepEvalTrial({ run_id: run.id, case_id: id, arm: 'after', rep: 1, score: afterPasses ? 1 : 0, outcome: 'done', weighted: 0, wall_s: 0, error: '', notes: '[]', record: '' });
  }
  return present(setEvalRun(run.id, { state: 'done' }), 'run');
}

test('a clear check records better on the proposal with the numbers, and a check on two examples records nothing', async () => {
  const clear = proposal('testing');
  await judgeAfter(clear.id, { kind: 'operator' })(checkWith(10, false, true));
  expect(getImprovement(clear.id)).toMatchObject({ eval: 'better' });
  expect(getImprovement(clear.id)?.eval_note).toContain('10 of 10');
  const thin = proposal('linting');
  await judgeAfter(thin.id, { kind: 'operator' })(checkWith(2, false, true));
  expect(getImprovement(thin.id)?.eval).toBe('needed');
});
