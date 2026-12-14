import { expect, test } from 'bun:test';
import { sessionOptions } from '../src/agents/claudeCode.js';

test('every Claude Code session DuckDock starts leaves the account claude.ai connectors off and keeps its own settings', () => {
  expect(sessionOptions({}).settings).toEqual({ disableClaudeAiConnectors: true });
  const configs = { notes: { folder: 'docs' } };
  expect(sessionOptions({ settings: { pluginConfigs: configs } }).settings).toEqual({ pluginConfigs: configs, disableClaudeAiConnectors: true });
});
