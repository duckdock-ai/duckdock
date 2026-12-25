import { expect, test } from 'bun:test';
import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { artifactsDir, browserWrote, collectScreenshots, listArtifacts } from '../src/flows/browser.js';
import { taskChanges } from '../src/platform/git.js';
import { git, repository } from './kit/git.js';
import { scratch } from './kit/temp.js';

const PNG = Buffer.from('iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAYAAAAfFcSJAAAADUlEQVR42mP8z8BQDwAEhQGAhKmMIQAAAABJRU5ErkJggg==', 'base64');
const TASK = 'browser-run';

test('a picture the agent made stays in its working copy and in what is merged, and the browser\'s own screenshot is still kept', async () => {
  const repo = repository({ 'README.md': '# Yard\n' });
  const copy = join(scratch('browser-copy'), 'copy');
  git(repo, 'worktree', 'add', '-q', '-b', 'duckdock/yard', copy);
  mkdirSync(join(copy, 'renders'), { recursive: true });
  writeFileSync(join(copy, 'renders', 'a.png'), PNG);
  writeFileSync(join(copy, 'page.png'), PNG);
  mkdirSync(join(copy, 'shots'), { recursive: true });
  writeFileSync(join(copy, 'shots', 'full.png'), PNG);
  const wrote = [
    browserWrote('mcp__playwright__browser_take_screenshot', { filename: 'page.png' }, copy),
    browserWrote('mcp__playwright__browser_take_screenshot', { filename: join(copy, 'shots', 'full.png') }, copy),
    browserWrote('mcp__playwright__browser_take_screenshot', { filename: 'never-saved.png' }, copy),
    browserWrote('mcp__playwright__browser_take_screenshot', { filename: '/elsewhere/page.png' }, copy),
    browserWrote('mcp__playwright__browser_take_screenshot', { filename: '../outside.png' }, copy),
    browserWrote('mcp__playwright__browser_take_screenshot', {}, copy),
    browserWrote('Write', { file_path: join(copy, 'renders', 'a.png') }, copy),
  ].filter((one) => one !== null);
  expect(wrote).toEqual(['page.png', join('shots', 'full.png'), 'never-saved.png']);

  collectScreenshots(TASK, copy, wrote);

  expect(existsSync(join(copy, 'renders', 'a.png'))).toBe(true);
  expect(existsSync(join(copy, 'page.png'))).toBe(false);
  expect(existsSync(join(copy, 'shots', 'full.png'))).toBe(false);
  expect(listArtifacts(TASK).map((one) => one.name).sort()).toEqual(['full.png', 'page.png']);
  expect(existsSync(join(artifactsDir(TASK), 'page.png'))).toBe(true);
  const changed = (await taskChanges({ id: 'yard', repo_path: repo, base_branch: 'main' }, { id: TASK, title: 'Render the yard', branch: 'duckdock/yard', delivered: '', worktree: copy }))?.map((change) => change.path);
  expect(changed).toEqual(['renders/a.png']);
});
