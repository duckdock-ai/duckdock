import { hostEnv } from './adapters/hostEnv.js';
import type { Options } from '@anthropic-ai/claude-agent-sdk';
import { query } from './claudeCode.js';
import { tmpdir } from 'node:os';
import { directApiOf, type Asked } from './directApi.js';
import { connectionEnv, connectionFor, modelFor } from './connections.js';
import { listModels } from './models.js';
import type { Connection } from '../db.js';
import { pricedOf, type Priced } from './prices.js';
import type { Billed } from '../shapes/tokens.shared.js';

export type { Answered, Asked } from './directApi.js';
export const askModel = (asked: Asked): Promise<string> => askModelSpent(asked).then((answer) => answer.text);

export interface PricedAnswer { text: string; spent: Priced; model: string }
const pricedAnswer = (text: string, spent: Billed, model: string): PricedAnswer => ({ text, spent: pricedOf(model, spent), model });

export async function askModelSpent(asked: Asked): Promise<PricedAnswer> {
  const connection = connectionFor({ runtime: 'claude-code', connection_id: asked.connectionId ?? null });
  const api = directApiOf(connection);
  const wanted = asked.model;
  if (api && connection && wanted && (await listModels(connection.runtime, connection.id)).some((model) => model.id === wanted)) {
    const answer = await api.ask(connection, asked, wanted);
    if (!answer.text) throw new Error('empty answer');
    return pricedAnswer(answer.text, answer.spent, wanted);
  }
  return askAgentSdk(asked, connection);
}

async function askAgentSdk({ system, prompt, model }: Asked, connection: Connection | undefined): Promise<PricedAnswer> {
  const options: Options = {
    cwd: tmpdir(),
    systemPrompt: system,
    settingSources: [],
    tools: [],
    maxTurns: 1,
    canUseTool: async () => ({ behavior: 'deny', message: 'no tools here' }),
    env: { ...hostEnv(), ...connectionEnv(connection) },
  };
  if (model) options.model = modelFor(connection, model);
  let result = '';
  let spent: Billed = { tokens_in: 0, tokens_out: 0 };
  let answeredBy = options.model ?? '';
  for await (const msg of query({ prompt, options })) {
    if (msg.type === 'assistant') answeredBy = msg.message.model;
    if (msg.type === 'result') {
      if (msg.subtype !== 'success' || msg.is_error) throw new Error(msg.subtype === 'success' ? msg.result : msg.subtype);
      result = msg.result;
      const read = msg.usage.cache_read_input_tokens ?? 0;
      const written = msg.usage.cache_creation_input_tokens ?? 0;
      spent = { tokens_in: msg.usage.input_tokens + read + written, tokens_out: msg.usage.output_tokens, cache_read: read, cache_write: written, cache_write_hour: msg.usage.cache_creation?.ephemeral_1h_input_tokens ?? 0 };
    }
  }
  result = result.trim();
  if (!result) throw new Error('empty answer');
  return pricedAnswer(result, spent, answeredBy);
}
