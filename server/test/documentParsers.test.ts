import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';
import { parseDocument, placePictures, textOnly, type ParsedDocument } from '../src/knowledge/documentParsers.js';

const FIXTURES = join(import.meta.dir, 'kit', 'fixtures', 'knowledge');
const read = (name: string) => new Uint8Array(readFileSync(join(FIXTURES, name)));
const textOf = (parsed: ParsedDocument) => (parsed.kind === 'markdown' ? parsed.text : parsed.kind === 'pages' ? parsed.pages.map((p) => p.text).join('\n') : '');

test('a Word document is read as its plain text, paragraph by paragraph', async () => {
  const parsed = await parseDocument(read('orders.docx'), 'orders.docx');
  expect(textOf(parsed)).toContain('Refunds go back to the original card within ten days.\n\nPartial refunds');
});

test('nested and overlapping tags written in a Word document stay its text and never become markup', async () => {
  const parsed = await parseDocument(read('markup.docx'), 'markup.docx');
  expect(parsed.kind).toBe('markdown');
  expect(textOf(parsed)).toContain('Never write <scr<script>ipt>alert(1)</scr</script>ipt> into a page.');
});

test('the pictures inside a Word document are handed on to be read, and an icon is left out as too small', async () => {
  const parsed = await parseDocument(read('pictured.docx'), 'pictured.docx');
  expect(parsed.kind === 'markdown' ? [parsed.pictures?.map((p) => p.where.name), parsed.skipped] : null).toEqual([['image1.png'], [{ where: { at: 'file', n: 0, name: 'icon.png' }, why: 'small' }]]);
  expect(textOf(parsed.kind === 'markdown' ? placePictures(parsed, ['A bar chart of refunds by month.']) : parsed)).toContain('## Picture image1.png\n\nA bar chart of refunds by month.');
});

test('every sheet of an Excel workbook becomes a Markdown table under its name', async () => {
  const text = textOf(await parseDocument(read('refunds.xlsx'), 'refunds.xlsx'));
  expect(text).toContain('## Refunds\n\n| Country | Refund days |  |\n| --- | --- | --- |\n| Germany | 14 |  |\n| Portugal |  | TRUE |');
  expect(text).toContain('## Fees & limits\n\n| Method | Fee |\n| --- | --- |\n| Card \\| wallet | 0.5 |');
});

test('a CSV file with quoted values becomes one Markdown table', async () => {
  const csv = new TextEncoder().encode('Country;Note\nGermany;"14 days; card ""only"""\n');
  expect(textOf(await parseDocument(csv, 'refunds.csv'))).toBe('| Country | Note |\n| --- | --- |\n| Germany | 14 days; card "only" |');
});

test('PowerPoint slides come in the order of the deck with their titles, tables, pictures and notes', async () => {
  const parsed = await parseDocument(read('roadmap.pptx'), 'roadmap.pptx');
  const placed = parsed.kind === 'markdown' ? placePictures(parsed, ['A screenshot of the refund form.']) : parsed;
  expect(textOf(placed)).toBe('## Slide 1: Refund plan\n\nRefunds go back within ten days\nPartial refunds keep the fee\n\nPicture on slide 1:\nA screenshot of the refund form.\n\n### Notes\n\nSay that the finance team approved this.\n\n## Slide 2: Next steps\n\nOwner | Date');
});

test('an HTML page keeps headings, lists, tables and code, and leaves out scripts, navigation and hidden text', async () => {
  const parsed = await parseDocument(read('page.html'), 'page.html');
  const text = textOf(parsed);
  expect(text).toBe('# Refunds\n\nRefunds go back to the card within ten days.\n\n- Card\n- Wallet — 2%\n\n| Country | Days |\n| --- | --- |\n| Germany | 14 |\n\n```\ncurl -X POST /refunds\n```\n\n(picture: Flow chart)');
  expect(parsed.kind === 'markdown' ? parsed.skipped?.map((s) => s.why) : []).toEqual(['hidden', 'outside']);
});

test('a screenshot is a picture to read, and has no text until it is read', async () => {
  const parsed = await parseDocument(read('screenshot.png'), 'screenshot.png');
  expect(parsed.kind === 'markdown' ? parsed.pictures?.map((p) => [p.read, p.type, p.where.at]) : null).toEqual([['picture', 'image/png', 'document']]);
  expect(textOnly(parsed)).toEqual({ kind: 'unreadable', reason: 'no_text', detail: '' });
});

test('a scanned PDF page is handed on as one picture of the page to read', async () => {
  const parsed = await parseDocument(read('scanned.pdf'), 'scanned.pdf');
  expect(parsed.kind === 'pages' ? parsed.pictures?.map((p) => [p.read, p.type, p.where]) : null).toEqual([['scan', 'image/png', { at: 'page', n: 1, name: '' }]]);
  expect(textOf(parsed.kind === 'pages' ? placePictures(parsed, ['Invoice 42\nTotal: 120 EUR']) : parsed)).toBe('Invoice 42\nTotal: 120 EUR');
});
