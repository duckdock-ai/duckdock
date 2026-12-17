import { expect, test } from 'bun:test';
import { attachedNamed, attachedText, imagesNamed, saveImages } from '../src/chat/chatTurn.js';

const base64 = (text: string) => Buffer.from(text).toString('base64');

test('a text file goes to the agent by name with its text, comes back whole, and a binary that is not a picture is refused', () => {
  const kept = saveImages([{ type: 'text/csv', name: 'orders 2026.csv', data: base64('id,total\n1,42\n') }]);
  expect(kept.images).toEqual([]);
  expect(imagesNamed(kept.names)).toEqual([]);
  const [said] = attachedText(kept.names);
  expect(said).toContain('orders_2026.csv');
  expect(said).toContain('id,total\n1,42');
  expect(attachedNamed(kept.names)).toEqual([{ type: 'text/plain', data: base64('id,total\n1,42\n'), name: 'orders_2026.csv' }]);
  expect(() => saveImages([{ type: 'application/pdf', name: 'spec.pdf', data: Buffer.from([0x25, 0x50, 0, 0xff]).toString('base64') }])).toThrow('spec.pdf');
});
