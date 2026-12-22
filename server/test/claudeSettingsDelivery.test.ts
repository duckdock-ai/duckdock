import { expect, test } from 'bun:test';
import { CLAUDE_CODE_NEEDED, claudeCodeRefusal, outdatedRefusal, sessionOptions } from '../src/agents/claudeCode.js';
import { claudeCode } from '../src/agents/adapters/claude.js';

const RUNS_THE_PROGRAM_MS = 30_000;

test('every Claude Code start sends its settings and sandbox over stdin, never on the command line', () => {
  expect(sessionOptions({}).settingsDelivery).toBe('initialize');
  expect(sessionOptions({ sandbox: { enabled: true }, settingsDelivery: 'argv' }).settingsDelivery).toBe('initialize');
});

test('a Claude Code older than the one that reads settings on stdin is refused with a plain way out', () => {
  expect(CLAUDE_CODE_NEEDED).toBe('2.1.327');
  for (const old of ['2.1.326 (Claude Code)', '2.0.999 (Claude Code)', '1.9.400', 'not a version']) {
    const refusal = outdatedRefusal(old);
    expect(refusal).toContain(CLAUDE_CODE_NEEDED);
    expect(refusal).toContain('Update Claude Code');
  }
  for (const fresh of ['2.1.327 (Claude Code)', '2.1.345 (Claude Code)', '2.2.0', '3.0.0']) expect(outdatedRefusal(fresh)).toBeNull();
});

test('the Claude Code that ships with DuckDock is new enough, and the runtime refuses nothing for it', async () => {
  expect(await claudeCodeRefusal()).toBeNull();
  expect(await claudeCode.refusal?.('any', 'haiku')).toBeNull();
}, RUNS_THE_PROGRAM_MS);
