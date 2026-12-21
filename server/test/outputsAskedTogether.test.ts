import { expect, test } from 'bun:test';
import { askedTogether } from '../../web/src/chat/askedTogether.js';

test('chips that ask for task outputs in the same moment share one request', async () => {
  const asked: string[][] = [];
  const outputsOf = askedTogether(async (ids) => { asked.push(ids); return Object.fromEntries(ids.map((id) => [id, `made by ${id}`])); }, 'nothing');
  const made = await Promise.all([outputsOf('a'), outputsOf('b'), outputsOf('a')]);
  expect(asked).toEqual([['a', 'b']]);
  expect(made).toEqual(['made by a', 'made by b', 'made by a']);
  expect(await outputsOf('c')).toBe('made by c');
  expect(asked).toHaveLength(2);
});

test('a failed request fails every chip that waited on it', async () => {
  const outputsOf = askedTogether<string>(async () => { throw new Error('server is down'); }, 'nothing');
  const settled = await Promise.allSettled([outputsOf('a'), outputsOf('b')]);
  expect(settled.map((one) => one.status)).toEqual(['rejected', 'rejected']);
});
