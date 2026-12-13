import type { Options, Query, SDKUserMessage } from '@anthropic-ai/claude-agent-sdk';
import { query } from '../claudeCode.js';

const silence = (signal: AbortSignal): AsyncIterable<SDKUserMessage> => ({
  [Symbol.asyncIterator]: () => ({ next: () => new Promise<IteratorResult<SDKUserMessage>>((resolve) => signal.addEventListener('abort', () => resolve({ done: true, value: undefined }))) }),
});

export async function withIdleSession<T>(options: Options, timeoutMs: number, ask: (session: Query) => Promise<T>): Promise<T> {
  const abort = new AbortController();
  const timer = setTimeout(() => abort.abort(), timeoutMs);
  const session = query({ prompt: silence(abort.signal), options: { settingSources: [], ...options, abortController: abort } });
  void (async () => { try { for await (const _ of session) { } } catch { } })();
  try { return await ask(session); } finally { clearTimeout(timer); abort.abort(); }
}
