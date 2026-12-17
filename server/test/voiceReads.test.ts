import { expect, test } from 'bun:test';
import { spokenReply } from '../../web/src/chat/spokenReply.js';

const line = (role: string, conversation: string, text: string) => ({ id: 1, project_id: 'project', conversation_id: conversation, ts: 0, role, text, images: '', outcome: '' });

test('voice reads only the lead\'s replies in the open conversation, not those of other visible conversations', () => {
  expect(spokenReply({ type: 'chat', message: line('agent', 'open', 'Done.') }, 'open')).toBe('Done.');
  expect(spokenReply({ type: 'chat', message: line('agent', 'task-thread', 'Somebody else\'s thread.') }, 'open')).toBeNull();
  expect(spokenReply({ type: 'chat', message: line('user', 'open', 'My own words.') }, 'open')).toBeNull();
  expect(spokenReply({ type: 'chat', message: line('agent', 'open', 'Not yet loaded.') }, '')).toBeNull();
  expect(spokenReply({ type: 'chat_busy' }, 'open')).toBeNull();
});
