import { afterAll, beforeAll, expect, test } from 'bun:test';
import { existsSync, readdirSync, readFileSync, rmSync } from 'node:fs';
import { join } from 'node:path';
import { projectCreate } from '../src/admin/projectSetup.js';
import { processImport } from '../src/admin/processCommands.js';
import { filesInFolder } from '../src/admin/processFormat.js';
import { yamlFormat } from '../src/admin/processYaml.js';
import { resolveLayer } from '../src/admin/processLayers.js';
import { run } from '../src/platform/command.js';
import { getLanguage, setLanguage } from '../src/platform/i18n.js';
import '../src/tasks/taskCommands.js';
import { seedRuleSets } from '../src/flows/ruleCommands.js';
import { repository } from './instance.js';
import { errorText } from './errorText.js';

const operator = { kind: 'operator' } as const;
const SPEC = join(import.meta.dir, '..', '..', 'spec', 'process');
const ERROR_FILE = 'error.txt';
const repos: string[] = [];
const was = getLanguage();
beforeAll(() => { setLanguage('en'); seedRuleSets(); });
afterAll(() => { setLanguage(was); for (const dir of repos) rmSync(dir, { recursive: true, force: true }); });

const casesIn = (folder: string) => readdirSync(join(SPEC, folder)).map((name) => ({ name, dir: join(SPEC, folder, name) }));

const LAYER_DIR = 'layer';
async function tried(dir: string) {
  const repo = repository({ 'README.md': 'x\n' });
  repos.push(repo);
  const project = await run(projectCreate, { repo_path: repo }, operator);
  const from = existsSync(join(dir, LAYER_DIR)) ? { layer: join(dir, LAYER_DIR) } : { files: filesInFolder(dir, yamlFormat) };
  return run(processImport, { project_id: project.id, ...from, dry: true }, operator);
}

function resolvedFiles(dir: string) {
  const layer = existsSync(join(dir, LAYER_DIR)) ? yamlFormat.read(filesInFolder(join(dir, LAYER_DIR), yamlFormat)) : null;
  return yamlFormat.write(resolveLayer(yamlFormat.read(filesInFolder(join(dir, 'base'), yamlFormat)), layer?.kind === 'layer' ? layer.layer : null).model);
}

for (const { name, dir } of casesIn('conformance/layered')) {
  test(`the layered case ${name} resolves to its resolved files byte for byte, and imports without a refusal`, async () => {
    expect(resolvedFiles(dir)).toEqual(filesInFolder(join(dir, 'resolved'), yamlFormat));
    const plan = existsSync(join(dir, LAYER_DIR)) ? await tried(dir) : await tried(join(dir, 'resolved'));
    expect(plan.refused).toBeNull();
  });
}

for (const { name, dir } of [...casesIn('examples'), ...casesIn('conformance/valid')]) {
  test(`the spec case ${name} is read and imports without a refusal`, async () => {
    const plan = await tried(dir);
    expect(plan.refused).toBeNull();
    expect(plan.items.length).toBeGreaterThan(0);
  });
}

test('the repository\'s own process imports without a refusal', async () => {
  const plan = await tried(join(import.meta.dir, '..', '..'));
  expect(plan.refused).toBeNull();
  expect(plan.items.length).toBeGreaterThan(0);
});

for (const { name, dir } of casesIn('conformance/invalid')) {
  test(`the spec case ${name} is refused with its exact error`, async () => {
    const expected = existsSync(join(dir, ERROR_FILE)) ? readFileSync(join(dir, ERROR_FILE), 'utf8').trim() : `${name} has no ${ERROR_FILE}`;
    const said = await tried(dir).then((plan) => plan.refused?.message ?? '', errorText);
    expect(said).toBe(expected);
  });
}

test('the example in the reference text is one of the tested cases, word for word', () => {
  const reference = readFileSync(join(SPEC, 'README.md'), 'utf8');
  const minimal = readFileSync(join(SPEC, 'conformance', 'valid', 'minimal', '.duckdock', 'process.yaml'), 'utf8');
  const agent = readFileSync(join(SPEC, 'conformance', 'valid', 'minimal', '.duckdock', 'agents', 'builder.md'), 'utf8');
  expect(reference).toContain(`\`\`\`yaml\n${minimal}\`\`\``);
  expect(reference).toContain(`\`\`\`markdown\n${agent}\`\`\``);
});
