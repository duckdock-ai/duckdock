import { expect, test } from 'bun:test';
import { chunkPage } from '../src/knowledge/chunks.js';

const LONG_LINE_WORDS = 900;

test('a chunk under a third-level heading carries the path of headings above it', () => {
  const body = '## Payments\nCards are charged at checkout.\n\n### Refunds\nRefunds go back to the card.\n\n#### Partial\nA partial refund keeps the order open.\n\n### Disputes\nA dispute freezes the order.';
  const headings = chunkPage({ title: 'Billing', body }).map((chunk) => chunk.heading);
  expect(headings).toEqual(['Payments', 'Payments › Refunds', 'Payments › Refunds › Partial', 'Payments › Disputes']);
});

test('a long line is cut between words, not inside a word', () => {
  const words = Array.from({ length: LONG_LINE_WORDS }, (_, i) => `word${i}`);
  const chunks = chunkPage({ title: 'Long', body: `## Long\n${words.join(' ')}` });
  expect(chunks.length).toBeGreaterThan(1);
  for (const chunk of chunks) for (const piece of chunk.text.split(' ')) expect(words).toContain(piece);
});
