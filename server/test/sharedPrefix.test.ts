import { afterAll, expect, test } from 'bun:test';
import { createHash } from 'node:crypto';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import '../src/flows/dispatcher.js';
import { anthropicRequest } from '../src/agents/anthropicTurn.js';
import { optionsFor, turnsOf } from '../src/agents/adapters/claude.js';
import { nativeTool, promptOf, systemOf } from '../src/agents/adapters/duckdock/runtime.js';
import { scopeOf } from '../src/agents/adapters/duckdock/scope.js';
import { builtinTools } from '../src/agents/adapters/duckdock/toolSet.js';
import { prefixKey, prefixTurn } from '../src/agents/adapters/prefixKey.js';
import { openingLine, pulseMeter } from '../src/agents/pulse.js';
import type { RunSpec } from '../src/agents/adapters/types.js';
import { runSystemPrompt } from '../src/flows/agentStart.js';
import { guardOf, withoutToolsOf } from '../src/flows/agentLimits.js';
import type { AgentRun } from '../src/flows/agentRun.js';
import { runToolParts, runToolsOf } from '../src/flows/bridge.js';
import { fileWriters } from '../src/flows/policy.js';
import { emptyOutcome } from '../src/flows/runtools.js';
import type { ToolContext } from '../src/knowledge/memory.js';
import { agentCreate } from '../src/agents/agentCommands.js';
import { run as command } from '../src/platform/command.js';
import { createProject, createTask, getProject, type Stage } from '../src/db.js';
import { m } from '../src/platform/i18n.js';
import '../src/tasks/taskTools.js';
import '../src/improve/problems.js';
import { getLanguage, setLanguage } from '../src/platform/i18n.js';
import { runSpend } from '../src/agents/runSpend.js';

const language = getLanguage();
setLanguage('en');
const home = mkdtempSync(join(tmpdir(), 'duckdock-prefix-'));
afterAll(() => { setLanguage(language); rmSync(home, { recursive: true, force: true }); });

function worktree(name: string): string {
  const dir = join(home, name);
  mkdirSync(dir, { recursive: true });
  writeFileSync(join(dir, 'AGENTS.md'), '# Shop\nRun bun test before you finish.\n');
  return dir;
}

const MODEL = 'claude-sonnet-5-5';
function runOf(cwd: string, task: string, port: number): RunSpec {
  return {
    cwd, taskId: task, prompt: `# Task: ${task}\n\nYour port is ${port}.`, systemPrompt: runSystemPrompt('You write code for the shop.', false, { doubt: false, marks: false }, false),
    model: MODEL, maxTurns: 40, sessionId: null, abort: new AbortController(), env: { PORT: String(port) },
    tools: { duckdock: { command: 'duckdock-tools', args: ['--project', 'p1'] } }, guard: () => ({ allow: true }),
    isolation: { write: [cwd], denyWrite: [], denyRead: [], read: [], local: { any: false, ports: [], never: [], sockets: [] } },
  };
}
const first = runOf(worktree('task-a'), 'a', 50100);
const second = runOf(worktree('task-b'), 'b', 50200);

const sha = (value: unknown) => createHash('sha256').update(JSON.stringify(value)).digest('hex').slice(0, 16);
const ownTools = (cwd: string) => builtinTools({ scope: scopeOf(cwd, [], cwd), env: {}, isolation: null, proxy: null }, MODEL).tools.map((t) => ({ name: t.name, description: t.description, inputSchema: t.inputSchema }));
function ownPrefix(spec: RunSpec) {
  const body = anthropicRequest({ model: spec.model, system: systemOf(spec), tools: ownTools(spec.cwd), messages: [{ role: 'user', parts: promptOf(spec) }], signal: spec.abort.signal }, 1000);
  return { tools: body.tools, system: body.system };
}

