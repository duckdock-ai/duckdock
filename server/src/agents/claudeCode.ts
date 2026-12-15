import { query as sdkQuery, type Options } from '@anthropic-ai/claude-agent-sdk';
import { claudeCodeExecutable } from '../platform/serverFiles.js';
import { m } from '../platform/i18n.js';
import { programVersion } from '../people/auth.js';

type QueryInput = Parameters<typeof sdkQuery>[0];

export const CLAUDE_CODE_NEEDED = '2.1.327';
const VERSION_SHAPE = /^(\d+)\.(\d+)\.(\d+)/;
const partsOf = (version: string): number[] | null => VERSION_SHAPE.exec(version.trim())?.slice(1).map(Number) ?? null;
const NEEDED_PARTS = partsOf(CLAUDE_CODE_NEEDED) ?? [];

function olderThanNeeded(parts: number[]): boolean {
  for (const [at, needed] of NEEDED_PARTS.entries()) {
    const have = parts[at] ?? 0;
    if (have !== needed) return have < needed;
  }
  return false;
}

export function outdatedRefusal(version: string): string | null {
  const found = partsOf(version);
  if (found && !olderThanNeeded(found)) return null;
  return m().claudeCodeOutdated(version.trim(), CLAUDE_CODE_NEEDED);
}

let checked: Promise<string | null> | undefined;
export const claudeCodeRefusal = (): Promise<string | null> => (checked ??= programVersion('claude').then(outdatedRefusal, () => null));

export function sessionOptions(options: Options = {}): Options {
  const settings = typeof options.settings === 'object' ? options.settings : {};
  return { ...options, settings: { ...settings, disableClaudeAiConnectors: true }, settingsDelivery: 'initialize', pathToClaudeCodeExecutable: claudeCodeExecutable() };
}

export const query = ({ prompt, options }: QueryInput): ReturnType<typeof sdkQuery> => sdkQuery({ prompt, options: sessionOptions(options) });
