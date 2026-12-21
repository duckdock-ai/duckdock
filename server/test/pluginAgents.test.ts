import { afterAll, expect, test } from 'bun:test';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { dirname, join } from 'node:path';
import '../src/flows/dispatcher.js';
import '../src/plugins/standard/library.js';
import { emptyOutcome } from '../src/flows/runtools.js';
import { guardOf, subagentBrief, withoutToolsOf } from '../src/flows/agentLimits.js';
import type { AgentRun } from '../src/flows/agentRun.js';
import { run } from '../src/platform/command.js';
import { agentCreate } from '../src/agents/agentCommands.js';
import { marketplaceAdd, standardEnable, standardInstall, standardList } from '../src/plugins/standard/library.js';
import { createPipeline, createProject, createTask, getProject, type Stage } from '../src/db.js';
import { runSpend } from '../src/agents/runSpend.js';
import { repository } from './instance.js';

const operator = { kind: 'operator' } as const;
const market = repository({ 'README.md': 'tools\n' });
const files: Record<string, string> = {
  '.claude-plugin/marketplace.json': JSON.stringify({ name: 'crew-tools', owner: { name: 'Crew' }, plugins: [{ name: 'crew', source: './plugins/crew', description: 'A reviewing crew' }] }),
  'plugins/crew/.claude-plugin/plugin.json': JSON.stringify({ name: 'crew', version: '1.0.0' }),
  'plugins/crew/agents/critic.md': '---\nname: critic\ndescription: Reviews a change\n---\nReview it.\n',
};
for (const [path, text] of Object.entries(files)) { mkdirSync(dirname(join(market, path)), { recursive: true }); writeFileSync(join(market, path), text); }
const copy = repository({ 'README.md': 'x\n' });
afterAll(() => { rmSync(market, { recursive: true, force: true }); rmSync(copy, { recursive: true, force: true }); });
const project = createProject({ name: 'Crewed', repo_path: copy, base_branch: 'main', slots: 1 });

function runOf(stage: Stage): AgentRun {
  const task = createTask({ project_id: project.id, title: 'Review it' });
  const at = { project: getProject(project.id) ?? project, pipeline: { id: 'p', name: 'p', max_loops: 1 } as never, stage, runId: null, token: '' };
  return { task, at, type: { readOnly: false } as never, state: { abort: new AbortController(), runId: 'r1', detached: false, timedOut: false }, pulse: null, spend: runSpend(''), ok: true, error: '', lastMessage: '', outcome: emptyOutcome(), worktree: copy, closeBridge: () => undefined, calls: new Map(), called: 0 };
}

async function crewOn(): Promise<string> {
  await run(marketplaceAdd, { source: market }, operator);
  const installed = await run(standardInstall, { marketplace: 'crew-tools', plugin: 'crew' }, operator);
  run(standardEnable, { id: installed.id, project_id: project.id }, operator);
  return installed.id;
}

test('a plugin turned on for the project brings its agents to a new agent: the Agent tool stays and only they may start', async () => {
  await crewOn();
  const worker = run(agentCreate, { name: 'Plain worker' }, operator);
  const work = runOf({ id: 's1', name: 'Work', agent_id: worker.id, kind: 'work' });
  expect(withoutToolsOf(work).withoutTools ?? []).not.toContain('Agent');
  expect(subagentBrief(work)).toContain('crew:critic');
  const guard = guardOf(work);
  expect((await guard('Agent', { prompt: 'review', subagent_type: 'crew:critic' }, true)).allow).toBe(true);
  const own = await guard('Agent', { prompt: 'split it', subagent_type: 'general-purpose' }, true);
  expect(own.allow).toBe(false);
  expect(own.reason).toContain('crew:critic');
});

test('a step that turns sub-agents off keeps the plugin agents out, and the plugin screen names that step', async () => {
  const worker = run(agentCreate, { name: 'Strict worker' }, operator);
  const stage: Stage = { id: 's2', name: 'Quiet review', agent_id: worker.id, kind: 'work', limits: { subagents: 0 } };
  createPipeline({ name: 'No helpers', stages: [stage], edges: [] });
  expect(withoutToolsOf(runOf(stage)).withoutTools).toContain('Agent');
  const crew = run(standardList, {}, operator).find((one) => one.name === 'crew');
  expect(crew?.agentsBlocked).toEqual([{ pipeline: 'No helpers', step: 'Quiet review' }]);
});
