import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { m } from '../src/platform/i18n.js';
import { attachedNamed, attachedText, imagesNamed, readAttached, saveImages } from '../src/chat/chatTurn.js';

const base64 = (text: string) => Buffer.from(text).toString('base64');
const fixture = (name: string) => readFileSync(join(import.meta.dir, 'kit', 'fixtures', 'knowledge', name)).toString('base64');

test('a text file goes to the agent by name with its text, comes back whole, and a binary no reader reads is refused', () => {
  const kept = saveImages([{ type: 'text/csv', name: 'orders 2026.csv', data: base64('id,total\n1,42\n') }]);
  expect(kept.images).toEqual([]);
  expect(imagesNamed(kept.names)).toEqual([]);
  const [said] = attachedText(kept.names);
  expect(said).toContain('orders_2026.csv');
  expect(said).toContain('id,total\n1,42');
  expect(attachedNamed(kept.names)).toEqual([{ type: 'text/plain', data: base64('id,total\n1,42\n'), name: 'orders_2026.csv' }]);
  expect(() => saveImages([{ type: 'application/zip', name: 'build.zip', data: Buffer.from([0x50, 0x4b, 0, 0xff]).toString('base64') }])).toThrow('build.zip');
});

test('a PDF reaches the agent as its text page by page, and one with no text is refused by name', async () => {
  const read = await readAttached([{ type: 'application/pdf', name: 'settlement.pdf', data: fixture('settlement.pdf') }]);
  const [said] = attachedText(saveImages(read).names);
  expect(said).toContain('settlement.pdf');
  expect(said).toContain(m().chatAttachedPage(3, ''));
  expect(readAttached([{ type: 'application/pdf', name: 'scanned.pdf', data: fixture('scanned.pdf') }])).rejects.toThrow('scanned.pdf');
});
