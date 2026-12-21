import { expect, test } from 'bun:test';
import { filesWritten } from '../src/chat/outputs.shared.js';

const tool = (name: string, input: Record<string, unknown>) => ({ kind: 'tool', detail: JSON.stringify({ tool: name, input }) });

test('the files a task wrote come from its tool calls, once each, and reads do not count', () => {
  const events = [
    tool('Read', { file_path: 'src/cart.ts' }),
    tool('Write', { file_path: 'docs/research/carts.md', content: '# Carts' }),
    tool('Edit', { file_path: 'src/cart.ts', old_string: 'a', new_string: 'b' }),
    tool('Write', { file_path: 'docs/research/carts.md', content: '# Carts, again' }),
    { kind: 'agent', detail: null },
  ];
  expect(filesWritten(events)).toEqual(['docs/research/carts.md', 'src/cart.ts']);
});
