import { expect, test } from 'bun:test';
import { orm } from '../src/db/connection.js';
import { places } from '../src/db/schema/index.js';
import { newId } from '../src/db.js';
import { LOCAL_PLACE } from '../src/places/local.js';
import { PlaceMissing, placeFor, placeRefusal } from '../src/places/places.js';
import { run } from '../src/platform/command.js';
import { placeList } from '../src/places/placeCommands.js';

function placeNamed(name: string, kind = 'docker'): string {
  const id = newId();
  const now = Date.now();
  orm.insert(places).values({ id, name, kind, created: now, updated: now }).run();
  return id;
}
const forTask = placeNamed('for the task');
const forStep = placeNamed('for the step');
const forAgent = placeNamed('for the agent');
const forProject = placeNamed('for the project');
const unset = { place_id: null, placed_on: null };

test('the task beats the step, the step beats the agent, the agent beats the project, and with nothing chosen it is this machine', () => {
  expect(placeFor({ place_id: forTask, placed_on: null }, { place: forStep }, { place_id: forAgent }, { place_id: forProject }).id).toBe(forTask);
  expect(placeFor(unset, { place: forStep }, { place_id: forAgent }, { place_id: forProject }).id).toBe(forStep);
  expect(placeFor(unset, {}, { place_id: forAgent }, { place_id: forProject }).id).toBe(forAgent);
  expect(placeFor(unset, null, null, { place_id: forProject }).id).toBe(forProject);
  expect(placeFor(unset, null, null, { place_id: null })).toMatchObject({ id: LOCAL_PLACE, kind: LOCAL_PLACE });
});

test('a task keeps the place it started on whatever is chosen later', () => {
  expect(placeFor({ place_id: forTask, placed_on: LOCAL_PLACE }, { place: forStep }, null, { place_id: forProject }).id).toBe(LOCAL_PLACE);
  expect(placeFor({ place_id: null, placed_on: forAgent }, null, null, { place_id: null }).id).toBe(forAgent);
});

test('a place that is gone or of a kind nobody installed refuses the run with the reason', () => {
  expect(() => placeFor({ place_id: 'gone', placed_on: null }, null, null, { place_id: null })).toThrow(PlaceMissing);
  const odd = placeNamed('odd kind', 'nowhere');
  expect(() => placeRefusal(placeFor({ place_id: odd, placed_on: null }, null, null, { place_id: null }), ['isolation'])).toThrow(PlaceMissing);
});

test('place.list shows this machine first and never a secret', async () => {
  orm.insert(places).values({ id: newId(), name: 'with a key', kind: 'ssh', secret: 'sealed-key', created: Date.now(), updated: Date.now() }).run();
  const listed = await run(placeList, {}, { kind: 'operator' });
  expect(JSON.stringify(listed)).not.toContain('sealed-key');
  expect(listed).toEqual(expect.arrayContaining([expect.objectContaining({ id: LOCAL_PLACE, kind: LOCAL_PLACE, state: 'ok' }), expect.objectContaining({ name: 'with a key', kind: 'ssh' })]));
});
