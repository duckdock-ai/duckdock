import { afterAll, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import '../src/flows/dispatcher.js';
import { emptyOutcome } from '../src/flows/runtools.js';
import { guardOf } from '../src/flows/agentLimits.js';
import type { AgentRun } from '../src/flows/agentRun.js';
import { run, type Actor } from '../src/platform/command.js';
import { m } from '../src/platform/i18n.js';
import { setSetting } from '../src/db/settings.js';
import { askAnswer, permissionList, permissionRuleRevoke, permissionRuleSet, permissionTemplateApply } from '../src/flows/permissionCommands.js';
import { decide, type Scoped } from '../src/flows/permissions.js';
import { applyTemplate } from '../src/flows/permissionTemplates.js';
import { leadAllowed, leadConsent } from '../src/chat/leadConsent.js';
import { createProject, createTask, getAsk, getProject, livePermissionRules, openAsksOfConversation, openAsksOfTask, updateProject, type Stage, type Task } from '../src/db.js';
import { runSpend } from '../src/agents/runSpend.js';

const copy = mkdtempSync(join(tmpdir(), 'duckdock-permissions-'));
afterAll(() => rmSync(copy, { recursive: true, force: true }));
const operator = { kind: 'operator' } as const;
const stage: Stage = { id: 's1', name: 'Coder', agent_id: '', kind: 'work' };

function projectWith(template: 'strict' | 'normal' | 'trusted', isolation = 'on') {
  const project = createProject({ name: `P ${template}`, repo_path: copy, base_branch: 'main', slots: 1 });
  updateProject(project.id, { isolation });
  applyTemplate(project.id, template, 'test');
  return getProject(project.id) ?? project;
}
function runOf(task: Task): AgentRun {
  const project = getProject(task.project_id);
  if (!project) throw new Error('no project');
  const at = { project, pipeline: { id: 'p', name: 'p', max_loops: 1 } as never, stage, runId: null, token: '' };
  return { task, at, type: { readOnly: false } as never, state: { abort: new AbortController(), runId: 'r1', detached: false, timedOut: false }, pulse: null, spend: runSpend(''), ok: true, error: '', lastMessage: '', outcome: emptyOutcome(), worktree: copy, closeBridge: () => undefined, calls: new Map(), called: 0 };
}
const bash = (agentRun: AgentRun, command: string) => guardOf(agentRun)('Bash', { command }, true);
const scoped = (project: string, more: Partial<Scoped> = {}): Scoped => ({ project, person: 'local', step: '', agent: '', task: '', session: '', ...more });
const where = { folder: copy, boxed: true };

test('a normal project lets ordinary work through and asks about a publish, which can never be remembered', async () => {
  const project = projectWith('normal');
  const task = createTask({ project_id: project.id, title: 'Release' });
  const agentRun = runOf(task);
  expect(await bash(agentRun, 'bun test && git reset --hard')).toMatchObject({ allow: true });
  const asked = await bash(runOf(task), 'npm publish');
  expect(asked).toMatchObject({ allow: false, reason: m().ask.asked('npm publish') });
  const [ask] = openAsksOfTask(task.id);
  expect(ask?.risk).toBe(m().riskPublish);
  expect(JSON.parse(ask?.options ?? '[]')).toEqual(['once', 'task', 'refuse']);
});

test('outside the box the same project asks about history it would let a boxed run rewrite', async () => {
  const project = projectWith('normal', 'off');
  const agentRun = runOf(createTask({ project_id: project.id, title: 'Clean up' }));
  expect(await bash(agentRun, 'git reset --hard HEAD~1')).toMatchObject({ allow: false });
  expect(openAsksOfTask(agentRun.task.id)[0]?.subject).toBe('git reset --hard HEAD~1');
});

test('a strict project asks before anything but reading, and closes hosts that are not listed', async () => {
  const project = projectWith('strict');
  expect(decide({ kind: 'command', subject: 'ls -la && git log', where, scoped: scoped(project.id) })).toEqual({ effect: 'allow' });
  expect(decide({ kind: 'command', subject: 'touch notes.md', where, scoped: scoped(project.id) })).toMatchObject({ effect: 'ask', risk: m().riskStrictCommand });
  expect(decide({ kind: 'host', subject: 'example.com', where, scoped: scoped(project.id) })).toMatchObject({ effect: 'deny' });
  const trusted = projectWith('trusted');
  expect(decide({ kind: 'host', subject: 'registry.npmjs.org', where, scoped: scoped(trusted.id) })).toEqual({ effect: 'allow' });
  expect(decide({ kind: 'host', subject: 'example.com', where, scoped: scoped(trusted.id) })).toMatchObject({ effect: 'ask' });
  expect(decide({ kind: 'command', subject: 'kubectl delete pod x', where, scoped: scoped(trusted.id) })).toMatchObject({ effect: 'ask' });
});

test('deny anywhere wins, an ask beats an allow, and an answer never overrides a deny', () => {
  const project = projectWith('normal');
  const by = (kind: string, pattern: string, effect: 'allow' | 'ask' | 'deny', scope: 'project' | 'workspace' = 'project') =>
    run(permissionRuleSet, { kind, pattern, effect, scope, scope_id: scope === 'project' ? project.id : '' }, operator);
  by('command', 'make *', 'allow');
  expect(decide({ kind: 'command', subject: 'make build', where, scoped: scoped(project.id) })).toEqual({ effect: 'allow' });
  by('command', 'make deploy *', 'ask');
  expect(decide({ kind: 'command', subject: 'make deploy prod', where, scoped: scoped(project.id) })).toMatchObject({ effect: 'ask' });
  const denied = by('command', 'make deploy prod', 'deny', 'workspace');
  run(permissionRuleSet, { kind: 'command', pattern: 'make deploy prod', effect: 'allow', scope: 'person' }, operator);
  expect(decide({ kind: 'command', subject: 'make deploy prod', where, scoped: scoped(project.id) })).toMatchObject({ effect: 'deny' });
  run(permissionRuleRevoke, { id: denied.id }, operator);
  expect(decide({ kind: 'command', subject: 'make deploy prod', where, scoped: scoped(project.id) })).toMatchObject({ effect: 'ask' });
});

test('an answer for the project stores the pattern DuckDock worked out and settles the same question in other tasks', async () => {
  const project = projectWith('strict');
  const first = createTask({ project_id: project.id, title: 'One' });
  const second = createTask({ project_id: project.id, title: 'Two' });
  await bash(runOf(first), 'bun run build --watch');
  await bash(runOf(second), 'bun run build');
  const [ask] = openAsksOfTask(first.id);
  expect(JSON.parse(ask?.patterns ?? '[]')).toEqual(['bun run build *']);
  run(askAnswer, { id: ask?.id ?? '', choice: 'project' }, operator);
  expect(openAsksOfTask(second.id)).toEqual([]);
  expect(decide({ kind: 'command', subject: 'bun run build --prod', where, scoped: scoped(project.id) })).toEqual({ effect: 'allow' });
  expect(decide({ kind: 'command', subject: 'bun run deploy', where, scoped: scoped(project.id) })).toMatchObject({ effect: 'ask' });
  const listed = run(permissionList, { project_id: project.id }, operator);
  expect(listed.answered.some((one) => one.id === ask?.id && one.choice === 'project')).toBe(true);
  expect(listed.rules.some((rule) => rule.ask_id === ask?.id && rule.pattern === 'bun run build *')).toBe(true);
});

test('only a person answers, a project answer needs manage rights in shared mode, and a refusal note reaches the agent', async () => {
  const project = projectWith('strict');
  const task = createTask({ project_id: project.id, title: 'Shared' });
  await bash(runOf(task), 'touch a');
  const id = openAsksOfTask(task.id)[0]?.id ?? '';
  const agent: Actor = { kind: 'agent', name: 'Coder', projectId: project.id, taskId: task.id };
  expect(() => run(askAnswer, { id, choice: 'once' }, agent)).toThrow(m().ask.onlyPerson);
  setSetting('access', 'shared');
  try {
    const author: Actor = { kind: 'operator', person: { id: 'p1', name: 'Ann', effects: ['read', 'write'], manage: false } };
    expect(() => run(askAnswer, { id, choice: 'project' }, author)).toThrow(m().ask.projectNeedsManage);
  } finally { setSetting('access', 'local'); }
  run(askAnswer, { id, choice: 'refuse', note: 'write it in docs/ instead' }, operator);
  expect(getAsk(id)?.status).toBe('answered');
  expect(livePermissionRules().some((rule) => rule.ask_id === id)).toBe(false);
});

test('a template can be applied again and replaces only what a template gave', () => {
  const project = projectWith('normal');
  const own = run(permissionRuleSet, { kind: 'command', pattern: 'make *', effect: 'allow', scope: 'project', scope_id: project.id }, operator);
  run(permissionTemplateApply, { project_id: project.id, template: 'strict' }, operator);
  const rules = livePermissionRules().filter((rule) => rule.scope === 'project' && rule.scope_id === project.id);
  expect(rules.some((rule) => rule.id === own.id)).toBe(true);
  expect(new Set(rules.filter((rule) => rule.origin === 'template').map((rule) => rule.template))).toEqual(new Set(['strict']));
  expect(getProject(project.id)?.permission_template).toBe('strict');
});

test('the lead agent with nobody at the screen leaves its question open instead of refusing it for good', async () => {
  const project = projectWith('normal');
  const place = { project, asked: false, signal: new AbortController().signal, conversationId: 'c1' };
  expect(leadAllowed(place, 'task.delete')).toBe(false);
  expect(await leadConsent(place, { command: 'task.delete', shown: 'id: x', about: '', lasting: true })).toBe(m().ask.nobodyHere);
  expect(openAsksOfConversation('c1').map((ask) => [ask.kind, ask.subject])).toEqual([['app', 'task.delete']]);
  run(permissionRuleSet, { kind: 'app', pattern: 'task.delete', effect: 'allow', scope: 'session', scope_id: 'c1' }, operator);
  expect(leadAllowed(place, 'task.delete')).toBe(true);
});

test('an automation rule can neither answer a question nor change a permission rule', async () => {
  const project = projectWith('strict');
  const task = createTask({ project_id: project.id, title: 'By rule' });
  await bash(runOf(task), 'touch made-by-rule');
  const id = openAsksOfTask(task.id)[0]?.id ?? '';
  const rule: Actor = { kind: 'rule', name: 'Accept small work', ruleId: 'r1', projectId: project.id, by: 'Ann', decides: true, event: {} };
  expect(() => run(askAnswer, { id, choice: 'project' }, rule)).toThrow();
  expect(() => run(permissionRuleSet, { kind: 'command', pattern: 'touch *', effect: 'allow', scope: 'project', scope_id: project.id }, rule)).toThrow();
  expect(getAsk(id)?.status).toBe('open');
  expect(decide({ kind: 'command', subject: 'touch other', where, scoped: scoped(project.id) })).toMatchObject({ effect: 'ask' });
});

test('a question says which rule asked it and links to that rule only when Settings shows it', async () => {
  const normal = projectWith('normal');
  const release = createTask({ project_id: normal.id, title: 'Publish' });
  await bash(runOf(release), 'npm publish');
  const publish = run(permissionList, { project_id: normal.id }, operator).open.find((one) => one.task_id === release.id);
  const rule = livePermissionRules().find((one) => one.id === publish?.reason.rule_id);
  expect(rule).toMatchObject({ scope: 'project', scope_id: normal.id, category: 'publish', effect: 'ask' });
  expect(publish?.reason.text).toBe(m().ask.because.fromSet(rule?.pattern ?? '', m().ask.because.sets.normal ?? '', ''));

  const strict = projectWith('strict');
  const touch = createTask({ project_id: strict.id, title: 'Touch' });
  await bash(runOf(touch), 'touch notes.md');
  const fallback = run(permissionList, { project_id: strict.id }, operator).open.find((one) => one.task_id === touch.id);
  expect(fallback?.reason.text).toBe(m().ask.because.setDefault(m().ask.because.sets.strict ?? '', ''));
  expect(fallback?.reason.rule_id).toBeTruthy();

  const own = run(permissionRuleSet, { kind: 'command', pattern: 'make deploy *', effect: 'ask', scope: 'project', scope_id: normal.id }, operator);
  const deploy = createTask({ project_id: normal.id, title: 'Deploy' });
  await bash(runOf(deploy), 'make deploy prod');
  const set = run(permissionList, { project_id: normal.id }, operator).open.find((one) => one.task_id === deploy.id);
  expect(set?.reason).toEqual({ text: m().ask.because.setBy('make deploy *', own.by, ''), rule_id: own.id });
});

test('the lead agent question on screen carries the reason it was asked', async () => {
  const project = projectWith('normal');
  const place = { project, asked: false, signal: new AbortController().signal, conversationId: 'c-why' };
  await leadConsent(place, { command: 'task.delete', shown: '', about: '', lasting: true });
  const [ask] = openAsksOfConversation('c-why');
  const shown = run(permissionList, { project_id: project.id }, operator).open.find((one) => one.id === ask?.id);
  expect(shown?.reason).toEqual({ text: m().ask.because.noRule, rule_id: null });
});
