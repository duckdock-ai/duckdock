import './kit/core.js';
import { expect, test } from 'bun:test';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join } from 'node:path';
import { projectCreate } from '../src/admin/projectSetup.js';
import { layerAt, processDrift, processExport, processImport, processRead } from '../src/admin/processCommands.js';
import { agentCreate } from '../src/agents/agentCommands.js';
import { pipelineSave, projectPipelineSet } from '../src/flows/pipelineCommands.js';
import { permissionRuleSet } from '../src/flows/permissionCommands.js';
import { ruleSave } from '../src/flows/ruleCommands.js';
import { projectUpdate } from '../src/projects/projectCommands.js';
import '../src/tasks/taskCommands.js';
import { run, type Actor } from '../src/platform/command.js';
import { getProject, listAgents, livePermissionRules, openNoticesOf, type Project } from '../src/db.js';
import { repository } from './kit/git.js';

const operator = { kind: 'operator' } as const;
const PROCESS = '.duckdock/process.yaml';
const repos: string[] = [];
const CHECK_WITHIN_MS = 120_000;

async function projectNamed(name: string): Promise<Project> {
  const repo = repository({ 'README.md': 'x\n' });
  repos.push(repo);
  return run(projectCreate, { repo_path: repo, name }, operator);
}

async function described(tag: string): Promise<Project> {
  const from = await projectNamed(`From ${tag}`);
  run(agentCreate, { name: `Coder ${tag}`, prompt: 'Write the code.\n\nKeep every change small.', model: 'sonnet' }, operator);
  const flow = run(pipelineSave, { name: `Flow ${tag}`, project_id: from.id, steps: [{ name: 'Code', type: 'work', agent: `Coder ${tag}` }, { name: 'Check', type: 'check' }, { name: 'Look', type: 'human' }] }, operator);
  run(projectUpdate, { id: from.id, check_command: 'bun test', hosts: ['registry.npmjs.org'] }, operator);
  run(projectPipelineSet, { project_id: from.id, pipeline: flow.id }, operator);
  run(ruleSave, { project_id: from.id, name: 'Say it waits', event: 'task.waits', command: 'task.comment', input: { id: '{{task.id}}' } }, operator);
  run(permissionRuleSet, { kind: 'command', scope: 'project', scope_id: from.id, pattern: 'git push *', effect: 'ask' }, operator);
  return from;
}

const filesOf = (project: Project) => run(processExport, { project_id: project.id }, operator).files;

test('a process written out and imported into another project gives the same files, and importing it again changes nothing', async () => {
  const from = await described('round');
  const files = filesOf(from);
  expect(files[PROCESS]).toContain('Flow round');
  expect(files['.duckdock/agents/coder-round.md']).toContain('Write the code.\n\nKeep every change small.');
  const to = await projectNamed('To round');
  const planned = await run(processImport, { project_id: to.id, files, dry: true }, operator);
  expect(planned.items.length).toBeGreaterThan(0);
  expect(planned.refused).toBeNull();
  expect(getProject(to.id)?.check_command).toBe('');
  await run(processImport, { project_id: to.id, files }, operator);
  expect(getProject(to.id)?.check_command).toBe('bun test');
  expect(filesOf(to)).toEqual(files);
  expect((await run(processImport, { project_id: to.id, files, dry: true }, operator)).items).toEqual([]);
});

test('a command that refuses one item of the import leaves everything as it was and names the item', async () => {
  const from = await described('broken');
  const files = filesOf(from);
  const broken = (files[PROCESS] ?? '').replace('type: check', 'type: nope');
  const to = await projectNamed('To broken');
  const extra = '---\nname: Only if imported\nmodel: sonnet\n---\n\nRead.\n';
  await expect(run(processImport, { project_id: to.id, files: { ...files, [PROCESS]: broken, '.duckdock/agents/only-if-imported.md': extra }, also: [from.id] }, operator)).rejects.toThrow(/nope/);
  expect(listAgents().some((one) => one.name === 'Only if imported')).toBe(false);
  expect(getProject(to.id)?.check_command).toBe('');
  const dry = await run(processImport, { project_id: to.id, files: { ...files, [PROCESS]: broken }, dry: true }, operator);
  expect(dry.refused?.item.name).toBe('Flow broken');
});

