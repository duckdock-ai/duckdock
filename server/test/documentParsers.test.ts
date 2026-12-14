import { expect, test } from 'bun:test';
import { htmlToMarkdown } from '../src/knowledge/documentParsers.js';

test('the HTML of a Word document becomes Markdown with its headings and lists', () => {
  expect(htmlToMarkdown('<h1>Orders</h1><p>Refunds &amp; disputes.</p><ul><li>one</li><li>two</li></ul>')).toBe('## Orders\n\nRefunds & disputes.\n\n- one\n- two');
});

test('no markup survives in the text, even when tags are nested to rebuild one', () => {
  const text = htmlToMarkdown('<p>a<scr<script>ipt>alert(1)</scr</script>ipt>b</p>');
  expect(text).not.toContain('<');
  expect(text).toContain('alert(1)');
});

test('text the document itself says, angle brackets included, stays as written', () => {
  expect(htmlToMarkdown('<p>Never put &lt;script&gt; into a page.</p>')).toBe('Never put <script> into a page.');
});
