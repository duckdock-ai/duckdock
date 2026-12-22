import { expect, test } from 'bun:test';
import { scopeOf } from '../src/agents/adapters/duckdock/scope.js';
import { memoryStore } from '../src/agents/adapters/duckdock/sessionStore.js';
import { startedAt } from '../src/platform/processStarted.js';
import { liveShells, reapShells, shellLog, START_TOLERANCE_MS } from '../src/agents/adapters/duckdock/shellReaper.js';
import { shellTools, type ShellPlace } from '../src/agents/adapters/duckdock/shellTool.js';
import { startProcess, stopProcess } from './kit/process.js';
import { scratch } from './kit/temp.js';
import { untilIdle } from './kit/wait.js';

const SHORT_WAIT_MS = 300;
const groupAlive = (pid: number): boolean => { try { process.kill(-pid, 0); return true; } catch { return false; } };

function placeWith(log: ShellPlace['processes']): ShellPlace {
  const work = scratch('reap');
  return { scope: scopeOf(work, [], scratch('scratch')), env: { PATH: process.env.PATH ?? '' }, isolation: null, proxy: null, processes: log };
}

test('a shell left running by a server that died is killed before its session resumes, and a normal end clears the record', async () => {
  const store = memoryStore();
  const session = store.create('t', 'sys');
  const log = shellLog(store);
  log.bind(session);
  const tool = shellTools(placeWith(log)).tools[0];
  if (!tool) throw new Error('Bash');
  await tool.run(tool.input.parse({ command: 'sleep 30 & sleep 30; wait', yield_after: SHORT_WAIT_MS }), new AbortController().signal);
  const [left] = liveShells(store.read(session) ?? []);
  expect(left && groupAlive(left.pid)).toBe(true);
  expect(Math.abs((startedAt(left?.pid ?? 0) ?? 0) - (left?.started ?? 0))).toBeLessThan(START_TOLERANCE_MS);
  reapShells(store, session);
  await untilIdle(() => !!left && groupAlive(left.pid), 'the reaped shell to end').catch(() => true);
  expect(left && groupAlive(left.pid)).toBe(false);
  expect(liveShells(store.read(session) ?? [])).toEqual([]);

  const stranger = startProcess(['sleep', '30'], { detached: true });
  store.append(session, { kind: 'shell', pid: stranger.pid, started: Date.now() - START_TOLERANCE_MS * 10, live: true });
  reapShells(store, session);
  expect(groupAlive(stranger.pid)).toBe(true);
  await stopProcess(stranger);

  const ending = shellLog(store);
  ending.bind(session);
  const shell = shellTools(placeWith(ending));
  const again = shell.tools[0];
  if (!again) throw new Error('Bash');
  await again.run(again.input.parse({ command: 'sleep 30', yield_after: SHORT_WAIT_MS }), new AbortController().signal);
  expect(liveShells(store.read(session) ?? [])).toHaveLength(1);
  shell.close();
  ending.endAll();
  expect(liveShells(store.read(session) ?? [])).toEqual([]);
});
