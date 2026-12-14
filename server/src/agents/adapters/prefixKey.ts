import { createHash } from 'node:crypto';
import type { Options } from '@anthropic-ai/claude-agent-sdk';

const KEY_CHARS = 16;

export function prefixKey(options: Options): string {
  const shaped = {
    model: options.model ?? '', effort: options.effort ?? '', system: options.systemPrompt ?? '', sources: options.settingSources ?? [],
    servers: Object.keys(options.mcpServers ?? {}), tools: options.tools ?? null, without: options.disallowedTools ?? [],
    plugins: options.plugins ?? [], settings: options.settings ?? {},
  };
  return createHash('sha256').update(JSON.stringify(shaped)).digest('hex').slice(0, KEY_CHARS);
}

export interface PrefixTurn { answered(): void }
const opening = new Map<string, Promise<void>>();

function stopped(signal: AbortSignal): Promise<void> {
  return new Promise((done) => { if (signal.aborted) done(); else signal.addEventListener('abort', () => done(), { once: true }); });
}

export async function prefixTurn(key: string, signal: AbortSignal): Promise<PrefixTurn> {
  const ahead = opening.get(key);
  if (ahead) {
    await Promise.race([ahead, stopped(signal)]);
    return { answered: () => {} };
  }
  let answer = () => {};
  const mine = new Promise<void>((done) => { answer = done; });
  opening.set(key, mine);
  return {
    answered() {
      if (opening.get(key) === mine) opening.delete(key);
      answer();
    },
  };
}
