import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const STATE = readFileSync(join(import.meta.dir, '../../web/src/styles/state.css'), 'utf8');
const rule = (selector: string) => [...STATE.matchAll(/([^{}]+)\{([^{}]*)\}/g)].find(([, found]) => found?.trim() === selector)?.[2] ?? '';

test('a task row of the State page keeps room for the title and moves its badges below when the card is narrow', () => {
  expect(rule('.state-task')).toMatch(/flex-wrap:\s*wrap/);
  expect(rule('.state-task > .state-row-text')).toMatch(/flex:\s*1 1 \S+/);
  expect(rule('.state-task > .state-row-tail')).toMatch(/margin-inline-start:\s*auto/);
});
