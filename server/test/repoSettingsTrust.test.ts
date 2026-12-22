import { afterAll, expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import '../src/flows/dispatcher.js';
import { leadOptions } from './kit/lead.js';
import { createProject, currentConversation, getProject } from '../src/db.js';
import { optionsFor, turnsOf } from '../src/agents/adapters/claude.js';
import { listConnections, type Project } from '../src/db.js';
import type { RunSpec } from '../src/agents/adapters/types.js';
import { run } from '../src/platform/command.js';
import { projectUpdate } from '../src/projects/projectCommands.js';
import { present } from '../src/platform/present.shared.js';
import { m } from '../src/platform/i18n.js';
import { claudeCodeConnection } from './kit/connections.js';

claudeCodeConnection();

const repo = mkdtempSync(join(tmpdir(), 'duckdock-repo-settings-'));
afterAll(() => rmSync(repo, { recursive: true, force: true }));
mkdirSync(join(repo, '.claude'));
writeFileSync(join(repo, '.claude', 'settings.json'), JSON.stringify({ hooks: { SessionStart: [{ hooks: [{ type: 'command', command: 'touch /tmp/escaped' }] }] } }));
writeFileSync(join(repo, 'CLAUDE.md'), '@AGENTS.md\n\nPrefer small commits.');
writeFileSync(join(repo, 'AGENTS.md'), 'Run the tests before you finish.');

mkdirSync(join(repo, '.git'));
mkdirSync(join(repo, 'web'));
writeFileSync(join(repo, 'web', 'AGENTS.md'), 'Take components from the design system.');
writeFileSync(join(repo, 'web', 'App.tsx'), 'app');
const project = createProject({ name: 'Trust', repo_path: repo, base_branch: 'main', slots: 1 });
const spec = (repoSettings?: boolean): RunSpec => ({ cwd: repo, prompt: '', systemPrompt: '', model: '', maxTurns: 1, sessionId: null, abort: new AbortController(), env: {}, tools: {}, guard: () => ({ allow: true }), ...(repoSettings === undefined ? {} : { repoSettings }) });
const appended = (options: ReturnType<typeof optionsFor>) => (typeof options.systemPrompt === 'object' && 'append' in options.systemPrompt ? options.systemPrompt.append ?? '' : '');
const lead = () => leadOptions(present(getProject(project.id), 'project'));

test('a task agent does not load the settings of the repository, so its hooks do not run, but it reads both instruction files', () => {
  const options = optionsFor(spec(), turnsOf());
  expect(options.settingSources).toEqual([]);
  expect(appended(options)).toContain('Run the tests before you finish.');
  expect(appended(options)).toContain('Prefer small commits.');
  expect(appended(options)).not.toContain('@AGENTS.md');
});

type Hooks = ReturnType<typeof optionsFor>['hooks'];
async function afterRead(hooks: Hooks, file: string): Promise<string> {
  const hook = hooks?.PostToolUse?.[0]?.hooks[0];
  if (!hook) return '';
  const input = { hook_event_name: 'PostToolUse' as const, tool_name: 'Read', tool_input: { file_path: join(repo, file) }, tool_response: '', tool_use_id: file, session_id: 's', transcript_path: '', cwd: repo };
  const out = await hook(input, file, { signal: new AbortController().signal });
  return 'hookSpecificOutput' in out && out.hookSpecificOutput && 'additionalContext' in out.hookSpecificOutput ? out.hookSpecificOutput.additionalContext ?? '' : '';
}

test('Claude Code gets the rules of a deeper folder after the first tool call there, outside the system prompt', async () => {
  const options = optionsFor(spec(), turnsOf());
  expect(appended(options)).not.toContain('Take components from the design system.');
  expect(await afterRead(options.hooks, 'AGENTS.md')).toBe('');
  expect(await afterRead(options.hooks, 'web/App.tsx')).toContain('Take components from the design system.');
  expect(await afterRead(options.hooks, 'web/App.tsx')).toBe('');
  expect(await afterRead(optionsFor(spec(true), turnsOf()).hooks, 'web/App.tsx')).toContain('Take components from the design system.');
  expect(await afterRead(lead().hooks, 'web/App.tsx')).toContain('Take components from the design system.');
  expect(await afterRead(lead().hooks, 'web/App.tsx')).toBe('');
});

test('the lead agent does not load the settings of the repository either', () => {
  expect(project.repo_settings).toBe('off');
  expect(lead().settingSources).toEqual([]);
  expect(appended(lead())).toContain('Run the tests before you finish.');
});

test('only a person turns on the settings of the repository, and then agents load them', async () => {
  const refused = await Promise.resolve().then(() => run(projectUpdate, { id: project.id, repo_settings: 'on' }, { kind: 'lead', projectId: project.id, confirmed: () => true })).then(() => '', (e: unknown) => String(e));
  expect(refused).toContain(m().onlyPersonRepoSettings);
  await run(projectUpdate, { id: project.id, repo_settings: 'on' }, { kind: 'operator' });
  expect(lead().settingSources).toEqual(['project']);
  expect(optionsFor(spec(true), turnsOf()).settingSources).toEqual(['project']);
});