test('removals and changes that widen what agents may do come first in the plan, and nothing changes before the import is confirmed', async () => {
  const from = await described('wide');
  const files = filesOf(from);
  const to = await projectNamed('To wide');
  await run(processImport, { project_id: to.id, files }, operator);
  const deny = run(permissionRuleSet, { kind: 'command', scope: 'project', scope_id: to.id, pattern: 'rm -rf *', effect: 'deny' }, operator);
  const opened = (files[PROCESS] ?? '').replace('isolation: "on"', 'isolation: "off"');
  const plan = await run(processImport, { project_id: to.id, files: { ...files, [PROCESS]: opened }, dry: true }, operator);
  expect(plan.items.map((one) => one.act === 'remove' || one.widens.length > 0)).toEqual([true, true]);
  expect(plan.items[0]?.act).toBe('remove');
  expect(plan.items[1]?.widens.length).toBeGreaterThan(0);
  expect(livePermissionRules().some((one) => one.id === deny.id)).toBe(true);
  expect(getProject(to.id)?.isolation).toBe('on');
  await run(processImport, { project_id: to.id, files: { ...files, [PROCESS]: opened } }, operator);
  expect(livePermissionRules().some((one) => one.id === deny.id)).toBe(false);
  expect(getProject(to.id)?.isolation).toBe('off');
});

test('a pipeline another project uses is changed only when the person agrees to change that project too', async () => {
  const from = await described('shared');
  const other = await projectNamed('Other shared');
  run(projectPipelineSet, { project_id: other.id, pipeline: getProject(from.id)?.pipeline_id ?? '' }, operator);
  const files = filesOf(from);
  const renamed = { ...files, [PROCESS]: (files[PROCESS] ?? '').replaceAll('Look', 'Look closely') };
  const to = await projectNamed('To shared');
  const plan = await run(processImport, { project_id: to.id, files: renamed, dry: true }, operator);
  expect(plan.items.find((one) => one.name === 'Flow shared')?.shared.map((one) => one.name)).toEqual(expect.arrayContaining(['From shared', 'Other shared']));
  await expect(run(processImport, { project_id: to.id, files: renamed }, operator)).rejects.toThrow(/Other shared/);
  await run(processImport, { project_id: to.id, files: renamed, also: [from.id, other.id] }, operator);
  expect(filesOf(other)[PROCESS]).toContain('Look closely');
});

test('the lead agent cannot import without a draft the person saves, and a person who may not manage cannot import', async () => {
  const from = await described('rights');
  const files = filesOf(from);
  const lead: Actor = { kind: 'lead', projectId: from.id };
  const member: Actor = { kind: 'operator', person: { id: 'm1', name: 'Mia', effects: ['read', 'write', 'destructive'], manage: false } };
  expect(() => run(processImport, { project_id: from.id, files }, lead)).toThrow();
  expect(() => run(processImport, { project_id: from.id, files }, member)).toThrow();
});

test('a change to the process file merged into the base branch raises a notice, and importing it closes the notice', async () => {
  const from = await described('drift');
  const files = filesOf(from);
  const repo = from.repo_path;
  const changed = { ...files, [PROCESS]: (files[PROCESS] ?? '').replace('check_command: bun test', 'check_command: bun run check') };
  for (const [path, text] of Object.entries(changed)) { mkdirSync(dirname(join(repo, path)), { recursive: true }); writeFileSync(join(repo, path), text); }
  Bun.spawnSync(['git', 'add', '-A'], { cwd: repo });
  Bun.spawnSync(['git', '-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-q', '-m', 'Process'], { cwd: repo });
  await processDrift(from.id);
  expect(openNoticesOf(from.id).filter((one) => one.kind === 'improvement')).toHaveLength(1);
  await processDrift(from.id);
  expect(openNoticesOf(from.id).filter((one) => one.kind === 'improvement')).toHaveLength(1);
  await run(processImport, { project_id: from.id }, operator);
  expect(getProject(from.id)?.check_command).toBe('bun run check');
  expect(openNoticesOf(from.id).filter((one) => one.kind === 'improvement')).toHaveLength(0);
});

test('the check for CI refuses a file whose pipeline would not be published and passes a sound one, with no running DuckDock', async () => {
  const from = await described('ci');
  const files = filesOf(from);
  const folder = mkdtempSync(join(tmpdir(), 'duckdock-process-'));
  repos.push(folder);
  const check = (written: Record<string, string>) => {
    rmSync(join(folder, '.duckdock'), { recursive: true, force: true });
    for (const [path, text] of Object.entries(written)) { mkdirSync(dirname(join(folder, path)), { recursive: true }); writeFileSync(join(folder, path), text); }
    return Bun.spawnSync(['bun', join(import.meta.dir, '../../scripts/process-check.ts'), folder]);
  };
  const sound = check(files);
  expect(sound.stdout.toString()).toContain('Flow ci');
  expect(sound.exitCode).toBe(0);
  const broken = check({ ...files, [PROCESS]: (files[PROCESS] ?? '').replace('type: check', 'type: nope') });
  expect(broken.exitCode).toBe(1);
  expect(`${broken.stdout.toString()}${broken.stderr.toString()}`).toContain('nope');
  for (const dir of repos) rmSync(dir, { recursive: true, force: true });
}, CHECK_WITHIN_MS);