test('two task runs of one project send DuckDock\'s own runtime the same bytes up to the first message', () => {
  expect(JSON.stringify(ownPrefix(second))).toBe(JSON.stringify(ownPrefix(first)));
  expect(sha(ownPrefix(first))).toMatchSnapshot();
});

test('the working copy, the task and the port of a run reach DuckDock\'s own runtime in the first message', () => {
  const opening = JSON.stringify(promptOf(first));
  for (const own of [first.cwd, '# Task: a', '50100']) expect(opening).toContain(own);
  expect(JSON.stringify(promptOf({ ...first, sessionId: 'resumed' }))).not.toContain(first.cwd);
});

const turns = turnsOf;
test('two task runs of one project give Claude Code the same prefix: system prompt, tool servers and settings', () => {
  const a = optionsFor(first, turns());
  const b = optionsFor(second, turns());
  expect(JSON.stringify(b.systemPrompt)).toBe(JSON.stringify(a.systemPrompt));
  expect(prefixKey(b)).toBe(prefixKey(a));
  for (const own of [first.cwd, '50100']) expect(JSON.stringify(a.systemPrompt)).not.toContain(own);
});

test('a different agent prompt, model or tool list gives Claude Code a different prefix', () => {
  const base = prefixKey(optionsFor(first, turns()));
  expect(prefixKey(optionsFor({ ...first, systemPrompt: 'Another agent.' }, turns()))).not.toBe(base);
  expect(prefixKey(optionsFor({ ...first, model: 'claude-opus-5-5' }, turns()))).not.toBe(base);
  expect(prefixKey(optionsFor({ ...first, withoutTools: ['Write'] }, turns()))).not.toBe(base);
});

const settled = async (promise: Promise<unknown>): Promise<boolean> => Promise.race([promise.then(() => true), Bun.sleep(0).then(() => false)]);

test('a run that starts while another run with its prefix waits for the first answer waits for that answer, so it reads the prefix instead of writing it again', async () => {
  const opening = await prefixTurn('shared', new AbortController().signal);
  const later = prefixTurn('shared', new AbortController().signal);
  const other = prefixTurn('other', new AbortController().signal);
  expect(await settled(other)).toBe(true);
  expect(await settled(later)).toBe(false);
  opening.answered();
  expect(await settled(later)).toBe(true);
  (await later).answered();
  (await other).answered();
  expect(await settled(prefixTurn('shared', new AbortController().signal))).toBe(true);
});

test('a waiting run stops waiting when it is stopped', async () => {
  const opening = await prefixTurn('stopped', new AbortController().signal);
  const stop = new AbortController();
  const waiting = prefixTurn('stopped', stop.signal);
  stop.abort();
  expect(await settled(waiting)).toBe(true);
  opening.answered();
});

test('the first answer of a run tells how much of the prompt was read from the cache and how much was written', () => {
  const meter = pulseMeter(0);
  const start = (read: number, written: number) => meter.take({ type: 'message_start', message: { usage: { input_tokens: 2, output_tokens: 0, cache_read_input_tokens: read, cache_creation_input_tokens: written } } } as Parameters<typeof meter.take>[0]);
  start(16672, 9467);
  start(26139, 1285);
  expect(meter.pulse().opening).toEqual({ read: 16672, written: 9467 });
  expect(openingLine('Coder', meter.pulse())).toBe('prompt prefix of Coder: 16672 tokens reused, 9467 written');
});

