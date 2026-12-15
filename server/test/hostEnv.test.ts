import { expect, test } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { agentEnv, hostEnv } from '../src/agents/adapters/hostEnv.js';
import { scopeOf } from '../src/agents/adapters/duckdock/scope.js';
import { shellTools } from '../src/agents/adapters/duckdock/shellTool.js';
import { seal } from '../src/agents/connections.js';
import { toolSpec } from '../src/agents/toolservers.js';
import { effortOf } from '../src/platform/effort.shared.js';

test('an effort level set in the shell does not reach agents, so the one chosen in DuckDock holds', () => {
  process.env.CLAUDE_CODE_EFFORT_LEVEL = 'max';
  expect(hostEnv().CLAUDE_CODE_EFFORT_LEVEL).toBeUndefined();
  expect(hostEnv().PATH).toBe(process.env.PATH);
  delete process.env.CLAUDE_CODE_EFFORT_LEVEL;
});

test('only a known effort level is passed on; empty leaves it to the model', () => {
  expect(effortOf('high')).toBe('high');
  expect(effortOf('')).toBeUndefined();
  expect(effortOf('turbo')).toBeUndefined();
});

const SECRETS = { GITHUB_TOKEN: 'ghp_x', GH_TOKEN: 'gho_x', NPM_TOKEN: 'npm_x', AWS_REGION: 'eu-1', AWS_SECRET_ACCESS_KEY: 'aws_x', DB_PASSWORD: 'pw', STRIPE_SECRET: 'sk', OPENAI_API_KEY: 'sk-o', Private_Key: 'k' };

test('the agent\'s shell and tool servers do not inherit secrets from the server, but get a credential a step passes on purpose', async () => {
  Object.assign(process.env, SECRETS);
  try {
    const env = agentEnv({ GH_TOKEN: 'given', DUCKDOCK_HOME: '/tmp/x' });
    for (const name of Object.keys(SECRETS).filter((n) => n !== 'GH_TOKEN')) expect(env[name]).toBeUndefined();
    expect(env.GH_TOKEN).toBe('given');
    expect(env.PATH).toBe(process.env.PATH);
    expect(env.DUCKDOCK_HOME).toBe('/tmp/x');
    const place = { scope: scopeOf(mkdtempSync(join(tmpdir(), 'duckdock-env-')), [], mkdtempSync(join(tmpdir(), 'duckdock-scratch-'))), env, isolation: null, proxy: null };
    const bash = shellTools(place).tools[0];
    const said = bash ? await bash.run({ command: 'echo "[$GITHUB_TOKEN$NPM_TOKEN$DB_PASSWORD][$GH_TOKEN]"' }, new AbortController().signal) : null;
    expect(said?.text).toBe('[][given]');
  } finally {
    for (const name of Object.keys(SECRETS)) delete process.env[name];
  }
});

test('a stdio tool server is given only its own secrets; the runtime adds the environment it may see', () => {
  process.env.GITHUB_TOKEN = 'ghp_x';
  try {
    const spec = toolSpec({ id: 's', name: 'S', slug: 's', kind: 'stdio', target: 'node server.js --flag', secrets: seal('API_KEY=abc'), enabled: 1, checked: 0, ok: 1, detail: '', created: 0 });
    expect(spec).toEqual({ command: 'node', args: ['server.js', '--flag'], env: { API_KEY: 'abc' } });
  } finally { delete process.env.GITHUB_TOKEN; }
});

test('an agent\'s commands never stop at a pager, whatever pager the server\'s own shell names', async () => {
  const before = { PAGER: process.env.PAGER, GIT_PAGER: process.env.GIT_PAGER };
  Object.assign(process.env, { PAGER: 'less', GIT_PAGER: 'less -R' });
  try {
    const env = agentEnv({});
    const place = { scope: scopeOf(mkdtempSync(join(tmpdir(), 'duckdock-env-')), [], mkdtempSync(join(tmpdir(), 'duckdock-scratch-'))), env, isolation: null, proxy: null };
    const bash = shellTools(place).tools[0];
    const said = bash ? await bash.run({ command: 'echo "[$PAGER][$GIT_PAGER][$GH_PAGER][$MANPAGER]"' }, new AbortController().signal) : null;
    expect(said?.text).toBe('[cat][cat][cat][cat]');
  } finally {
    for (const [name, value] of Object.entries(before)) if (value === undefined) delete process.env[name]; else process.env[name] = value;
  }
});
