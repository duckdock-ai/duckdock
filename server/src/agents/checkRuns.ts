import { z } from 'zod';
import { readJson } from '../platform/stored.js';
import { endRunRow, newId, NOTHING_SPENT, RUN_KIND, startRunRow, type Connection } from '../db.js';
import { pricedOf, servedHere } from './prices.js';
import type { Billed } from '../shapes/tokens.shared.js';

export const CHECK_AGENT = 'Connection check';
export interface Checked { spent: Billed; model: string }

export async function checkRun(c: Pick<Connection, 'id' | 'provider' | 'base_url' | 'runs_here'>, runtime: string, model: string, probe: () => Promise<Checked>): Promise<void> {
  const id = newId();
  startRunRow({ id, kind: RUN_KIND.check, projectId: '', agent: CHECK_AGENT, runtime, model, connectionId: c.id });
  let done: Checked = { spent: NOTHING_SPENT, model };
  let ok = false;
  try {
    done = await probe();
    ok = true;
  } finally {
    const ran = done.model || model;
    endRunRow(id, ok ? 'ok' : 'error', pricedOf(ran, done.spent, servedHere(c)), ran);
  }
}

const codexUsage = z.object({ type: z.literal('turn.completed'), usage: z.object({ input_tokens: z.number().default(0), cached_input_tokens: z.number().default(0), output_tokens: z.number().default(0) }) });
export function codexSpent(stdout: string): Billed {
  const spent = { tokens_in: 0, tokens_out: 0, cache_read: 0 };
  for (const line of stdout.split('\n')) {
    const used = readJson(line.trim(), codexUsage)?.usage;
    if (!used) continue;
    spent.tokens_in += used.input_tokens;
    spent.cache_read += used.cached_input_tokens;
    spent.tokens_out += used.output_tokens;
  }
  return spent;
}

export interface ClaudeUsage { input_tokens: number; output_tokens: number; cache_read_input_tokens?: number | null; cache_creation_input_tokens?: number | null }
export function claudeSpent(usage: ClaudeUsage): Billed {
  const read = usage.cache_read_input_tokens ?? 0;
  const written = usage.cache_creation_input_tokens ?? 0;
  return { tokens_in: usage.input_tokens + read + written, tokens_out: usage.output_tokens, cache_read: read, cache_write: written };
}