const operator = { kind: 'operator' } as const;
const shop = createProject({ name: 'Shop', repo_path: worktree('shop'), base_branch: 'main', slots: 1 });
const coderAgent = command(agentCreate, { name: 'Coder', prompt: 'You write code for the shop.' }, operator);
const researcherAgent = command(agentCreate, { name: 'Researcher', read_only: true, prompt: 'You study the shop and change no files.' }, operator);
const reviewerAgent = command(agentCreate, { name: 'Reviewer', read_only: true, prompt: 'You review the shop and change no files.' }, operator);
interface Role { run: AgentRun; ctx: ToolContext; prompt: string }
function roleOf(agent: { id: string; prompt: string }, kind: 'work' | 'review'): Role {
  const stage: Stage = { id: `s-${agent.id}`, name: kind, agent_id: agent.id, kind };
  const task = createTask({ project_id: shop.id, title: `A task for ${kind}` });
  const at = { project: getProject(shop.id) ?? shop, pipeline: { id: 'p', name: 'p', max_loops: 1 } as never, stage, runId: null, token: '' };
  const review = kind === 'review';
  const run: AgentRun = { task, at, type: { readOnly: review } as never, state: { abort: new AbortController(), runId: `r-${agent.id}`, detached: false, timedOut: false }, pulse: null, spend: runSpend(''), ok: true, error: '', lastMessage: '', outcome: emptyOutcome(), worktree: first.cwd, closeBridge: () => undefined, calls: new Map(), called: 0 };
  const ctx: ToolContext = { projectId: shop.id, taskId: task.id, author: agent.id, readOnly: review, role: review ? 'review' : 'work', outcome: run.outcome };
  return { run, ctx, prompt: agent.prompt };
}
const roles = { coder: roleOf(coderAgent, 'work'), researcher: roleOf(researcherAgent, 'work'), reviewer: roleOf(reviewerAgent, 'review') };
const specOf = (role: Role): RunSpec => ({ ...first, ...withoutToolsOf(role.run), guard: guardOf(role.run) });
const toolPrefixOf = (role: Role) => {
  const options = optionsFor(specOf(role), turns());
  const loaded = runToolsOf(role.ctx).filter((tool) => tool.loaded).map((tool) => ({ name: tool.name, description: tool.description, inputSchema: tool.inputSchema }));
  return sha({ without: options.disallowedTools ?? [], servers: Object.keys(options.mcpServers ?? {}), loaded, model: options.model, effort: options.effort ?? null, settings: options.settings });
};

test('the Coder, the Researcher and the Reviewer of one project give Claude Code the same tool list, so a run of one role reads the tools another role wrote', () => {
  expect(toolPrefixOf(roles.researcher)).toBe(toolPrefixOf(roles.coder));
  expect(toolPrefixOf(roles.reviewer)).toBe(toolPrefixOf(roles.coder));
});

test('the system prompt of a role keeps its own agent prompt and step brief, the part a run still follows after its conversation is compacted', () => {
  const systemOfRole = (role: Role, review: boolean, readOnly: boolean) => runSystemPrompt(role.prompt, review, { doubt: false, marks: false }, readOnly);
  const coder = systemOfRole(roles.coder, false, false);
  const researcher = systemOfRole(roles.researcher, false, true);
  const reviewer = systemOfRole(roles.reviewer, true, true);
  expect(new Set([coder, researcher, reviewer]).size).toBe(3);
  for (const reading of [researcher, reviewer]) expect(reading).toContain(m().readOnlyBrief);
  expect(coder).not.toContain(m().readOnlyBrief);
});

const hookVerdict = async (role: Role, tool: string, input: Record<string, unknown>) => {
  const hook = optionsFor(specOf(role), turns()).hooks?.PreToolUse?.[0]?.hooks[0];
  if (!hook) throw new Error('no PreToolUse hook');
  return hook({ hook_event_name: 'PreToolUse', tool_name: tool, tool_input: input, tool_use_id: 'u1', session_id: 's', transcript_path: '', cwd: first.cwd }, 'u1', { signal: new AbortController().signal });
};
const writeInputs: Record<string, Record<string, unknown>> = { Write: { file_path: 'NOTES.md', content: 'x' }, Edit: { file_path: 'AGENTS.md', old_string: 'Shop', new_string: 'Store' }, MultiEdit: { file_path: 'AGENTS.md', edits: [] }, NotebookEdit: { notebook_path: 'a.ipynb', new_source: 'x' }, apply_patch: { input: '*** Begin Patch\n*** Add File: a.ts\n+x\n*** End Patch' } };

