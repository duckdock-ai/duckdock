import { expect, test } from 'bun:test';
import { createProject, createTask, currentConversation } from '../src/db.js';
import { signedBy } from '../src/people/people.ee.js';
import '../src/hosting/catchUp.js';
import { draftConfirmed, draftDiscard, propose } from '../src/chat/drafts.js';
import { plainTool, type Desk } from '../src/chat/leadDesk.js';
import { commandNamed, run } from '../src/platform/command.js';
import { onAnnounced } from '../src/platform/bus.js';
import type { Draft } from '../src/platform/draft.shared.js';
import { scratch } from './kit/temp.js';

const project = createProject({ name: 'Todo', repo_path: scratch('draft-names'), base_branch: 'main', slots: 1 });
const conversationId = currentConversation(project.id, signedBy()).id;
const desk: Desk = { project, turn: { text: '', images: [], asked: true }, signal: new AbortController().signal, lead: { kind: 'lead', projectId: project.id, conversationId, mode: 'ask', confirmed: draftConfirmed }, tool: plainTool };
const SHORT_ID = 8;

test('a draft names a task by its title where the lead wrote its id', async () => {
  const old = createTask({ project_id: project.id, title: 'Todo app: add, complete, delete' });
  const short = old.id.slice(0, SHORT_ID);
  const command = commandNamed('task.drop');
  if (!command) throw new Error('task.drop is not registered');
  const shown: Draft[] = [];
  const stop = onAnnounced({ draft: (event) => { if (event.draft) shown.push(event.draft); } });
  const answer = propose(desk, `A plan in five steps. The first big task, ${short}, is dropped; ${old.id} stays in the history.`, [{ command, input: { id: old.id }, title: `Drop the old big task ${short}` }]);
  stop();
  const draft = shown[0];
  if (!draft) throw new Error('no draft was shown');
  expect(draft.summary).toBe(`A plan in five steps. The first big task, "${old.title}", is dropped; "${old.title}" stays in the history.`);
  expect(draft.items[0]?.title).toBe(`Drop the old big task "${old.title}"`);
  run(draftDiscard, { project_id: project.id, id: draft.id }, { kind: 'operator' });
  await answer;
});

test('hex words that are no task of the project stay as written', async () => {
  const command = commandNamed('task.drop');
  if (!command) throw new Error('task.drop is not registered');
  const shown: Draft[] = [];
  const stop = onAnnounced({ draft: (event) => { if (event.draft) shown.push(event.draft); } });
  const answer = propose(desk, 'Pin the commit deadbeef12 and the colour abcdef12.', [{ command, input: { id: 'x' }, title: 'Drop it' }]);
  stop();
  const draft = shown[0];
  if (!draft) throw new Error('no draft was shown');
  expect(draft.summary).toBe('Pin the commit deadbeef12 and the colour abcdef12.');
  run(draftDiscard, { project_id: project.id, id: draft.id }, { kind: 'operator' });
  await answer;
});
