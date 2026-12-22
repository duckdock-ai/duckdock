import { expect, test } from 'bun:test';
import { homedir } from 'node:os';
import { dirname, join } from 'node:path';
import { claudeSessionFiles } from '../src/agents/adapters/claude.js';
import { git } from './kit/git.js';
import { runFixtureFile, runProgram } from './kit/process.js';
import { scratch } from './kit/temp.js';

const RUN_WITHIN_MS = 30_000;
const fileRoot = dirname(process.env.DUCKDOCK_HOME ?? '');

test('the home folder and the XDG folders of a test file lie inside its own root', () => {
  expect(homedir().startsWith(`${fileRoot}/`)).toBe(true);
  expect(process.env.HOME).toBe(homedir());
  for (const name of ['XDG_CONFIG_HOME', 'XDG_DATA_HOME', 'XDG_CACHE_HOME', 'XDG_STATE_HOME']) expect(process.env[name]?.startsWith(`${homedir()}/`)).toBe(true);
});

test('a program the test starts gets the same home and commits as the test identity', () => {
  expect(runProgram(['sh', '-c', 'printf %s "$HOME"']).stdout).toBe(homedir());
  const folder = scratch('repo');
  git(folder, 'init', '-q');
  expect(runProgram(['git', 'config', 'user.email'], { cwd: folder }).stdout.trim()).toBe('test@example.invalid');
});

test('a Claude Code connection keeps its files in the test home, never in the person\'s', () => {
  const folder = scratch('work');
  const [files] = claudeSessionFiles(folder, {});
  expect(files?.startsWith(`${join(fileRoot, 'user', '.claude', 'projects')}/`)).toBe(true);
});

test('a sign-in in the environment the suite starts with is not seen by a test', async () => {
  const ran = await runFixtureFile('readsSignIns.ts', { ANTHROPIC_API_KEY: 'sk-ant-not-a-key', CLAUDE_CODE_OAUTH_TOKEN: 'not-a-token', CLAUDE_CONFIG_DIR: '/nowhere' });
  expect(ran.output).toMatch(/\b1 pass/);
  expect(ran.code).toBe(0);
}, RUN_WITHIN_MS);
