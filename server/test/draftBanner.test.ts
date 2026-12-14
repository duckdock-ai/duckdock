import { expect, test } from 'bun:test';
import { readFileSync } from 'node:fs';
import { join } from 'node:path';

const CONTROLS = readFileSync(join(import.meta.dir, '../../web/src/styles/controls.css'), 'utf8');
const rule = (selector: string) => [...CONTROLS.matchAll(/([^{}]+)\{([^{}]*)\}/g)].find(([, found]) => found?.trim() === selector)?.[2] ?? '';

test('the draft banner stays pinned in the panel while a long form scrolls', () => {
  expect(rule('.draft-note')).toMatch(/position:\s*sticky/);
  expect(rule('.draft-note')).toMatch(/top:\s*0/);
});
