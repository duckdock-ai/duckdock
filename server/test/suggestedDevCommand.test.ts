import { expect, test } from 'bun:test';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { suggestedCommands } from '../src/projects/repository.js';
import { scratch } from './kit/temp.js';

function folder(files: Record<string, string>): string {
  const dir = scratch('dev-command');
  for (const [path, body] of Object.entries(files)) writeFileSync(join(dir, path), body);
  return dir;
}
const scripts = (named: Record<string, string>) => JSON.stringify({ scripts: named });

test('the command that starts the app is suggested in the project\'s own package manager', () => {
  expect(suggestedCommands(folder({ 'package.json': scripts({ dev: 'vite' }), 'package-lock.json': '{}' }))?.dev).toBe('npm run dev');
  expect(suggestedCommands(folder({ 'package.json': scripts({ dev: 'vite' }) }))?.dev).toBe('npm run dev');
  expect(suggestedCommands(folder({ 'package.json': scripts({ dev: 'vite' }), 'bun.lock': '' }))?.dev).toBe('bun run dev');
  expect(suggestedCommands(folder({ 'package.json': scripts({ dev: 'vite' }), 'pnpm-lock.yaml': '' }))?.dev).toBe('pnpm dev');
  expect(suggestedCommands(folder({ 'package.json': scripts({ start: 'node server.js' }), 'yarn.lock': '' }))?.dev).toBe('yarn start');
  expect(suggestedCommands(folder({ 'package.json': scripts({ test: 'vitest' }) }))?.dev).toBe('');
});
