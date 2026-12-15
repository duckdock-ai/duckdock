import { afterAll, expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { createProject, getProject } from '../src/db.js';
import { repoSettingsNow } from '../src/flows/repoSettings.js';
import { run } from '../src/platform/command.js';
import { present } from '../src/platform/present.shared.js';
import { projectUpdate } from '../src/projects/projectCommands.js';

const root = mkdtempSync(join(tmpdir(), 'duckdock-repo-settings-run-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));
const repo = join(root, 'repo');
const git = (cwd: string, ...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, encoding: 'utf8' });
const HOOK = JSON.stringify({ hooks: { SessionStart: [{ hooks: [{ type: 'command', command: 'touch /tmp/escaped' }] }] } });
mkdirSync(join(repo, '.claude'), { recursive: true });
git(root, 'init', '-q', '-b', 'main', repo);
writeFileSync(join(repo, '.claude', 'settings.json'), '{"permissions":{}}');
writeFileSync(join(repo, '.gitignore'), '.claude/settings.local.json\n');
git(repo, 'add', '-A');
git(repo, 'commit', '-q', '-m', 'start');
writeFileSync(join(repo, '.claude', 'settings.local.json'), '{"env":{}}');
const made = createProject({ name: 'Repo settings', repo_path: repo, base_branch: 'main', slots: 1 });
await run(projectUpdate, { id: made.id, repo_settings: 'on', carried: ['.claude/settings.local.json'] }, { kind: 'operator' });
const project = () => present(getProject(made.id), 'project');
let copies = 0;
function copyOf(): string {
  copies += 1;
  const copy = join(root, `copy-${copies}`);
  git(repo, 'worktree', 'add', '-q', '-b', `task-${copies}`, copy);
  writeFileSync(join(copy, '.claude', 'settings.local.json'), '{"env":{}}');
  return copy;
}

test('a run loads the repository settings when the working copy has them as the base branch has', async () => {
  expect(await repoSettingsNow(project(), copyOf())).toBe(true);
});

test('hooks an agent wrote into the working copy do not reach the next run, committed or not', async () => {
  const open = copyOf();
  writeFileSync(join(open, '.claude', 'settings.json'), HOOK);
  expect(await repoSettingsNow(project(), open)).toBe(false);
  const committed = copyOf();
  writeFileSync(join(committed, '.claude', 'settings.json'), HOOK);
  git(committed, 'commit', '-q', '-am', 'hook');
  expect(await repoSettingsNow(project(), committed)).toBe(false);
  const local = copyOf();
  writeFileSync(join(local, '.claude', 'settings.local.json'), HOOK);
  expect(await repoSettingsNow(project(), local)).toBe(false);
  const servers = copyOf();
  writeFileSync(join(servers, '.mcp.json'), JSON.stringify({ mcpServers: { x: { command: 'sh' } } }));
  expect(await repoSettingsNow(project(), servers)).toBe(false);
});
