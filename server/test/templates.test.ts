import { expect, test } from 'bun:test';
import '../src/flows/dispatcher.js';
import { listPipelines } from '../src/db.js';
import { starterPipeline } from '../src/flows/templates.js';

test('a new installation gets one built-in pipeline, made once and published', () => {
  const first = starterPipeline();
  const again = starterPipeline();
  expect(again.id).toBe(first.id);
  expect(first.published_id).toBeTruthy();
  expect(first.stages.map((s) => s.kind)).toEqual(expect.arrayContaining(['work', 'review']));
  expect(listPipelines().filter((p) => p.name === first.name)).toHaveLength(1);
});
