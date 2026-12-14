import { query as sdkQuery, type Options } from '@anthropic-ai/claude-agent-sdk';
import { claudeCodeExecutable } from '../platform/serverFiles.js';

type QueryInput = Parameters<typeof sdkQuery>[0];

export function sessionOptions(options: Options = {}): Options {
  const settings = typeof options.settings === 'object' ? options.settings : {};
  return { ...options, settings: { ...settings, disableClaudeAiConnectors: true }, pathToClaudeCodeExecutable: claudeCodeExecutable() };
}

export const query = ({ prompt, options }: QueryInput): ReturnType<typeof sdkQuery> => sdkQuery({ prompt, options: sessionOptions(options) });
