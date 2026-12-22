import './kit/core.js';
import { signedBy } from '../src/people/people.ee.js';
import { afterAll, expect, test } from 'bun:test';
import { mkdtempSync, rmSync, writeFileSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { git, repository } from './kit/git.js';
import '../src/flows/dispatcher.js';
import { createProject, currentConversation, getTask, listAgents, listChat, setTask, taskThreadOf } from '../src/db.js';
import { taskDetails } from '../src/chat/leadDesk.js';
import { echoDecision, onNudge } from '../src/people/attention.js';
import { run } from '../src/platform/command.js';
import { present } from '../src/platform/present.shared.js';
import { taskCreate } from '../src/tasks/taskCommands.js';
import { propose } from '../src/tasks/decisions.js';

const repo = repository({ 'README.md': 'x\n' });
const copies = mkdtempSync(join(tmpdir(), 'duckdock-copies-'));
afterAll(() => { rmSync(repo, { recursive: true, force: true }); rmSync(copies, { recursive: true, force: true }); });
const project = createProject({ name: 'Decisions', repo_path: repo, base_branch: 'main', slots: 1 });
const named = (name: string) => listAgents().find((a) => a.name === name)?.id ?? '';
const waitingAt = (agent: string) => {
  const task = run(taskCreate, { project_id: project.id, title: `Work of ${agent}`, agent_id: named(agent) }, { kind: 'operator' });
  setTask(task.id, { status: 'review', stage_id: '$human' }, false);
  return task.id;
};
const offer = (taskId: string, action: string) => propose(project.id, currentConversation(project.id, signedBy()).id, { task_id: taskId, summary: 'The work is ready.', options: [{ label: 'Go', action }] });
const copyOf = (taskId: string, change: boolean) => {
  const branch = `duckdock/${taskId}`;
  const worktree = join(copies, taskId);
  git(repo, 'worktree', 'add', '-q', '-b', branch, worktree);
  if (change) { writeFileSync(join(worktree, 'made.txt'), 'made\n'); git(worktree, 'add', '-A'); git(worktree, '-c', 'user.name=Test', '-c', 'user.email=test@example.invalid', 'commit', '-qm', 'Made'); }
  setTask(taskId, { branch, worktree }, false);
  return taskId;
};

test('the lead agent offers Apply changes only when accepting merges a change, and Accept result otherwise', async () => {
  const research = waitingAt('Researcher');
  await expect(offer(research, 'apply')).rejects.toThrow('nothing to merge');
  await expect(offer(research, 'accept')).resolves.toBeDefined();
  const noCopy = waitingAt('Coder');
  await expect(offer(noCopy, 'apply')).rejects.toThrow('nothing to merge');
  await expect(offer(noCopy, 'accept')).resolves.toBeDefined();
  const empty = copyOf(waitingAt('Coder'), false);
  await expect(offer(empty, 'apply')).rejects.toThrow('nothing to merge');
  const changed = copyOf(waitingAt('Coder'), true);
  await expect(offer(changed, 'accept')).rejects.toThrow('merges its changes');
  await expect(offer(changed, 'apply')).resolves.toBeDefined();
});

test('a decision leaves one plain line in the chat, and wakes the lead agent only for a step it planned', () => {
  const nudged: string[] = [];
  onNudge((_, text) => { nudged.push(text); });
  const plain = waitingAt('Researcher');
  setTask(plain, { conversation_id: currentConversation(project.id, signedBy()).id }, false);
  echoDecision(present(getTask(plain), 'task'), 'Accepted: plain.', true);
  expect(nudged).toEqual([]);
  const planned = waitingAt('Researcher');
  setTask(planned, { conversation_id: currentConversation(project.id, signedBy()).id, follow_up: 'propose the agents from the note' }, false);
  echoDecision(present(getTask(planned), 'task'), 'Accepted: planned.', true);
  expect(nudged).toHaveLength(1);
  expect(nudged[0]).toContain('propose the agents from the note');
  expect(listChat(currentConversation(project.id, signedBy()).id).filter((line) => line.role === 'system')).toEqual([]);
  const threadOf = (taskId: string) => listChat(taskThreadOf(taskId, signedBy())?.id ?? '').filter((line) => line.role === 'system').map((line) => line.text);
  expect(threadOf(plain)).toEqual(['Accepted: plain.']);
  expect(threadOf(planned)).toEqual(['Accepted: planned.']);
});

test('the line of a decision stays in the thread of the task, and the lead reads it in task_details', () => {
  const returned = waitingAt('Researcher');
  const main = currentConversation(project.id, signedBy());
  setTask(returned, { conversation_id: main.id }, false);
  echoDecision(present(getTask(returned), 'task'), 'Returned to Researcher with your note: "shorter".', false);
  expect(listChat(main.id).map((line) => line.text)).not.toContain('Returned to Researcher with your note: "shorter".');
  expect(taskDetails(present(getTask(returned), 'task'), 5, signedBy()).thread).toEqual(['[DuckDock] Returned to Researcher with your note: "shorter".']);
});
