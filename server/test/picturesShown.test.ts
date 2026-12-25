import { expect, test } from 'bun:test';
import { pictureOfSrc, picturesOfCall } from '../src/tasks/pictures.shared.js';
import { conversationEpics, epicStep, type EpicTask } from '../../web/src/chat/epicSteps.js';

const READ = '/api/files/0b0c4e3a-0000-4000-8000-000000000001.png';
const TASK = 'task-1';
const AT = 1_700_000_000_000;

test('a call that looked at a picture shows the copy kept of it, and a picture the agent wrote in its copy shows from the copy', () => {
  expect(picturesOfCall({ tool: 'Read', input: { file_path: 'renders/heap.png' }, ok: true, images: [READ] }, 'Read renders/heap.png', TASK, AT)).toEqual([{ src: READ, path: 'renders/heap.png' }]);
  expect(picturesOfCall({ tool: 'mcp__browser__take_screenshot', ok: true, images: [READ] }, 'screenshot', TASK, AT)).toEqual([{ src: READ, path: 'mcp__browser__take_screenshot' }]);
  expect(picturesOfCall({ tool: 'Write', input: { file_path: 'art/logo.svg' }, ok: true }, 'Write art/logo.svg', TASK, AT)).toEqual([{ src: `/api/tasks/${TASK}/files/art/logo.svg?v=${AT}`, path: 'art/logo.svg' }]);
});

test('a write that failed, is not done yet, is not a picture or points outside the copy shows nothing', () => {
  for (const [file_path, ok] of [['art/logo.svg', false], ['art/logo.svg', undefined], ['src/app.ts', true], ['/etc/logo.png', true], ['C:/logo.png', true], ['../logo.png', true]] as const) {
    expect(picturesOfCall({ tool: 'Write', input: { file_path }, ...(ok === undefined ? {} : { ok }) }, 'Write', TASK, AT)).toEqual([]);
  }
  expect(picturesOfCall(null, 'Read', TASK, AT)).toEqual([]);
});

test('a picture in an answer shows when it is DuckDock\'s own or a picture of the open task\'s copy, and nothing else becomes one', () => {
  expect(pictureOfSrc(READ, 'heap', '')).toEqual({ src: READ, path: 'heap' });
  expect(pictureOfSrc(`/api/tasks/${TASK}/files/renders/yard%20heap.png?v=12`, 'yard', '')).toEqual({ src: `/api/tasks/${TASK}/files/renders/yard%20heap.png?v=12`, path: 'renders/yard heap.png' });
  expect(pictureOfSrc('./renders/yard.png', 'yard', TASK)).toEqual({ src: `/api/tasks/${TASK}/files/renders/yard.png`, path: 'renders/yard.png' });
  expect(pictureOfSrc('renders/yard.png', 'yard', '')).toBeNull();
  for (const src of ['https://example.com/a.png', '/etc/a.png', '../a.png', 'renders/../../a.png', 'notes.md', 'data:image/png;base64,AAAA', '/api/files/../../duckdock.db']) expect(pictureOfSrc(src, 'x', TASK)).toBeNull();
});

const task = (id: string, more: Partial<EpicTask> = {}): EpicTask => ({ id, status: 'backlog', waiting: null, parent_id: 'epic', archived: null, created: Number(id.replace(/\D/g, '')) || 0, kind: 'task', conversation_id: null, ...more });

test('an epic the conversation asked for shows its checklist while its tasks are under way, each with its state', () => {
  const epic = task('epic', { kind: 'epic', parent_id: null, conversation_id: 'talk' });
  const steps = [task('t1', { status: 'done' }), task('t2', { status: 'running' }), task('t3', { status: 'review' }), task('t4', { status: 'ready' }), task('t5')];
  expect(steps.map(epicStep)).toEqual(['done', 'running', 'waiting', 'ready', 'later']);
  expect(conversationEpics([epic, ...steps], 'talk').map((one) => one.id)).toEqual(['epic']);
  expect(conversationEpics([epic, ...steps], 'another')).toEqual([]);
  expect(conversationEpics([epic, ...steps], null)).toEqual([]);
  const finished = steps.map((one) => ({ ...one, status: 'done' as const }));
  expect(conversationEpics([epic, ...finished], 'talk')).toEqual([]);
  const notStarted = steps.map((one) => ({ ...one, status: 'backlog' as const }));
  expect(conversationEpics([epic, ...notStarted], 'talk')).toEqual([]);
  const askedForATask = task('epic', { kind: 'epic', parent_id: null });
  expect(conversationEpics([askedForATask, ...steps.map((one) => ({ ...one, conversation_id: 'talk' }))], 'talk').map((one) => one.id)).toEqual(['epic']);
});