test('the process file on the base branch is read as it is, and a repository without one reads as empty', async () => {
  const from = await described('read');
  const files = filesOf(from);
  expect(await run(processRead, { project_id: from.id }, operator)).toEqual({ main: PROCESS, files: {} });
  const repo = from.repo_path;
  for (const [path, text] of Object.entries(files)) { mkdirSync(dirname(join(repo, path)), { recursive: true }); writeFileSync(join(repo, path), text); }
  Bun.spawnSync(['git', 'add', '-A'], { cwd: repo });
  Bun.spawnSync(['git', '-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-q', '-m', 'Process'], { cwd: repo });
  const read = await run(processRead, { project_id: from.id }, operator);
  expect(read.main).toBe(PROCESS);
  expect(read.files).toEqual(files);
});

const LAYER_BASE = `version: duckdock.process/v1
contract: 1.2.0
params:
  criteria:
    type: text
    about: What the reviewer checks
  doubt:
    type: switch
  after_pull:
    type: steps
    pipeline: Deliver
    exits:
      rework: Code
project:
  pipeline: Deliver
pipelines:
  - name: Deliver
    steps:
      - name: Code
        type: work
        agent: Coder base
      - name: Doubt
        type: check
        when: doubt
      - name: Look
        type: human
        settings:
          criteria: "{{params.criteria}}"
        next:
          pass: point:after_pull
`;
const BASE_AGENT = '---\nname: Coder base\n---\n\nWrite the code. {{params.criteria}}\n';
const LAYER = (from: string) => `version: duckdock.process/v1
extends: ${from}@^1
params:
  criteria: Tests pass
  after_pull:
    - name: Merge it
      type: human
      next:
        pass: done
        changes: exit:rework
pipelines:
  - name: Release only
    steps:
      - name: Ship
        type: human
permissions:
  - kind: command
    pattern: git push *
    effect: deny
    scope: project
`;

const tagged = (text: string, tag: string) => text.replaceAll('Deliver', `Deliver ${tag}`).replaceAll('Release only', `Release ${tag}`).replaceAll('Coder base', `Coder ${tag}`);
const layered = (tag: string, layer = LAYER('../base')) => folderOf({ 'base/.duckdock/process.yaml': tagged(LAYER_BASE, tag), [`base/.duckdock/agents/coder-${tag}.md`]: tagged(BASE_AGENT, tag), [`layer/${PROCESS}`]: tagged(layer, tag) });

function folderOf(files: Record<string, string>): string {
  const folder = mkdtempSync(join(tmpdir(), 'duckdock-layer-'));
  repos.push(folder);
  for (const [path, text] of Object.entries(files)) { mkdirSync(dirname(join(folder, path)), { recursive: true }); writeFileSync(join(folder, path), text); }
  return folder;
}

test('a layer fills the text, switch and steps parameters of a base in a folder, and every item it brings is marked as the layer\'s', async () => {
  const project = await projectNamed('Layered folder');
  const root = layered('folder');
  const { resolved } = await layerAt(project, join(root, 'layer'));
  const flow = resolved.model.pipelines.find((one) => one.name === 'Deliver folder');
  expect(flow?.steps.map((one) => one.name)).toEqual(['Code', 'Doubt', 'Look', 'Merge it']);
  expect(flow?.steps[1]?.policy?.off).toBe(true);
  expect(flow?.steps[2]?.settings?.criteria).toBe('Tests pass');
  expect(flow?.steps[2]?.next?.pass).toBe('Merge it');
  expect(flow?.steps[3]?.next?.changes).toBe('Code');
  expect(resolved.model.agents[0]?.prompt).toBe('Write the code. Tests pass');
  expect(resolved.origins).toEqual(expect.objectContaining({ pipelines: ['Release folder'], steps: [{ pipeline: 'Deliver folder', step: 'Merge it' }] }));
});

