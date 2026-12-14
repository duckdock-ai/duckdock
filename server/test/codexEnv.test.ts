import { afterAll, expect, test } from 'bun:test';
import { codexEnv } from '../src/agents/adapters/codex.js';
import { codexProbeEnv } from '../src/agents/connections.js';
import { createConnection, deleteConnection, getConnection } from '../src/db.js';

const SERVER_SECRETS = { GITHUB_TOKEN: 'ghp-server', AWS_SECRET_ACCESS_KEY: 'aws-server', AWS_REGION: 'eu-west-1', STRIPE_API_KEY: 'sk-server' };
const before = Object.fromEntries(Object.keys(SERVER_SECRETS).map((name) => [name, process.env[name]]));
Object.assign(process.env, SERVER_SECRETS);
afterAll(() => { for (const [name, value] of Object.entries(before)) { if (value === undefined) delete process.env[name]; else process.env[name] = value; } });

const OWN = { OPENAI_API_KEY: 'own-key', GIT_CONFIG_COUNT: '1', GIT_CONFIG_KEY_0: 'core.hooksPath', GIT_CONFIG_VALUE_0: '/dev/null' };
const TOOL_SERVER = { LINEAR_API_KEY: 'tool-server-key' };

test('Codex runs and its connection check get their own and DuckDock\'s variables, and none of the server\'s inherited secrets', () => {
  const env = codexEnv(OWN, TOOL_SERVER);
  for (const name of Object.keys(SERVER_SECRETS)) expect(env[name]).toBeUndefined();
  expect(env).toMatchObject({ ...OWN, ...TOOL_SERVER });
  expect(env.PATH).toBe(process.env.PATH);
  const made = createConnection({ name: 'Codex key', runtime: 'codex', provider: 'openai', auth: 'api_key' });
  try {
    const connection = getConnection(made.id);
    if (!connection) throw new Error('no connection');
    const probe = codexProbeEnv(connection);
    for (const name of Object.keys(SERVER_SECRETS)) expect(probe[name]).toBeUndefined();
    expect(probe.PATH).toBe(process.env.PATH);
  } finally { deleteConnection(made.id); }
});
