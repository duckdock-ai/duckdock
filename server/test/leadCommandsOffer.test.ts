import { afterAll, expect, test } from 'bun:test';
import { mkdirSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { commandsLine } from '../src/chat/leadProjects.js';
import { scratch } from './kit/temp.js';

const base = scratch('lead-commands');
afterAll(() => rmSync(base, { recursive: true, force: true }));
function repoWith(name: string, lock: string): string {
  const folder = join(base, name);
  mkdirSync(folder, { recursive: true });
  writeFileSync(join(folder, 'package.json'), JSON.stringify({ scripts: { test: 'vitest run' } }));
  writeFileSync(join(folder, lock), '');
  return folder;
}
const unset = { prepare_command: '', check_command: '' };

test('a project without prepare and check commands has the lead offer the ones its package manager uses', () => {
  const npm = commandsLine({ repo_path: repoWith('npm', 'package-lock.json'), ...unset });
  expect(npm).toContain('`npm ci`');
  expect(npm).toContain('`npm run test`');
  expect(npm).not.toContain('bun');
  const pnpm = commandsLine({ repo_path: repoWith('pnpm', 'pnpm-lock.yaml'), ...unset });
  expect(pnpm).toContain('`pnpm install --frozen-lockfile`');
  expect(pnpm).toContain('`pnpm test`');
});

test('the lead offers only what is missing, and nothing once both are set or nothing is found', () => {
  const folder = repoWith('half', 'package-lock.json');
  const onlyCheck = commandsLine({ repo_path: folder, prepare_command: 'npm ci', check_command: '' });
  expect(onlyCheck).toContain('`npm run test`');
  expect(onlyCheck).not.toContain('`npm ci`');
  expect(commandsLine({ repo_path: folder, prepare_command: 'npm ci', check_command: 'npm test' })).toBe('');
  const empty = join(base, 'empty');
  mkdirSync(empty, { recursive: true });
  expect(commandsLine({ repo_path: empty, ...unset })).toBe('');
});
