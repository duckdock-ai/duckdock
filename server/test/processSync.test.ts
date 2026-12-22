import { afterAll, beforeAll, expect, test } from 'bun:test';
import { readFileSync, rmSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { repository } from './kit/git.js';
import { startInstance, type Instance } from './kit/instance.js';

const TEST_WITHIN_MS = 90_000;
const FILE = '.duckdock/process.yaml';
const idShape = z.object({ id: z.string() });
const statusShape = z.object({ kept: z.boolean(), same: z.boolean(), file_changed: z.boolean(), settings_changed: z.boolean(), settings_by: z.object({ name: z.string(), command: z.string() }).nullable() });

let dock: Instance;
let repo: string;

beforeAll(async () => { dock = await startInstance(); repo = repository({ 'README.md': 'x\n' }); }, TEST_WITHIN_MS);
afterAll(async () => { await dock.stop(); rmSync(repo, { recursive: true, force: true }); });

const fileText = () => readFileSync(join(repo, FILE), 'utf8');

test('the settings and the process file stay one source: a settings change reaches the file, and a file change waits to be taken instead of being overwritten', async () => {
  const projectId = (await dock.call('project.create', { repo_path: repo, name: 'One source' }, idShape)).id;
  expect((await dock.call('process_file.status', { project_id: projectId }, statusShape)).kept).toBe(false);
  await dock.call('process_file.write', { project_id: projectId }, z.unknown());
  expect(await dock.call('process_file.status', { project_id: projectId }, statusShape)).toMatchObject({ kept: true, same: true });

  await dock.call('project.update', { id: projectId, check_command: 'bun test --bail' }, z.unknown());
  expect(fileText()).toContain('bun test --bail');
  expect(await dock.call('process_file.status', { project_id: projectId }, statusShape)).toMatchObject({ same: true });

  writeFileSync(join(repo, FILE), fileText().replace('bun test --bail', 'make check'));
  const changed = await dock.call('process_file.status', { project_id: projectId }, statusShape);
  expect(changed).toMatchObject({ same: false, file_changed: true, settings_changed: false });

  await dock.call('project.update', { id: projectId, slots: 4 }, z.unknown());
  expect(fileText()).toContain('make check');
  const both = await dock.call('process_file.status', { project_id: projectId }, statusShape);
  expect(both).toMatchObject({ same: false, file_changed: true, settings_changed: true });
  expect(both.settings_by?.command).toBe('project.update');

  await dock.call('process_file.import', { project_id: projectId, folder: repo }, z.unknown());
  expect(await dock.call('process_file.status', { project_id: projectId }, statusShape)).toMatchObject({ same: true });
}, TEST_WITHIN_MS);
