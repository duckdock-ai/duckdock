import { afterAll, expect, test } from 'bun:test';
import { spawnSync } from 'node:child_process';
import { mkdirSync, mkdtempSync, realpathSync, rmSync, statSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { confined, sandboxReady } from '../src/agents/adapters/duckdock/sandbox.js';
import { guard, isolationOf, runTemp } from '../src/flows/policy.js';
import { tempBrief } from '../src/flows/agentLimits.js';

const PRIVATE = 0o700;
const MODE_BITS = 0o777;
const base = realpathSync(mkdtempSync(join(tmpdir(), 'duckdock-run-temp-')));
const other = realpathSync(mkdtempSync(join(tmpdir(), 'duckdock-run-')));
afterAll(() => { rmSync(base, { recursive: true, force: true }); rmSync(other, { recursive: true, force: true }); });
const user = join(base, 'user');
const data = join(base, 'data');
const work = join(base, 'work');
const scratch = join(base, 'scratch');
const token = join(user, '.cargo', 'credentials.toml');
const registry = join(user, '.cargo', 'registry', 'index.txt');
for (const file of [token, registry, join(other, 'output.txt')]) { mkdirSync(join(file, '..'), { recursive: true }); writeFileSync(file, 'secret'); }
mkdirSync(work, { recursive: true });
spawnSync('git', ['init', '-q', work]);

const env = runTemp(scratch);
const isolation = isolationOf({ worktree: work, repo: work, home: data, scratch: env.TMPDIR ?? scratch, readOnly: false, user, runtime: [], branch: null, local: { any: false, ports: [], never: [], sockets: [] } });
const inSandbox = (command: string) => {
  const how = confined(command, isolation, 'local');
  return spawnSync(how.file, how.args, { cwd: work, encoding: 'utf8', env: { PATH: process.env.PATH ?? '', HOME: user, ...env } });
};
const at = { cwd: work, readOnly: false, hosts: null, unreadable: isolation.denyRead, ...(isolation.shut ? { shut: isolation.shut } : {}) };

test('a run gets a temp folder of its own that only its user can open', () => {
  for (const name of ['TMPDIR', 'TMP', 'TEMP', 'CLAUDE_CODE_TMPDIR']) expect(env[name]).toBe(realpathSync(scratch));
  expect(statSync(scratch).mode & MODE_BITS).toBe(PRIVATE);
});

test.if(sandboxReady())('a sandboxed command cannot read another run\'s scratch in the shared temp folder, and uses its own', () => {
  expect(inSandbox(`cat ${join(other, 'output.txt')}`).status).not.toBe(0);
  expect(inSandbox('printf made > "$TMPDIR/own.txt" && cat "$TMPDIR/own.txt"').stdout).toBe('made');
});

test.if(sandboxReady())('the temporary files the sandbox note names are made in the run\'s own folder, and another run\'s stay closed', () => {
  const made = inSandbox('f=$(mktemp -p "$TMPDIR") && d=$(mktemp -d -p "$TMPDIR") && g=$(mktemp "$TMPDIR/name.XXXXXX") && printf ok > "$f" && cat "$f" && echo && echo "$f" && echo "$d" && echo "$g"');
  const [said, ...paths] = made.stdout.trim().split('\n');
  expect(said).toBe('ok');
  for (const path of paths) expect(path.startsWith(`${env.TMPDIR}/`)).toBe(true);
  expect(inSandbox(`cat ${join(other, 'output.txt')}`).status).not.toBe(0);
});

test('an agent in a sandbox is told how to make temporary files there, and only then', () => {
  expect(tempBrief(true)).toContain('mktemp -p "$TMPDIR"');
  expect(tempBrief(true)).toContain('"$TMPDIR/name.XXXXXX"');
  expect(tempBrief(false)).toBe('');
});

test.if(sandboxReady())('the cargo token is closed while the rest of the cargo folder stays readable', () => {
  expect(inSandbox(`cat ${token}`).status).not.toBe(0);
  expect(inSandbox(`cat ${registry}`).stdout).toBe('secret');
});

test('the file tools of a run refuse another run\'s scratch, even one made after the run started', () => {
  const later = mkdtempSync(join(tmpdir(), 'duckdock-run-'));
  try {
    writeFileSync(join(later, 'output.txt'), 'later');
    expect(guard(at, 'Read', { file_path: join(other, 'output.txt') }).allow).toBe(false);
    expect(guard(at, 'Read', { file_path: join(later, 'output.txt') }).allow).toBe(false);
    expect(guard(at, 'Grep', { pattern: 'x', path: tmpdir() }).allow).toBe(false);
    expect(guard(at, 'Read', { file_path: token }).allow).toBe(false);
    expect(guard(at, 'Read', { file_path: join(work, 'a.txt') }).allow).toBe(true);
  } finally { rmSync(later, { recursive: true, force: true }); }
});
