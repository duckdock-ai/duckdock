import { expect, test } from 'bun:test';
import { z } from 'zod';
import { db } from '../src/db/connection.js';

const PlanRow = z.object({ detail: z.string() });
const planOf = (query: string): string => z.array(PlanRow).parse(db.query(`EXPLAIN QUERY PLAN ${query}`).all('conversation')).map((row) => row.detail).join('\n');

test('counting the lines of one conversation reads only that conversation, not every line of the chat', () => {
  const plan = planOf('SELECT COUNT(*) FROM chat WHERE conversation_id = ?');
  expect(plan).not.toMatch(/SCAN chat\b/);
  expect(plan).toContain('chat_conversation');
});

test('the latest lines of one conversation come from its own lines in order, without sorting the whole chat', () => {
  const plan = planOf('SELECT * FROM chat WHERE conversation_id = ? ORDER BY id DESC LIMIT 300');
  expect(plan).toContain('chat_conversation');
  expect(plan).not.toContain('TEMP B-TREE');
});
