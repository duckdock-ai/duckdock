import { afterAll, describe, expect, test } from 'bun:test';
import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, mkdtempSync, realpathSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { folderConfinement } from '../src/flows/confinement.js';
import { runCheck } from '../src/flows/stepPolicy.js';
import { sandboxReady } from '../src/agents/adapters/duckdock/sandbox.js';
import { createProject, getProject, updateProject } from '../src/db.js';

const SANDBOX_TEST_MS = 60_000;
const base = realpathSync(mkdtempSync(join(tmpdir(), 'duckdock-check-')));
afterAll(() => rmSync(base, { recursive: true, force: true }));
const repo = join(base, 'repo');
const outside = join(base, 'outside');
mkdirSync(repo, { recursive: true });
execFileSync('git', ['init', '-q', '-b', 'main'], { cwd: repo });
process.env.FAKE_DEPLOY_TOKEN = 'deploy-token-value';
const created = createProject({ name: 'Checks', repo_path: repo, base_branch: 'main', slots: 1 });
const project = () => getProject(created.id) ?? created;

test('a project with isolation off runs its checks on the host as before', () => {
  updateProject(created.id, { isolation: 'off' });
  expect(folderConfinement(project(), repo, null)).toBeNull();
  updateProject(created.id, { isolation: 'on' });
  expect(folderConfinement(project(), repo, null)).not.toBeNull();
});

describe.skipIf(!sandboxReady())('a check in an isolated project', () => {
  test('runs the code of the task in the sandbox, without the secrets of the server', async () => {
    const result = await runCheck(`touch ${outside}; echo "token=$FAKE_DEPLOY_TOKEN"; echo ok > made.txt`, repo, folderConfinement(project(), repo, null));
    expect(result.output).toContain('token=');
    expect(result.output).not.toContain('deploy-token-value');
    expect(existsSync(outside)).toBe(false);
    expect(existsSync(join(repo, 'made.txt'))).toBe(true);
  }, SANDBOX_TEST_MS);
});
