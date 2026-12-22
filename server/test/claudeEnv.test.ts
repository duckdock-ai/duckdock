import { afterAll, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import '../src/flows/dispatcher.js';
import { leadOptions } from './kit/lead.js';
import { GUARD_WAIT_S, optionsFor, turnsOf } from '../src/agents/adapters/claude.js';
import type { RunSpec } from '../src/agents/adapters/types.js';
import { createProject, currentConversation, getProject, listConnections, type Project } from '../src/db.js';
import { present } from '../src/platform/present.shared.js';
import { claudeCodeConnection } from './kit/connections.js';

claudeCodeConnection();

const repo = mkdtempSync(join(tmpdir(), 'duckdock-claude-env-'));
const SERVER_SECRETS = { GITHUB_TOKEN: 'ghp-server', AWS_SECRET_ACCESS_KEY: 'aws-server', AWS_REGION: 'eu-west-1', STRIPE_API_KEY: 'sk-server' };
const before = Object.fromEntries(Object.keys(SERVER_SECRETS).map((name) => [name, process.env[name]]));
Object.assign(process.env, SERVER_SECRETS);
afterAll(() => {
  for (const [name, value] of Object.entries(before)) { if (value === undefined) delete process.env[name]; else process.env[name] = value; }
  rmSync(repo, { recursive: true, force: true });
});

const OWN = { ANTHROPIC_BASE_URL: 'http://127.0.0.1:1', ANTHROPIC_AUTH_TOKEN: 'own-token', ANTHROPIC_API_KEY: '', GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'core.hooksPath', GIT_CONFIG_VALUE_0: '/dev/null' };
const spec: RunSpec = { cwd: repo, prompt: '', systemPrompt: '', model: '', maxTurns: 1, sessionId: null, abort: new AbortController(), env: OWN, tools: {}, guard: () => ({ allow: true }) };

test('Claude Code gets the connection and DuckDock variables it is given, and none of the server\'s inherited secrets', () => {
  const env = optionsFor(spec, turnsOf()).env ?? {};
  for (const name of Object.keys(SERVER_SECRETS)) expect(env[name]).toBeUndefined();
  expect(env).toMatchObject(OWN);
  expect(env.PATH).toBe(process.env.PATH);
  expect(env.HOME).toBe(process.env.HOME);
  const project = createProject({ name: 'Env', repo_path: repo, base_branch: 'main', slots: 1 });
  const lead = leadOptions(present(getProject(project.id), 'project')).env ?? {};
  for (const name of Object.keys(SERVER_SECRETS)) expect(lead[name]).toBeUndefined();
  expect(Number(lead.MCP_TOOL_TIMEOUT)).toBeGreaterThanOrEqual(GUARD_WAIT_S * 1000);
  expect(lead.PATH).toBe(process.env.PATH);
});
