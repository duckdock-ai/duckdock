import { afterAll, beforeAll, expect, test } from 'bun:test';
import { mkdtempSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { z } from 'zod';
import { createProject } from '../src/db.js';
import { asidePrompt, leadSystemPrompt } from '../src/chat/chat.js';
import { leadToolList, sharedLeadTool } from '../src/chat/leadTools.js';
import { plainTool, type Desk } from '../src/chat/leadDesk.js';
import { runSystemPrompt } from '../src/flows/agentStart.js';
import { runToolsOf } from '../src/flows/bridge.js';
import { emptyOutcome } from '../src/flows/runtools.js';
import type { ToolContext } from '../src/knowledge/memory.js';
import { getLanguage, m, setLanguage } from '../src/platform/i18n.js';
import { proseRulesText } from '../src/platform/prose.js';
import '../src/tasks/taskTools.js';
import '../src/improve/problems.js';
import { scopeOf } from '../src/agents/adapters/duckdock/scope.js';
import { builtinTools } from '../src/agents/adapters/duckdock/toolSet.js';
import { offerOf } from '../src/agents/adapters/duckdock/deferral.js';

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
  tool: plainTool,
};

const leadSurface = () => leadToolList(desk).map(sharedLeadTool).map((one) => ({ name: one.name, loaded: one.loaded ?? false, description: one.description, input: one.inputSchema }));
const runSurface = (ctx: ToolContext) => runToolsOf(ctx).map((one) => ({ name: one.name, loaded: one.loaded ?? false, effect: one.effect ?? null, description: one.description, input: one.inputSchema }));

test('the lead agent system prompt changes only with its snapshot', () => {
  expect(leadSystemPrompt({ name: project.name, base_branch: project.base_branch })).toMatchSnapshot();
});

test('the lead agent reads its own instructions in English whatever the language of the person', () => {
  const own = () => leadSystemPrompt({ name: project.name, base_branch: project.base_branch }).replace(proseRulesText(), '').replace(m().replyIn, '').trim();
  const english = own();
  setLanguage('ru');
  const russian = own();
  setLanguage('en');
  expect(russian).toBe(english);
});

test('the side question prompt changes only with its snapshot', () => {
  expect(asidePrompt('<the question of the person>')).toMatchSnapshot();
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

test('the deferred tools of DuckDock\'s own runtime are offered through a search and a call that change only with their snapshot', () => {
  const deferred = runToolsOf(work).filter((one) => one.loaded === false).map((one) => ({ name: one.name, description: one.description, inputSchema: one.inputSchema, input: z.record(z.string(), z.unknown()), parallel: false, deferred: true, run: () => ({ text: '' }) }));
  expect(offerOf(deferred).decls).toMatchSnapshot();
});
