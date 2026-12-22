import { afterAll, expect, test } from 'bun:test';
import { rmSync } from 'node:fs';
import { createProject, getProcess } from '../src/db.js';
import { endAllProcesses, startProcess } from '../src/processes/processes.js';
import { groupAlive } from '../src/processes/processIdentity.js';
import { scratch } from './kit/temp.js';

const SETTLES_TWICE_MS = 15_000;
const folder = scratch('processes-at-stop');
afterAll(() => rmSync(folder, { recursive: true, force: true }));
const project = createProject({ name: 'Stop', repo_path: folder, base_branch: 'main', slots: 1 });
const started = async (name: string, command: string) => (await startProcess({ projectId: project.id, taskId: null, name, command, cwd: folder, timeoutMs: null, quietMs: null })).process;

test.skipIf(process.platform === 'win32')('when DuckDock stops, every process it started ends with its children, even one that ignores the polite stop', async () => {
  const server = await started('dev', 'sleep 300 & sleep 300');
  const stubborn = await started('stubborn', "trap '' TERM; sleep 300 & sleep 300");
  expect(groupAlive(server.pgid ?? 0)).toBe(true);
  expect(groupAlive(stubborn.pgid ?? 0)).toBe(true);
  await endAllProcesses();
  expect(groupAlive(server.pgid ?? 0)).toBe(false);
  expect(groupAlive(stubborn.pgid ?? 0)).toBe(false);
  expect(getProcess(server.id)?.state).toBe('ended');
  expect(getProcess(stubborn.id)?.state).toBe('ended');
}, SETTLES_TWICE_MS);