test('a layer that names the project\'s own repository is laid over the base on its base branch, within the contract range', async () => {
  const project = await projectNamed('Layered own');
  const repo = project.repo_path;
  for (const [path, text] of Object.entries({ [PROCESS]: tagged(LAYER_BASE, 'own'), '.duckdock/agents/coder-own.md': tagged(BASE_AGENT, 'own') })) { mkdirSync(dirname(join(repo, path)), { recursive: true }); writeFileSync(join(repo, path), text); }
  Bun.spawnSync(['git', 'add', '-A'], { cwd: repo });
  Bun.spawnSync(['git', '-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-q', '-m', 'Base'], { cwd: repo });
  Bun.spawnSync(['git', 'remote', 'add', 'origin', 'git@github.com:Acme/App.git'], { cwd: repo });
  const own = await layerAt(project, folderOf({ [PROCESS]: tagged(LAYER('github:acme/app'), 'own') }));
  expect(own.resolved.model.pipelines.map((one) => one.name)).toEqual(['Deliver own', 'Release own']);
  await expect(layerAt(project, folderOf({ [PROCESS]: LAYER('github:acme/other') }))).rejects.toThrow(/github:acme\/other/);
  await expect(layerAt(project, folderOf({ [PROCESS]: LAYER('github:acme/app').replace('@^1', '@^2') }))).rejects.toThrow(/1\.2\.0/);
});

test('a layer that would widen what agents may do is refused', async () => {
  const project = await projectNamed('Layered wide');
  const root = layered('wide', LAYER('../base').replace('effect: deny', 'effect: allow'));
  await expect(layerAt(project, join(root, 'layer'))).rejects.toThrow(/git push/);
});

test('a project imported with a layer writes out only its base: no item or value of the layer reaches the exported files', async () => {
  const project = await projectNamed('Layered export');
  const root = layered('export');
  const plan = await run(processImport, { project_id: project.id, layer: join(root, 'layer'), dry: true }, operator);
  expect(plan.refused).toBeNull();
  expect(plan.items.filter((one) => one.origin === 'layer').map((one) => one.name)).toEqual(expect.arrayContaining(['Release export', 'deny command git push *']));
  expect(plan.items.find((one) => one.name === 'Deliver export')?.origin).toBe('both');
  await run(processImport, { project_id: project.id, layer: join(root, 'layer') }, operator);
  const written = Object.values(filesOf(project)).join('\n');
  for (const leak of ['Release export', 'Merge it', 'Tests pass', 'git push', 'exit:']) expect(written).not.toContain(leak);
  for (const kept of ['contract: 1.2.0', 'pass: point:after_pull', 'criteria: "{{params.criteria}}"', 'when: doubt', 'Write the code. {{params.criteria}}']) expect(written).toContain(kept);
});

test('a layered project raises a notice only when its sources change, and says so when the layer is gone', async () => {
  const project = await projectNamed('Layered drift');
  const root = layered('drifting');
  await run(processImport, { project_id: project.id, layer: join(root, 'layer') }, operator);
  await processDrift(project.id);
  expect(openNoticesOf(project.id).filter((one) => one.kind === 'improvement')).toHaveLength(0);
  rmSync(join(root, 'layer'), { recursive: true, force: true });
  await processDrift(project.id);
  expect(openNoticesOf(project.id).find((one) => one.kind === 'improvement')?.text).toContain(join(root, 'layer'));
});

test('importing the same process again plans nothing, also for a pipeline that is not the default and its agent\'s rules', async () => {
  const project = await projectNamed('Same twice');
  const files = {
    [PROCESS]: `version: duckdock.process/v1
project:
  pipeline: Daily twice
pipelines:
  - name: Daily twice
    steps:
      - name: Code
        type: work
        agent: Coder twice
      - name: Check
        type: check
      - name: Look
        type: human
  - name: Ship twice
    inputs:
      type: object
      properties:
        version:
          type: string
          title: Version
      required:
        - version
    steps:
      - name: Prepare
        type: work
        agent: Shipper twice
      - name: Check
        type: check
      - name: Publish
        type: human
permissions:
  - kind: command
    pattern: git push *
    effect: ask
    scope: agent
    agent: Shipper twice
`,
    '.duckdock/agents/coder-twice.md': '---\nname: Coder twice\n---\n\nCode.\n',
    '.duckdock/agents/shipper-twice.md': '---\nname: Shipper twice\n---\n\nShip.\n',
  };
  await run(processImport, { project_id: project.id, files }, operator);
  expect((await run(processImport, { project_id: project.id, files, dry: true }, operator)).items).toEqual([]);
});
