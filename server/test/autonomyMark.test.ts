import { expect, test } from 'bun:test';
import { autonomousBy } from '../src/shapes/autonomy.shared.js';

interface Row { id: string; autonomy: string; parent_id: string | null }
const epic: Row = { id: 'epic', autonomy: 'autonomous', parent_id: null };
const tasks: Row[] = [epic, { id: 'quiet', autonomy: '', parent_id: null }];
const epicOf = (id: string) => tasks.find((one) => one.id === id);
const row = (autonomy: string, parent_id: string | null): Row => ({ id: 'one', autonomy, parent_id });

test('a task is marked autonomous by its own setting, else by its epic, and a task that chose supervision is not', () => {
  expect(autonomousBy(row('autonomous', null), epicOf)).toBe('task');
  expect(autonomousBy(row('', 'epic'), epicOf)).toBe('epic');
  expect(autonomousBy(row('supervised', 'epic'), epicOf)).toBeNull();
  expect(autonomousBy(row('', 'quiet'), epicOf)).toBeNull();
  expect(autonomousBy(epic, epicOf)).toBe('task');
  expect(autonomousBy(row('', 'gone'), epicOf)).toBeNull();
});
