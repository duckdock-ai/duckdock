import { expect, mock, test } from 'bun:test';
import * as sdk from '@anthropic-ai/claude-agent-sdk';
import type { Options } from '@anthropic-ai/claude-agent-sdk';
import { mkdtempSync, realpathSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { listingModels, SHOWN_DEFAULT } from './kit/claudeModels.js';

const CLI_DEFAULT = 'claude-fable-5-2';
const started: string[] = [];

function fakeQuery({ options }: { prompt: unknown; options?: Options }) {
  const model = options?.model ?? CLI_DEFAULT;
  started.push(model);
  const turn = (async function* () {
    yield { type: 'system', subtype: 'init', session_id: 'default-model', model };
    yield { type: 'result', subtype: 'success', is_error: false, result: 'ok', duration_ms: 1, usage: { input_tokens: 1, output_tokens: 1 } };
  })();
  return Object.assign(turn, { interrupt: async () => undefined, getContextUsage: async () => undefined });
}
mock.module('@anthropic-ai/claude-agent-sdk', () => ({ ...sdk, query: listingModels(fakeQuery) }));

const { claudeCode } = await import('../src/agents/adapters/claude.js');
const { listModels } = await import('../src/agents/models.js');
const work = realpathSync(mkdtempSync(join(tmpdir(), 'claude-default-model-')));

async function startedOn(model: string): Promise<string | undefined> {
  let reported: string | undefined;
  const spec = { cwd: work, prompt: 'Say ok.', systemPrompt: '', base: 'none' as const, model, maxTurns: 1, sessionId: null, abort: new AbortController(), env: {}, tools: {}, guard: async () => ({ allow: true }) };
  for await (const event of claudeCode.start(spec)) if (event.type === 'started') reported = event.model;
  return reported;
}

test('with no model chosen, a Claude Code run starts on the model the picker shows as the default', async () => {
  const shown = (await listModels('claude-code', null)).find((one) => one.standard);
  expect(shown?.description).toContain('Opus 5.5');
  expect(await startedOn('')).toBe(SHOWN_DEFAULT);
  expect(started.at(-1)).toBe(SHOWN_DEFAULT);
});

test('a chosen model reaches the run as it is', async () => {
  expect(await startedOn('sonnet')).toBe('sonnet');
  expect(started.at(-1)).toBe('sonnet');
});
