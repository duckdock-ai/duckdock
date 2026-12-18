import { afterAll, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { startersOf } from '../src/projects/repository.js';

const made: string[] = [];
const run = (cwd: string, ...args: string[]) => spawnSync('git', args, { cwd, encoding: 'utf8' });
function repo(files: Record<string, string>, subject = ''): string {
  const dir = mkdtempSync(join(tmpdir(), 'duckdock-starters-'));
  made.push(dir);
  run(dir, 'init', '-q', '-b', 'main');
  for (const [path, body] of Object.entries(files)) {
    mkdirSync(join(dir, path, '..'), { recursive: true });
    writeFileSync(join(dir, path), body);
  }
  if (subject) {
    run(dir, 'add', '-A');
    run(dir, '-c', 'user.name=Test', '-c', 'user.email=test@example.com', 'commit', '-qm', subject);
  }
  return dir;
}
afterAll(() => { for (const dir of made) rmSync(dir, { recursive: true, force: true }); });

test('an empty repository asks only to plan the first version', async () => {
  expect(await startersOf(repo({}))).toEqual([{ kind: 'plan', detail: '' }]);
});

test('the first asks name what the repository has: its check command, its folders and its last commit', async () => {
  const dir = repo({ 'package.json': JSON.stringify({ scripts: { test: 'bun test' } }), 'bun.lock': '', 'src/total.ts': 'export {};', 'docs/a.md': '# A' }, 'Keep the cart for 30 days');
  expect(await startersOf(dir)).toEqual([
    { kind: 'agents', detail: '' },
    { kind: 'tests', detail: 'bun run test' },
    { kind: 'explain', detail: 'docs, src' },
    { kind: 'commit', detail: 'Keep the cart for 30 days' },
  ]);
});

test('a repository with its rules, a README and CI is not asked for them again', async () => {
  const dir = repo({ 'AGENTS.md': '# Rules', 'README.md': '# Shop', '.github/workflows/check.yml': 'on: push', 'Makefile': 'test:\n\techo ok\n' }, 'Start');
  const kinds = (await startersOf(dir)).map((ask) => ask.kind);
  expect(kinds).toEqual(['tests', 'explain', 'commit']);
});

test('a repository without CI is offered a workflow that runs its check, and one without a README a README', async () => {
  const dir = repo({ 'AGENTS.md': '# Rules', 'Cargo.toml': '[package]', 'src/main.rs': 'fn main() {}' });
  expect(await startersOf(dir)).toEqual([
    { kind: 'tests', detail: 'cargo test' },
    { kind: 'explain', detail: 'src' },
    { kind: 'ci', detail: 'cargo test' },
    { kind: 'readme', detail: '' },
  ]);
});
