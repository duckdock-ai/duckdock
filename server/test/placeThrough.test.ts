import { afterAll, expect, test } from 'bun:test';
import { chmodSync, mkdtempSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { shellTools } from '../src/agents/adapters/duckdock/shellTool.js';
import { scopeOf } from '../src/agents/adapters/duckdock/scope.js';
import { optionsFor, turnsOf } from '../src/agents/adapters/claude.js';
import type { RunAsk, RunsAt, RunSpec } from '../src/agents/adapters/types.js';
import { runLaunch } from '../src/flows/confinement.js';
import { runCheck } from '../src/flows/stepPolicy.js';
import { HERE } from '../src/places/local.js';
import { scratch } from './kit/temp.js';

const root = scratch('prefix');
afterAll(() => rmSync(root, { recursive: true, force: true }));
const log = join(root, 'through.log');
const recorder = join(root, 'through');
writeFileSync(recorder, `#!/bin/sh\necho "$PWD|$*" >> '${log}'\nexec "$@"\n`);
chmodSync(recorder, 0o755);
const asked: RunAsk[] = [];
const through: RunsAt = { here: false, confines: true, env: {}, reverse: async () => undefined, through: (program, ask) => { asked.push(ask); return { file: recorder, args: [program.file, ...program.args] }; } };
const passed = () => readFileSync(log, 'utf8').split('\n').filter(Boolean);
const work = realpathSync(mkdtempSync(join(root, 'work-')));
const allow = async () => ({ allow: true });
const ANSWER_MS = 10_000;

test('the Bash of DuckDock\'s own runtime starts its command through the place, with the names of the variables it set and never their values', async () => {
  writeFileSync(log, '');
  const bash = shellTools({ scope: scopeOf(work, [], join(root, 'scratch')), env: { PATH: process.env.PATH ?? '', SECRET_VALUE: 'hidden' }, isolation: null, proxy: null, at: through }).tools[0];
  if (!bash) throw new Error('no Bash');
  expect(await bash.run(bash.input.parse({ command: 'echo inside' }), new AbortController().signal)).toEqual({ text: 'inside' });
  expect(passed().some((line) => line.endsWith('-c echo inside'))).toBe(true);
  const ask = asked.at(-1);
  expect(ask?.env).toContain('SECRET_VALUE');
  expect(ask?.env).not.toContain('PATH');
  expect(JSON.stringify(ask)).not.toContain('hidden');
});

test('a check and a process a run starts go through the place', async () => {
  writeFileSync(log, '');
  expect(await runCheck('echo checked', work, null, ANSWER_MS, through)).toMatchObject({ ok: true });
  const launched = await runLaunch({ readOnly: false, guard: allow, isolation: undefined, env: {}, ports: () => [], cwd: work, at: through })('echo served', 0, join(work, 'served.log'));
  expect(launched.file).toBe(recorder);
  expect(launched.args.slice(-2)).toEqual(['-c', 'echo served']);
  expect(passed().some((line) => line.endsWith('-c echo checked'))).toBe(true);
});

test('Claude Code is spawned through a place that is not this machine, with its settings sent over stdin, and on this machine the SDK spawns it as before', async () => {
  const spec = { cwd: work, env: {}, tools: {}, guard: allow, abort: new AbortController(), prompt: '', systemPrompt: '', model: '', maxTurns: 1, sessionId: null } satisfies RunSpec;
  expect(optionsFor({ ...spec, at: HERE }, turnsOf()).spawnClaudeCodeProcess).toBeUndefined();
  const options = optionsFor({ ...spec, at: through }, turnsOf());
  expect(options.settingsDelivery).toBe('initialize');
  expect(options.env?.CLAUDE_CODE_DISABLE_NONESSENTIAL_TRAFFIC).toBe('1');
  const spawn = options.spawnClaudeCodeProcess;
  if (!spawn) throw new Error('Claude Code is not spawned through the place');
  writeFileSync(log, '');
  const child = spawn({ command: 'echo', args: ['claude', 'started'], cwd: work, env: { PATH: process.env.PATH ?? '' }, signal: new AbortController().signal });
  await new Promise((resolve) => { child.on('exit', resolve); });
  expect(passed()).toEqual([`${work}|echo claude started`]);
});
