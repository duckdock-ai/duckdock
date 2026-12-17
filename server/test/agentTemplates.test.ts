import { afterAll, expect, test } from 'bun:test';
import { mkdtempSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { agentFromTemplate, agentTemplates } from '../src/flows/agentTemplates.js';
import { getAgent, templateRulesOf } from '../src/db.js';
import { decide, type Scoped } from '../src/flows/permissions.js';
import { run } from '../src/platform/command.js';
import { pipelineFromTemplate } from '../src/flows/templateCommands.js';
import { getLanguage, m, setLanguage } from '../src/platform/i18n.js';

const before = getLanguage();
setLanguage('en');
const operator = { kind: 'operator' } as const;
const folder = mkdtempSync(join(tmpdir(), 'duckdock-agent-templates-'));
const where = { folder, boxed: false };
const scoped = (agent: string): Scoped => ({ project: '', person: 'local', step: '', agent, task: '', session: '' });
const asked = (agent: string, subject: string, kind = 'command') => decide({ kind, subject, where, scoped: scoped(agent) }).effect;
afterAll(() => { setLanguage(before); rmSync(folder, { recursive: true, force: true }); });

test('the shipped agent templates are the integrator and the release agent', () => {
  expect(run(agentTemplates, {}, operator).map((one) => one.key)).toEqual(['integrator', 'release']);
});

test('the integrator never pushes, force-pushes, merges by itself or reads the person\'s keys', () => {
  const made = run(agentFromTemplate, { template: 'integrator' }, operator);
  const agent = getAgent(made.id);
  expect(agent?.name).toBe(m().agentTemplates.integrator?.name);
  expect(agent?.prompt).toContain('chore/release-');
  expect(agent?.prompt).toContain('CHANGELOG');
  expect(templateRulesOf('agent', made.id).length).toBeGreaterThan(0);
  expect(asked(made.id, 'git push origin feature')).toBe('deny');
  expect(asked(made.id, 'git push --force origin feature')).toBe('deny');
  expect(asked(made.id, 'gh pr merge 12 --squash --admin')).toBe('deny');
  expect(asked(made.id, 'gh auth token')).toBe('deny');
  expect(asked(made.id, 'cat ~/.ssh/id_ed25519')).toBe('deny');
  expect(asked(made.id, 'security find-generic-password -s github')).toBe('deny');
  expect(asked(made.id, '/home/duck/.config/gh/hosts.yml', 'edit')).toBe('deny');
});

test('the release agent asks before a push and never force-pushes or merges', () => {
  const made = run(agentFromTemplate, { template: 'release', name: 'Releaser' }, operator);
  expect(getAgent(made.id)?.name).toBe('Releaser');
  expect(asked(made.id, 'git push origin v1.2.3-rc.1')).toBe('ask');
  expect(asked(made.id, 'git push -f origin main')).toBe('deny');
  expect(asked(made.id, 'gh pr merge 12 --squash')).toBe('deny');
  expect(asked(made.id, 'gh release edit v1.2.3 --draft=false')).toBe('deny');
  expect(asked(made.id, 'cat ~/.config/duckdock-bot/key.pem')).toBe('deny');
});

test('an unknown template is refused', () => {
  expect(() => run(agentFromTemplate, { template: 'nobody' }, operator)).toThrow(m().agentTemplateMissing('nobody'));
});

test('the PR and release pipelines publish and give the integration and release steps to their agents', () => {
  const integrator = run(agentFromTemplate, { template: 'integrator', name: 'Pipeline integrator' }, operator);
  const releaser = run(agentFromTemplate, { template: 'release', name: 'Pipeline release' }, operator);
  const prs = run(pipelineFromTemplate, { template: 'work_with_prs', agents: { integrate: integrator.id } }, operator);
  const kinds = prs.stages.map((one) => one.kind);
  expect(kinds.indexOf('refresh')).toBeGreaterThan(kinds.indexOf('watch'));
  expect(kinds.indexOf('fresh')).toBeGreaterThan(kinds.indexOf('refresh'));
  expect(kinds.indexOf('human')).toBeGreaterThan(kinds.indexOf('fresh'));
  expect(prs.stages.find((one) => one.kind === 'merge')?.settings?.merge_through).toBe('pull');
  expect(prs.stages.find((one) => one.id === 'integrate')?.agent_id).toBe(integrator.id);
  const release = run(pipelineFromTemplate, { template: 'release', agents: { prepare: releaser.id, claim: releaser.id, integrate: integrator.id } }, operator);
  expect(release.inputs).toMatchObject({ required: ['version'] });
  expect(release.stages.find((one) => one.id === 'pull')?.settings?.pull_branch).toBe('chore/release-{{task.inputs.version}}');
  expect(release.stages.at(-1)?.kind).toBe('human');
  const byRole = run(pipelineFromTemplate, { template: 'release', name: 'Release by role' }, operator);
  expect(getAgent(byRole.stages.find((one) => one.id === 'claim')?.agent_id ?? '')?.role).toBe('release');
  expect(getAgent(byRole.stages.find((one) => one.id === 'integrate')?.agent_id ?? '')?.role).toBe('integrator');
});
