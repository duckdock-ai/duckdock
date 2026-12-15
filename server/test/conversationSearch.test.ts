import { expect, test } from 'bun:test';
import { conversationsFor } from '../../web/src/chat/conversationSearch.js';

const all = [{ id: '1', title: 'Login redirect bug' }, { id: '2', title: 'Release notes' }, { id: '3', title: 'Search index' }];

test('a title match shows at once, before the server answers', () => {
  expect(conversationsFor(all, null, 'REDIRECT login').map((one) => one.id)).toEqual(['1']);
  expect(conversationsFor(all, { query: 'rel', list: [] }, 'redirect').map((one) => one.id)).toEqual(['1']);
});

test('the server answer for the same query replaces it, with matches inside the messages', () => {
  expect(conversationsFor(all, { query: 'redirect', list: [all[0], all[2]].flatMap((one) => (one ? [one] : [])) }, 'redirect').map((one) => one.id)).toEqual(['1', '3']);
  expect(conversationsFor(all, null, '  ')).toEqual(all);
});
