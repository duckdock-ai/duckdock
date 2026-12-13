import { hostEnv } from './adapters/hostEnv.js';
import type { Options } from '@anthropic-ai/claude-agent-sdk';
import { query } from './claudeCode.js';
import { tmpdir } from 'node:os';
import { directApiOf, type Answered, type Asked } from './directApi.js';
import { connectionEnv, connectionFor, modelFor } from './connections.js';
import { listModels } from './models.js';
import type { Connection } from '../db.js';

export type { Answered, Asked } from './directApi.js';
export const askModel = (asked: Asked): Promise<string> => askModelSpent(asked).then((answer) => answer.text);

export async function askModelSpent(asked: Asked): Promise<Answered> {
  const connection = connectionFor({ runtime: 'claude-code', connection_id: asked.connectionId ?? null });
  const api = directApiOf(connection);
  const wanted = asked.model;
  if (api && connection && wanted && (await listModels(connection.runtime, connection.id)).some((model) => model.id === wanted)) {
    const answer = await api.ask(connection, asked, wanted);
    if (!answer.text) throw new Error('empty answer');
    return answer;
  }
  return askAgentSdk(asked, connection);
}

async function askAgentSdk({ system, prompt, model }: Asked, connection: Connection | undefined): Promise<Answered> {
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
  let spent = { tokens_in: 0, tokens_out: 0 };
  for await (const msg of query({ prompt, options })) {
    if (msg.type === 'result') {
      if (msg.subtype !== 'success' || msg.is_error) throw new Error(msg.subtype === 'success' ? msg.result : msg.subtype);
      result = msg.result;
      spent = { tokens_in: msg.usage.input_tokens + (msg.usage.cache_read_input_tokens ?? 0) + (msg.usage.cache_creation_input_tokens ?? 0), tokens_out: msg.usage.output_tokens };
    }
  }
  result = result.trim();
  if (!result) throw new Error('empty answer');
  return { text: result, spent };
}
