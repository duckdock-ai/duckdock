import { expect, test } from 'bun:test';
import { createProject } from '../src/db.js';
import { run } from '../src/platform/command.js';
import { chatQueue, waiting } from '../src/chat/chat.js';
import { chatSendNow, chatUnqueue } from '../src/chat/chatCommands.js';

const project = createProject({ name: 'Queue', repo_path: '/nowhere', base_branch: 'main', slots: 1 });
const picture = { type: 'image/png', data: 'iVBORw0KGgo=' };
const operator = { kind: 'operator' } as const;
const queued = (id: string, text: string, images = [picture]) => ({ id, text, images, names: images.map(() => `${id}.png`), asked: true });

test('a message taken back from the queue comes back with its text and its pictures', () => {
  waiting.set(project.id, [queued('first', 'Look at this')]);
  expect(run(chatUnqueue, { project_id: project.id, id: 'first' }, operator)).toEqual({ text: 'Look at this', images: [picture] });
  expect(chatQueue(project.id)).toEqual([]);
});

test('sending a queued message now puts it first, so it is the next thing the lead agent reads', () => {
  waiting.set(project.id, [queued('older', 'Then this', []), queued('urgent', 'Stop, wrong file', [])]);
  run(chatSendNow, { project_id: project.id, id: 'urgent' }, operator);
  expect(chatQueue(project.id).map((q) => q.text)).toEqual(['Stop, wrong file', 'Then this']);
  expect(() => run(chatSendNow, { project_id: project.id, id: 'gone' }, operator)).toThrow();
  waiting.delete(project.id);
});
