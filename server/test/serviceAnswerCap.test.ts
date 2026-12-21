import { afterAll, expect, mock, test } from 'bun:test';
import * as sdk from '@anthropic-ai/claude-agent-sdk';
import type { Options } from '@anthropic-ai/claude-agent-sdk';

const asked: Options[] = [];
function fakeQuery({ options }: { prompt: unknown; options?: Options }) {
  if (options) asked.push(options);
  const turn = (async function* () {
    yield { type: 'system', subtype: 'init', session_id: 'service-cap', model: 'qwen3:1.7b' };
    yield { type: 'assistant', parent_tool_use_id: null, message: { id: 'm', role: 'assistant', content: [{ type: 'text', text: 'terms' }], usage: { input_tokens: 1, output_tokens: 1 } } };
    yield { type: 'result', subtype: 'success', is_error: false, result: 'terms', duration_ms: 1, usage: { input_tokens: 1, output_tokens: 1 } };
  })();
  return Object.assign(turn, { interrupt: async () => undefined, getContextUsage: async () => undefined, supportedModels: async () => [] });
}
mock.module('@anthropic-ai/claude-agent-sdk', () => ({ ...sdk, query: fakeQuery }));

const { createConnection, deleteConnection } = await import('../src/db.js');
const { askModelSpent } = await import('../src/agents/ask.js');
const { SERVICE_ANSWER_TOKENS } = await import('../src/agents/sdkApi.js');

const made = createConnection({ name: 'Signed in', runtime: 'claude-code', provider: 'claude', auth: 'local' });
afterAll(() => deleteConnection(made.id));

test('background work asked through Claude Code is capped at the answer a service may write, so a small model cannot run on for an hour', async () => {
  const answer = await askModelSpent({ system: 'Write search terms.', prompt: 'A section.', model: 'haiku', connectionId: made.id });
  expect(answer.runtime).toBe('claude-code');
  expect(asked.at(-1)?.env?.CLAUDE_CODE_MAX_OUTPUT_TOKENS).toBe(String(SERVICE_ANSWER_TOKENS));
});
