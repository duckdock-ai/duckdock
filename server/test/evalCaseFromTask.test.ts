import { expect, test } from 'bun:test';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { createProject, createTask, getEvalCase, setTask, updateProject } from '../src/db.js';
import { evalCaseFromTask, evalCaseUpdate } from '../src/evals/evalCommands.js';
import { run } from '../src/platform/command.js';
import { git, repository } from './kit/git.js';
import { until } from './kit/wait.js';

const CHECK_WITHIN_MS = 120_000;
const WRONG = "export const greet = (name: string): string => `Helo, ${name}!`;\n";
const RIGHT = "export const greet = (name: string): string => `Hello, ${name}!`;\n";
const SPEC = "import { expect, test } from 'bun:test';\nimport { greet } from './greet.js';\n\ntest('greets by name', () => {\n  expect(greet('Ada')).toBe('Hello, Ada!');\n});\n";
const commit = (repo: string, message: string) => { git(repo, 'add', '-A'); git(repo, '-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-q', '-m', message); return git(repo, 'rev-parse', 'HEAD'); };

function finishedTask() {
  const repo = repository({ 'greet.ts': WRONG, 'readme.md': 'greeter\n' });
  const before = git(repo, 'rev-parse', 'HEAD');
  writeFileSync(join(repo, 'greet.ts'), RIGHT);
  writeFileSync(join(repo, 'greet.test.ts'), SPEC);
  const after = commit(repo, 'Fix the greeting');
  const project = createProject({ name: 'greeter', repo_path: repo, base_branch: 'main', slots: 1 });
  updateProject(project.id, { check_command: 'bun test', prepare_command: '' });
  const task = createTask({ project_id: project.id, title: 'Fix the greeting', description: 'The greeting says Helo.' });
  setTask(task.id, { status: 'done', start_commit: before, criteria: JSON.stringify([{ text: 'greet says Hello', done: true }]), delivered: JSON.stringify({ into: 'main', method: 'merge', branch: 'duckdock/x', before, after, files: [{ path: 'greet.ts', added: 1, removed: 1 }, { path: 'greet.test.ts', added: 6, removed: 0 }], cleanup: 'removed', at: Date.now() }) });
  return { task, before };
}
const checked = (id: string) => until(async () => { const row = getEvalCase(id); return row && row.state !== 'checking' ? row : undefined; }, CHECK_WITHIN_MS, 'the example to check itself');

test('a finished task becomes an example that checks itself: the untouched tree fails and the merged change passes twice', async () => {
  const { task, before } = finishedTask();

  const made = await run(evalCaseFromTask, { task_id: task.id }, { kind: 'operator' });
  expect(made).toMatchObject({ state: 'checking', start_commit: before, rubric: ['greet says Hello'], reference_files: ['greet.test.ts', 'greet.ts'] });
  expect(made.request).toContain('Acceptance criteria:\n- greet says Hello');
  expect(made.checks.map((check) => (check.kind === 'command' ? check.files : []))).toEqual([['greet.test.ts'], []]);
  const row = await checked(made.id);
  expect(row.check_note).toContain('passes both times');
  expect(row.state).toBe('ready');
}, CHECK_WITHIN_MS);

test('an example whose merged change passes only one of the two runs is marked unsteady and left out', async () => {
  const { task } = finishedTask();
  const made = await run(evalCaseFromTask, { task_id: task.id }, { kind: 'operator' });
  await checked(made.id);
  await run(evalCaseUpdate, { id: made.id, checks: [{ name: 'once', command: 'test ! -f .ran && touch .ran' }] }, { kind: 'operator' });
  expect((await checked(made.id)).state).toBe('flaky');
}, CHECK_WITHIN_MS);
