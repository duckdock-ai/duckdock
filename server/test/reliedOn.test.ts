import { expect, test } from 'bun:test';
import { pagesRead } from '../src/chat/reliedOn.shared.js';

const call = (text: string, ok: boolean | null) => ({ text, outcome: ok === null ? '' : JSON.stringify({ ok, ms: 5, output: '' }) });
const pages = [{ id: 'p1', title: 'Checkout decisions' }, { id: 'p2', title: 'Cart rules' }];

test('Relied on names the knowledge pages a turn read with success, once each, and nothing else', () => {
  const lines = [call('memory_search {"query":"cart"}', true), call('memory_read {"id":"p2"}', true), call('memory_read {"id":"p2"}', true), call('memory_read {"id":"p1"}', false), call('memory_read {"id":"task-9"}', true), call('Read {"file_path":"a.ts"}', true)];
  expect(pagesRead(lines, pages)).toEqual([{ id: 'p2', title: 'Cart rules' }]);
  expect(pagesRead([call('memory_search {"query":"x"}', true)], pages)).toEqual([]);
});
