import { expect, test } from 'bun:test';
import { dateRange, factsOf, FIELD, holds, passes, readFilter, type FactSource, type FieldSchema, type Filter, type FilterOp, type FilterTask } from '../src/shapes/viewFilter.shared.js';

const NOW = new Date('2026-12-16T15:00:00').getTime();
const DAY_MS = 86_400_000;
const schema: FieldSchema[] = [{ id: 'priority', type: 'select' }, { id: 'note', type: 'text' }, { id: 'estimate', type: 'number' }, { id: 'due', type: 'date' }, { id: 'urgent', type: 'checkbox' }, { id: 'plugin.size', type: 'select' }];

function task(over: Partial<FilterTask> = {}): FilterTask {
  return { id: 't1', title: 'Fix the login page', status: 'ready', status_id: 'ready', agent_id: null, pipeline_id: 'p1', stage_id: 's2', parent_id: 'story1', author: 'ann', branch: 'dd/t1', created: NOW - 3 * DAY_MS, updated: NOW - DAY_MS, tokens_in: 1200, tokens_out: 300, needs: '["t2","t3"]', pulls: [{ url: 'https://example.test/pr/1' }], ...over };
}
const source = (over: Partial<FactSource> = {}): FactSource => ({ values: { priority: 'high', note: 'Needs a Designer', estimate: 5, due: '2026-12-20', urgent: true, 'plugin.size': 'l' }, step: 'Review', agent: 'coder', isOpen: (id) => id === 't2', ...over });
const facts = (t: Partial<FilterTask> = {}, s: Partial<FactSource> = {}) => factsOf(task(t), source(s), schema);
const one = (property: string, op: FilterOp, value?: string | string[]) => ({ and: [{ property, op, ...(value === undefined ? {} : { value }) }] });

test('choice fields include and exclude one or several values', () => {
  const f = facts();
  expect(passes(one(FIELD.status, 'is', 'ready'), f, NOW)).toBe(true);
  expect(passes(one(FIELD.status, 'is_not', 'ready'), f, NOW)).toBe(false);
  expect(passes(one('priority', 'any_of', ['low', 'high']), f, NOW)).toBe(true);
  expect(passes(one('priority', 'none_of', ['low', 'high']), f, NOW)).toBe(false);
  expect(passes(one('plugin.size', 'is', 'l'), f, NOW)).toBe(true);
  expect(passes(one(FIELD.step, 'is', 'Review'), f, NOW)).toBe(true);
  expect(passes(one(FIELD.step, 'is', 'Review'), facts({ stage_id: null }), NOW)).toBe(false);
  expect(passes(one(FIELD.agent, 'is', 'coder'), f, NOW)).toBe(true);
  expect(passes(one(FIELD.story, 'is_empty'), f, NOW)).toBe(false);
  expect(passes(one(FIELD.story, 'is_empty'), facts({ parent_id: null }), NOW)).toBe(true);
  expect(passes(one('priority', 'is', []), f, NOW)).toBe(true);
});

test('waits for counts only unfinished tasks it needs', () => {
  expect(passes(one(FIELD.waits, 'is_not_empty'), facts(), NOW)).toBe(true);
  expect(passes(one(FIELD.waits, 'is', 't3'), facts(), NOW)).toBe(false);
  expect(passes(one(FIELD.waits, 'is_empty'), facts({}, { isOpen: () => false }), NOW)).toBe(true);
});

test('text contains ignores case; numbers compare and range', () => {
  const f = facts();
  expect(passes(one(FIELD.title, 'contains', 'LOGIN'), f, NOW)).toBe(true);
  expect(passes(one(FIELD.title, 'not_contains', 'login'), f, NOW)).toBe(false);
  expect(passes(one('note', 'is', 'needs a designer'), f, NOW)).toBe(true);
  expect(passes(one(FIELD.tokens, 'greater', '1000'), f, NOW)).toBe(true);
  expect(passes(one(FIELD.tokens, 'less', '1000'), f, NOW)).toBe(false);
  expect(passes(one(FIELD.tokens, 'between', ['1000', '2000']), f, NOW)).toBe(true);
  expect(passes(one('estimate', 'is', '5'), f, NOW)).toBe(true);
  expect(passes(one('estimate', 'is_empty'), facts({}, { values: {} }), NOW)).toBe(true);
});

test('dates take days and relative ranges', () => {
  const f = facts();
  expect(passes(one(FIELD.created, 'is', 'past_week'), f, NOW)).toBe(true);
  expect(passes(one(FIELD.updated, 'is', 'yesterday'), f, NOW)).toBe(true);
  expect(passes(one(FIELD.updated, 'is_not', 'today'), f, NOW)).toBe(true);
  expect(passes(one(FIELD.created, 'before', 'today'), f, NOW)).toBe(true);
  expect(passes(one(FIELD.created, 'after', '2026-12-12'), f, NOW)).toBe(true);
  expect(passes(one(FIELD.created, 'after', '2026-12-13'), f, NOW)).toBe(false);
  expect(passes(one('due', 'between', ['2026-12-19', 'next_week']), f, NOW)).toBe(true);
  expect(passes(one(FIELD.done, 'is_empty'), f, NOW)).toBe(true);
  expect(passes(one(FIELD.done, 'is', 'yesterday'), facts({ status: 'done' }), NOW)).toBe(true);
  const week = dateRange('this_week', NOW);
  expect(week && new Date(week[0]).getDay()).toBe(1);
  expect(dateRange('soon', NOW)).toBeNull();
});

test('yes or no fields', () => {
  expect(passes(one(FIELD.branch, 'is', 'true'), facts(), NOW)).toBe(true);
  expect(passes(one(FIELD.pull, 'is', 'false'), facts({ pulls: [] }), NOW)).toBe(true);
  expect(passes(one('urgent', 'is_not', 'true'), facts(), NOW)).toBe(false);
});

test('groups combine with and / or one level deep', () => {
  const f = facts();
  const anyOf: Filter = { or: [{ property: FIELD.status, op: 'is', value: 'done' }, { property: 'priority', op: 'is', value: 'high' }] };
  expect(passes(anyOf, f, NOW)).toBe(true);
  const nested: Filter = { and: [{ property: FIELD.title, op: 'contains', value: 'login' }, { or: [{ property: FIELD.status, op: 'is', value: 'done' }, { property: FIELD.agent, op: 'is', value: 'reviewer' }] }] };
  expect(passes(nested, f, NOW)).toBe(false);
  expect(passes({ and: [{ or: [] }] }, f, NOW)).toBe(true);
  expect(passes({ or: [] }, f, NOW)).toBe(true);
});

test('an unknown property is empty, and a stored filter is read safely', () => {
  expect(holds({ property: 'gone', op: 'is_empty' }, undefined, NOW)).toBe(true);
  expect(readFilter('nope')).toEqual({ and: [] });
  expect(readFilter({ or: [{ property: 'x', op: 'is', value: 'a' }, { property: 'y', op: 'bad' }, { and: [{ property: 'z', op: 'is_empty' }] }] })).toEqual({ or: [{ property: 'x', op: 'is', value: 'a' }, { and: [{ property: 'z', op: 'is_empty' }] }] });
});
