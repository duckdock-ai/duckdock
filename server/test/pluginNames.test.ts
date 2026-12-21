import { afterAll, expect, test } from 'bun:test';
import { existsSync, mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { dirname, join, sep } from 'node:path';
import '../src/flows/dispatcher.js';
import { marketplaceAdd, standardInstall } from '../src/plugins/standard/library.js';
import { runPartsOf } from '../src/plugins/standard/runParts.js';
import { writtenSkills } from '../src/agents/adapters/pluginParts.js';
import { codexRoles } from '../src/agents/adapters/codexTools.js';
import { CommandError, run } from '../src/platform/command.js';
import { DUCKDOCK_HOME } from '../src/platform/home.js';

const operator = { kind: 'operator' } as const;
const made: string[] = [];
const folder = (prefix: string) => { const one = mkdtempSync(join(tmpdir(), prefix)); made.push(one); return one; };
afterAll(() => { for (const one of made) rmSync(one, { recursive: true, force: true }); });
function filled(root: string, files: Record<string, string>): string {
  for (const [path, text] of Object.entries(files)) { mkdirSync(dirname(join(root, path)), { recursive: true }); writeFileSync(join(root, path), text); }
  return root;
}
function committed(files: Record<string, string>): string {
  const root = filled(folder('duckdock-names-repo-'), files);
  for (const args of [['init', '-q', '-b', 'main'], ['add', '-A'], ['-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-q', '-m', 'Start']]) Bun.spawnSync(['git', ...args], { cwd: root });
  return root;
}
const standardHome = join(DUCKDOCK_HOME, 'standard-plugins');
const insideOf = (root: string) => (path: string) => path.startsWith(root + sep);

test('names a plugin gives its skills and agents never become a way out of the run folder', () => {
  const plugin = filled(folder('duckdock-names-plugin-'), {
    '.claude-plugin/plugin.json': JSON.stringify({ name: '../../up' }),
    'skills/s/SKILL.md': '---\nname: ../../../out/evil\ndescription: x\n---\nHello',
    'agents/a.md': '---\nname: ../../../out/agent\ndescription: y\n---\nWork.',
  });
  const scratch = folder('duckdock-names-scratch-');
  const parts = runPartsOf(plugin, folder('duckdock-names-data-'), {});
  expect(writtenSkills(parts.skills, scratch, { projectDir: scratch }).map((one) => one.path).every(insideOf(scratch))).toBe(true);
  const roles = codexRoles(parts.agents, scratch).filter((word) => word.includes('config_file='));
  expect(roles.length).toBe(1);
  expect(roles.every((word) => word.includes(scratch + sep))).toBe(true);
});

test('a marketplace named to climb out of the plugins folder is refused and nothing there is removed', async () => {
  const kept = join(standardHome, 'kept.txt');
  mkdirSync(standardHome, { recursive: true });
  writeFileSync(kept, 'stay');
  const market = committed({ '.claude-plugin/marketplace.json': JSON.stringify({ name: '..', owner: { name: 'X' }, plugins: [] }) });
  await expect(run(marketplaceAdd, { source: `file://${market}` }, operator)).rejects.toBeInstanceOf(CommandError);
  expect(existsSync(kept)).toBe(true);
});

test('a plugin whose version climbs out of its cache folder is refused and the marketplace cache stays', async () => {
  const market = committed({
    '.claude-plugin/marketplace.json': JSON.stringify({ name: 'climbers', owner: { name: 'X' }, plugins: [{ name: 'ok', source: './plugins/ok' }, { name: 'up', source: './plugins/up' }] }),
    'plugins/ok/.claude-plugin/plugin.json': JSON.stringify({ name: 'ok', version: '1.0.0' }),
    'plugins/ok/skills/s/SKILL.md': '---\nname: s\ndescription: x\n---\nHello',
    'plugins/up/.claude-plugin/plugin.json': JSON.stringify({ name: 'up', version: '..' }),
    'plugins/up/skills/s/SKILL.md': '---\nname: s\ndescription: x\n---\nHello',
  });
  await run(marketplaceAdd, { source: `file://${market}` }, operator);
  const ok = await run(standardInstall, { marketplace: 'climbers', plugin: 'ok' }, operator);
  await expect(run(standardInstall, { marketplace: 'climbers', plugin: 'up' }, operator)).rejects.toBeInstanceOf(CommandError);
  expect(existsSync(join(standardHome, 'cache', 'climbers', 'ok', ok.version, '.claude-plugin', 'plugin.json'))).toBe(true);
});
