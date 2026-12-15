import { afterAll, expect, test } from 'bun:test';
import { chmodSync, mkdtempSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createConnection, deleteConnection } from '../src/db.js';
import { seal } from '../src/agents/connections.js';
import { agentEngine } from '../src/agents/agentCommands.js';
import { runtimeInfo } from '../src/agents/adapters/index.js';
import { run, type Actor } from '../src/platform/command.js';

const operator: Actor = { kind: 'operator' };
const programs = mkdtempSync(join(tmpdir(), 'engine-programs-'));
const codex = join(programs, 'codex');
writeFileSync(codex, '#!/bin/sh\necho "codex-cli 1.0.0"\n');
chmodSync(codex, 0o755);
const machinePath = process.env.PATH ?? '';
process.env.PATH = `${programs}:${machinePath}`;

const openaiKey = createConnection({ name: 'OpenAI key', runtime: 'codex', provider: 'chatgpt', auth: 'api_key', secret: seal('key') });
const compatible = createConnection({ name: 'Own server', runtime: 'duckdock', provider: 'openai-compatible', auth: 'endpoint', base_url: 'http://127.0.0.1:9/v1', models: 'gpt-test' });
afterAll(() => { process.env.PATH = machinePath; deleteConnection(openaiKey.id); deleteConnection(compatible.id); });

const engineOf = (connection_id: string, runtime: string) => run(agentEngine, { connection_id, runtime }, operator).then((placed) => placed.runtime);

test('an OpenAI key runs on DuckDock\'s own engine unless Codex is chosen, even with Codex installed', async () => {
  expect(await engineOf(openaiKey.id, 'claude-code')).toBe('duckdock');
  expect(await engineOf(openaiKey.id, 'duckdock')).toBe('duckdock');
  expect(await engineOf(openaiKey.id, 'codex')).toBe('codex');
});

test('a compatible server always runs on DuckDock\'s own engine', async () => {
  expect(await engineOf(compatible.id, 'claude-code')).toBe('duckdock');
  expect(await engineOf(compatible.id, 'codex')).toBe('duckdock');
});

test('each engine says how to install it', async () => {
  const engines = await runtimeInfo();
  expect(engines.find((r) => r.id === 'codex')?.install).toBe('npm i -g @openai/codex');
  expect(engines.find((r) => r.id === 'duckdock')?.install).toBe('');
});
