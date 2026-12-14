import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseDocument } from '../src/knowledge/documentParsers.js';

const FIXTURES = join(import.meta.dir, 'fixtures', 'knowledge');
const read = (name: string) => new Uint8Array(readFileSync(join(FIXTURES, name)));

test('a Word document is read as its plain text, paragraph by paragraph', async () => {
  const parsed = await parseDocument(read('orders.docx'), 'orders.docx');
  expect(parsed).toEqual({ kind: 'markdown', text: expect.stringContaining('Refunds go back to the original card within ten days.\n\nPartial refunds') });
});

test('nested and overlapping tags written in a Word document stay its text and never become markup', async () => {
  const parsed = await parseDocument(read('markup.docx'), 'markup.docx');
  expect(parsed.kind).toBe('markdown');
  expect(parsed.kind === 'markdown' ? parsed.text : '').toContain('Never write <scr<script>ipt>alert(1)</scr</script>ipt> into a page.');
});