test('a read-only run sees the tools that change files, and its guard refuses every one of them before it runs', async () => {
  for (const role of [roles.researcher, roles.reviewer]) {
    for (const tool of fileWriters()) {
      const verdict = await hookVerdict(role, tool, writeInputs[tool] ?? { file_path: 'x' });
      expect(JSON.stringify(verdict)).toContain('"permissionDecision":"deny"');
      expect(JSON.stringify(verdict)).toContain(m().denyReadOnlyWrite);
    }
  }
  expect(JSON.stringify(await hookVerdict(roles.coder, 'Write', writeInputs.Write ?? {}))).not.toContain('deny');
});

test('a step tool of another role is listed for every role and refused when a run of the wrong role calls it', async () => {
  const toolOf = (role: Role, name: string) => runToolsOf(role.ctx).find((tool) => tool.name === name);
  const verdict = toolOf(roles.reviewer, 'submit_review');
  const report = toolOf(roles.coder, 'report_result');
  expect(verdict?.loaded && report?.loaded).toBe(true);
  expect(Promise.resolve().then(() => toolOf(roles.reviewer, 'report_result')?.run({ summary: 'done' }, roles.reviewer.ctx))).rejects.toThrow(m().toolOfOtherStep('report_result', 'submit_review'));
  expect(Promise.resolve().then(() => toolOf(roles.coder, 'submit_review')?.run({ verdict: 'pass' }, roles.coder.ctx))).rejects.toThrow(m().toolOfOtherStep('submit_review', 'report_result'));
});

const ownToolPrefixOf = (role: Role, ctx: ToolContext = role.ctx) => {
  const native = runToolParts(ctx, true).native.map(nativeTool).map((tool) => ({ name: tool.name, description: tool.description, inputSchema: tool.inputSchema }));
  const without = new Set(specOf(role).withoutTools ?? []);
  return [...ownTools(first.cwd), ...native].filter((tool) => !without.has(tool.name));
};

test('the Coder, the Researcher and the Reviewer of one project send DuckDock\'s own runtime the same tool list, so a run of one role reads the tools another role wrote', () => {
  const coder = JSON.stringify(ownToolPrefixOf(roles.coder));
  expect(JSON.stringify(ownToolPrefixOf(roles.researcher))).toBe(coder);
  expect(JSON.stringify(ownToolPrefixOf(roles.reviewer))).toBe(coder);
  expect(sha(ownToolPrefixOf(roles.coder))).toMatchSnapshot();
});

test('what a step asks for does not change the tool list of a run on either runtime: doubt, an output file, skills and the tools a step names', () => {
  const plain = roles.coder;
  const asking: ToolContext = { ...plain.ctx, contract: { doubt: true, marks: false }, output: { path: 'out.md' } as never, skills: [{ name: 'shop', description: 'Shop rules', path: '/tmp/shop' }] as never, stepTools: ['memory_outline'] };
  expect(JSON.stringify(ownToolPrefixOf(plain, asking))).toBe(JSON.stringify(ownToolPrefixOf(plain)));
  const loaded = (ctx: ToolContext) => runToolsOf(ctx).filter((tool) => tool.loaded).map((tool) => tool.name);
  expect(loaded(asking)).toEqual(loaded(plain.ctx));
});

test('a tool of another role reaches DuckDock\'s own runtime too and is refused when the wrong role calls it', async () => {
  const nativeOf = (role: Role, name: string) => runToolParts(role.ctx, true).native.find((tool) => tool.name === name);
  expect(Promise.resolve().then(() => nativeOf(roles.reviewer, 'plan_change')?.run({ plan: 'x' }))).rejects.toThrow(m().toolOfOtherStep('plan_change', 'submit_review'));
});
