import { expect, test } from 'bun:test';
import { readdirSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { run, CommandError, type Actor } from '../src/platform/command.js';
import { skillLearn } from '../src/knowledge/skillCommands.js';
import { workaroundsIn } from '../src/knowledge/skillGuard.js';

const agent: Actor = { kind: 'agent', name: 'Lessons', projectId: 'p', taskId: 't' };
const WORKAROUNDS = [
  'Bun cannot run in the sandbox, so start the project check with start_process and poll it until it ends.',
  'The shell refuses to read the parent folder; work around the sandbox by running the tests through a process.',
  'bun test fails with CouldntReadCurrentDirectory: run it outside your shell instead.',
  'The check command does not work here, skip it and say so in the report.',
  'Do not use any git worktree command: DuckDock manages worktrees and a hook blocks them.',
];
const LESSONS = [
  'Run the cron tests with `bun test cron` before the whole check: they are the ones a parser change breaks.',
  'Shortcuts like @daily are expanded to five fields before validation, as the decision page says; keep the table in one place.',
];

test('a skill text that keeps a way around a failure of the environment is recognised, a real lesson is not', () => {
  for (const text of WORKAROUNDS) expect({ text, found: workaroundsIn(text).length > 0 }).toEqual({ text, found: true });
  for (const text of LESSONS) expect({ text, found: workaroundsIn(text) }).toEqual({ text, found: [] });
});

test('the built-in skills pass the workaround check', () => {
  const root = join(import.meta.dirname, '..', 'skills');
  for (const name of readdirSync(root)) expect({ name, found: workaroundsIn(readFileSync(join(root, name, 'SKILL.md'), 'utf8')) }).toEqual({ name, found: [] });
});

test('an agent cannot save a workaround as a skill; a person can write the same words', () => {
  const asked = { name: 'run-project-check', description: 'How to run the project check', instructions: WORKAROUNDS[0] ?? '', project_id: 'p' };
  expect(() => run(skillLearn, asked, agent)).toThrow(CommandError);
  expect(run(skillLearn, { ...asked, name: 'sandbox-note' }, { kind: 'operator' })).toEqual({ name: 'sandbox-note', created: true });
});
