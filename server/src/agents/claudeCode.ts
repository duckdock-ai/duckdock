import { query as sdkQuery } from '@anthropic-ai/claude-agent-sdk';
import { claudeCodeExecutable } from '../platform/serverFiles.js';

type QueryInput = Parameters<typeof sdkQuery>[0];

export const query = ({ prompt, options }: QueryInput): ReturnType<typeof sdkQuery> =>
  sdkQuery({ prompt, options: { ...options, pathToClaudeCodeExecutable: claudeCodeExecutable() } });
