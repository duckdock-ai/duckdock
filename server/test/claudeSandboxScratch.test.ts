import { expect, mock, test } from 'bun:test';
import * as sdk from '@anthropic-ai/claude-agent-sdk';
import type { Options } from '@anthropic-ai/claude-agent-sdk';
import { existsSync, mkdirSync, realpathSync, writeFileSync } from 'node:fs';
import { basename, dirname, join } from 'node:path';
import { listingModels } from './kit/claudeModels.js';
import { git, repository } from './kit/git.js';
import { scratch } from './kit/temp.js';
import type { Isolation, RunSpec } from '../src/agents/adapters/types.js';

interface Held { cwd: string; until: Promise<void>; entered: () => void }
let holding: Held | null = null;

const mainCheckout = (cwd: string): string | null => {
  try { const common = git(cwd, 'rev-parse', '--path-format=absolute', '--git-common-dir'); return basename(common) === '.git' ? dirname(common) : null; } catch { return null; }
};
function scratchLikeClaudeCode(cwd: string): void {
  for (const place of [cwd, mainCheckout(cwd)]) if (place) mkdirSync(join(place, '.claude', '.cc-writes'), { recursive: true });
}

function sandboxedQuery({ options }: { prompt: unknown; options?: Options }) {
  if (options?.sandbox && options.cwd) scratchLikeClaudeCode(options.cwd);
  const held = holding?.cwd === options?.cwd ? holding : null;
  if (held) { holding = null; held.entered(); }
  const turn = (async function* () {
    yield { type: 'system', subtype: 'init', session_id: 'scratch', model: 'sonnet' };
    yield { type: 'stream_event', parent_tool_use_id: null, event: { type: 'message_start', message: { usage: { input_tokens: 1, output_tokens: 0 } } } };
    if (held) await held.until;
    yield { type: 'result', subtype: 'success', is_error: false, result: 'ok', duration_ms: 1, usage: { input_tokens: 1, output_tokens: 1 } };
  })();
  return Object.assign(turn, { interrupt: async () => undefined, getContextUsage: async () => undefined });
}
mock.module('@anthropic-ai/claude-agent-sdk', () => ({ ...sdk, query: listingModels(sandboxedQuery) }));

const { claudeCode } = await import('../src/agents/adapters/claude.js');

const isolation = (cwd: string): Isolation => ({ write: [cwd], denyWrite: [], denyRead: [], read: [], local: { any: false, ports: [], never: [], sockets: [] } });
const specIn = (cwd: string, sandboxed: boolean): RunSpec => ({
  cwd, prompt: 'Say ok.', systemPrompt: '', base: 'none', model: 'sonnet', maxTurns: 1, sessionId: null, abort: new AbortController(), env: {}, tools: {}, guard: async () => ({ allow: true }),
  ...(sandboxed ? { isolation: isolation(cwd) } : {}),
});
async function ran(spec: RunSpec): Promise<void> {
  for await (const event of claudeCode.start(spec)) void event;
}

test('a sandboxed run leaves no empty .claude/.cc-writes in the folder it worked in', async () => {
  const project = realpathSync(scratch('scratch-made'));
  await ran(specIn(project, true));
  expect(existsSync(join(project, '.claude'))).toBe(false);
});

test('the project\'s own .claude folder stays, only the sandbox scratch goes', async () => {
  const project = realpathSync(scratch('scratch-own'));
  mkdirSync(join(project, '.claude'));
  writeFileSync(join(project, '.claude', 'settings.json'), '{}\n');
  await ran(specIn(project, true));
  expect(existsSync(join(project, '.claude', 'settings.json'))).toBe(true);
  expect(existsSync(join(project, '.claude', '.cc-writes'))).toBe(false);
});

test('the scratch stays while another run in the same folder still works', async () => {
  const project = realpathSync(scratch('scratch-shared'));
  const until = Promise.withResolvers<void>();
  const entered = Promise.withResolvers<void>();
  holding = { cwd: project, until: until.promise, entered: entered.resolve };
  const longer = ran(specIn(project, true));
  await entered.promise;
  await ran(specIn(project, true));
  expect(existsSync(join(project, '.claude', '.cc-writes'))).toBe(true);
  until.resolve();
  await longer;
  expect(existsSync(join(project, '.claude'))).toBe(false);
});

test('a run in a task\'s worktree leaves no scratch in the person\'s checkout either', async () => {
  const project = realpathSync(repository({ 'README.md': 'shop\n' }));
  const worktree = join(realpathSync(scratch('scratch-worktree')), 'copy');
  git(project, 'worktree', 'add', '-q', worktree, '-b', 'task');
  await ran(specIn(worktree, true));
  expect(existsSync(join(worktree, '.claude'))).toBe(false);
  expect(existsSync(join(project, '.claude'))).toBe(false);
});
