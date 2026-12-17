import { signedBy } from '../src/people/people.ee.js';
import { expect, test } from 'bun:test';
import { writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { admitInput, changeInputs, createProject, currentConversation, queuedInputs } from '../src/db.js';
import { run } from '../src/platform/command.js';
import { chatQueue } from '../src/chat/chat.js';
import { chatImagesDir } from '../src/chat/chatTurn.js';
import { chatSendNow, chatUnqueue } from '../src/chat/chatCommands.js';

const project = createProject({ name: 'Queue', repo_path: '/nowhere', base_branch: 'main', slots: 1 });
const picture = { type: 'image/png', data: 'iVBORw0KGgo=' };
const operator = { kind: 'operator' } as const;
function queued(id: string, text: string, images = [picture]) {
  const names = images.map(() => `${id}.png`);
  for (const name of names) writeFileSync(join(chatImagesDir(), name), Buffer.from(picture.data, 'base64'));
  admitInput({ id, project_id: project.id, conversation_id: currentConversation(project.id, signedBy()).id, request_id: id, sender: '', digest: id, payload: JSON.stringify({ text, names, asked: true }) }, null);
}

test('a message taken back from the queue comes back with its text and its pictures', () => {
  queued('first', 'Look at this');
  expect(run(chatUnqueue, { project_id: project.id, id: 'first' }, operator)).toEqual({ text: 'Look at this', images: [picture] });
  expect(chatQueue(currentConversation(project.id, signedBy()).id)).toEqual([]);
});

test('sending a queued message now puts it first, so it is the next thing the lead agent reads', () => {
  queued('older', 'Then this', []);
  queued('urgent', 'Stop, wrong file', []);
  run(chatSendNow, { project_id: project.id, id: 'urgent' }, operator);
  expect(chatQueue(currentConversation(project.id, signedBy()).id).map((q) => q.text)).toEqual(['Stop, wrong file', 'Then this']);
  expect(() => run(chatSendNow, { project_id: project.id, id: 'gone' }, operator)).toThrow();
  changeInputs(queuedInputs(currentConversation(project.id, signedBy()).id).map((row) => row.id), { status: 'dropped' });
});
