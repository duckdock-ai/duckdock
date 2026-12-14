import { afterAll, beforeAll, expect, test } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { tool } from '@anthropic-ai/claude-agent-sdk';
import { z } from 'zod';
import { createProject } from '../src/db.js';
import { leadSystemPrompt } from '../src/chat/chat.js';
import { alwaysLoaded, leadToolList } from '../src/chat/leadTools.js';
import type { Desk } from '../src/chat/leadDesk.js';
import { runSystemPrompt } from '../src/flows/agentStart.js';
import { runToolsOf } from '../src/flows/bridge.js';
import { emptyOutcome } from '../src/flows/runtools.js';
import type { ToolContext } from '../src/knowledge/memory.js';
import { getLanguage, setLanguage } from '../src/platform/i18n.js';
import '../src/tasks/taskTools.js';
import '../src/improve/problems.js';
import { scopeOf } from '../src/agents/adapters/duckdock/scope.js';
import { builtinTools } from '../src/agents/adapters/duckdock/toolSet.js';

const before = getLanguage();
beforeAll(() => setLanguage('en'));
afterAll(() => setLanguage(before));
const repo = mkdtempSync(join(tmpdir(), 'duckdock-prompt-'));
const project = createProject({ name: 'Example', repo_path: repo, base_branch: 'main', slots: 1 });
const AGENT_PROMPT = '<the agent prompt the operator wrote>';
const work: ToolContext = { projectId: project.id, taskId: 't', author: 'Coder', readOnly: false, role: 'work', outcome: emptyOutcome() };
const review: ToolContext = { ...work, readOnly: true, role: 'review' };
const noContract = { doubt: false, marks: false };

const desk: Desk = {
  project, turn: { text: '', images: [] }, signal: new AbortController().signal,
  lead: { kind: 'lead', projectId: project.id },
  tool: (name, description, shape, handler) => tool(name, description, shape, handler),
};

const leadSurface = () => leadToolList(desk).map((one) => ({ name: one.name, loaded: alwaysLoaded(one.name), description: one.description, input: z.toJSONSchema(z.object(one.inputSchema)) }));
const runSurface = (ctx: ToolContext) => runToolsOf(ctx).map((one) => ({ name: one.name, loaded: one.loaded ?? false, effect: one.effect ?? null, description: one.description, input: one.inputSchema }));

test('the lead agent system prompt changes only with its snapshot', () => {
  expect(leadSystemPrompt({ name: project.name, base_branch: project.base_branch, repo_path: repo, repo_settings: project.repo_settings })).toMatchSnapshot();
});

test('the lead agent tool list changes only with its snapshot', () => {
  expect(leadSurface()).toMatchSnapshot();
});

test('the task agent system prompts change only with their snapshot', () => {
  expect({ work: runSystemPrompt(AGENT_PROMPT, false, noContract, false), review: runSystemPrompt(AGENT_PROMPT, true, noContract, true), reading: runSystemPrompt(AGENT_PROMPT, false, noContract, true), contract: runSystemPrompt(AGENT_PROMPT, false, { doubt: true, marks: true }, false) }).toMatchSnapshot();
});

test('the task agent tool lists change only with their snapshot', () => {
  expect({ work: runSurface(work), review: runSurface(review) }).toMatchSnapshot();
});

const ownPlace = { scope: scopeOf(repo, [], repo), env: {}, isolation: null, proxy: null };
const ownSurface = (model: string) => builtinTools(ownPlace, model).tools.map((one) => ({ name: one.name, parallel: one.parallel, description: one.description, input: one.inputSchema }));

test('the tool list of DuckDock\'s own runtime changes only with its snapshot', () => {
  expect({ claude: ownSurface('claude-sonnet-4-5'), gpt: ownSurface('gpt-5.1-codex') }).toMatchSnapshot();
});
