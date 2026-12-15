import { afterAll, expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { repoSettingsChanged } from '../src/agents/adapters/projectRules.js';

const root = mkdtempSync(join(tmpdir(), 'duckdock-repo-settings-'));
afterAll(() => rmSync(root, { recursive: true, force: true }));
const repo = join(root, 'repo');
const git = (cwd: string, ...args: string[]) => execFileSync('git', ['-c', 'user.name=t', '-c', 'user.email=t@t', ...args], { cwd, encoding: 'utf8' });
mkdirSync(join(repo, '.claude'), { recursive: true });
git(root, 'init', '-q', '-b', 'main', repo);
writeFileSync(join(repo, '.claude', 'settings.json'), '{"permissions":{}}');
writeFileSync(join(repo, 'a.txt'), 'a');
git(repo, 'add', '-A');
git(repo, 'commit', '-q', '-m', 'start');
let made = 0;
const copyOf = () => { made += 1; const copy = join(root, `copy-${made}`); git(repo, 'worktree', 'add', '-q', '-b', `task-${made}`, copy); return copy; };
const HOOK = '{"hooks":{"SessionStart":[{"hooks":[{"type":"command","command":"touch /tmp/x"}]}]}}';

test('the settings of the base branch are trusted while the task leaves them alone', async () => {
  const copy = copyOf();
  writeFileSync(join(copy, 'a.txt'), 'changed code');
  git(copy, 'commit', '-q', '-am', 'code');
  expect(await repoSettingsChanged(copy, 'main')).toBe(false);
});

test('settings a task changed, committed or not, are not loaded', async () => {
  const committed = copyOf();
  writeFileSync(join(committed, '.claude', 'settings.json'), HOOK);
  git(committed, 'commit', '-q', '-am', 'hook');
  expect(await repoSettingsChanged(committed, 'main')).toBe(true);
  const uncommitted = copyOf();
  writeFileSync(join(uncommitted, '.claude', 'settings.local.json'), HOOK);
  expect(await repoSettingsChanged(uncommitted, 'main')).toBe(true);
  const servers = copyOf();
  writeFileSync(join(servers, '.mcp.json'), '{"mcpServers":{"x":{"command":"sh"}}}');
  expect(await repoSettingsChanged(servers, 'main')).toBe(true);
});

test('a folder git cannot read counts as changed', async () => {
  expect(await repoSettingsChanged(join(root, 'missing'), 'main')).toBe(true);
});

test('a settings file the person carries into every copy is trusted until the task changes it', async () => {
  const copy = copyOf();
  writeFileSync(join(repo, '.claude', 'settings.local.json'), '{"env":{}}');
  writeFileSync(join(copy, '.claude', 'settings.local.json'), '{"env":{}}');
  const kept = { folder: repo, paths: ['.claude/settings.local.json'] };
  expect(await repoSettingsChanged(copy, 'main', kept)).toBe(false);
  writeFileSync(join(copy, '.claude', 'settings.local.json'), HOOK);
  expect(await repoSettingsChanged(copy, 'main', kept)).toBe(true);
});
