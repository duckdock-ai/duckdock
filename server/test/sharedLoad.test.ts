import { expect, test } from 'bun:test';
import { sharedLoad, type Listen, type SharedLoad } from '../../web/src/platform/sharedLoad.js';
import { tasksSignature } from '../../web/src/shell/tasksSignature.js';

const CHANGED = 'changed';

function counted() {
  const asked: string[] = [];
  const waiting: (() => void)[] = [];
  let onAsk = () => {};
  const fetch = (key: string) => {
    asked.push(key);
    onAsk();
    return new Promise<string>((done) => waiting.push(() => done(`${key}#${asked.length}`)));
  };
  const answerFirst = () => waiting.shift()?.();
  const nextAsk = () => new Promise<void>((done) => { onAsk = done; });
  const handlers = new Map<string, Set<() => void>>();
  const listen: Listen = (event, run) => {
    const set = handlers.get(event) ?? new Set();
    set.add(run);
    handlers.set(event, set);
    return () => set.delete(run);
  };
  const fire = (event: string) => handlers.get(event)?.forEach((run) => run());
  const listening = (event: string) => handlers.get(event)?.size ?? 0;
  return { asked, fetch, answerFirst, nextAsk, listen, fire, listening };
}

const shownOnce = (lists: SharedLoad<string>, key: string) => new Promise<void>((done) => { const stop = lists.watch(key, () => { stop(); done(); }); });

test('every screen showing a project list asks the server once and sees the same answer', async () => {
  const io = counted();
  const lists = sharedLoad(io.fetch, [CHANGED], io.listen);
  const told: number[] = [];
  for (let i = 0; i < 6; i++) { lists.watch('p1', () => told.push(i)); lists.freshen('p1', '3:100'); }
  expect(io.asked).toEqual(['p1']);
  const shown = shownOnce(lists, 'p1');
  io.answerFirst();
  await shown;
  expect(told).toHaveLength(6);
  expect(lists.read('p1')).toEqual({ value: 'p1#1', failed: '' });
});

test('a list asks again only when the tasks behind it change, not when the same tasks arrive again', async () => {
  const io = counted();
  const lists = sharedLoad(io.fetch, [], io.listen);
  lists.watch('p1', () => undefined);
  const answered = async () => { const shown = shownOnce(lists, 'p1'); io.answerFirst(); await shown; };
  const tasks = [{ project_id: 'p1', archived: null, updated: 100 }, { project_id: 'p2', archived: null, updated: 900 }];
  lists.freshen('p1', tasksSignature(tasks, 'p1'));
  await answered();
  lists.freshen('p1', tasksSignature(tasks.map((task) => ({ ...task })), 'p1'));
  lists.freshen('p1', tasksSignature([...tasks, { project_id: 'p2', archived: null, updated: 950 }], 'p1'));
  lists.freshen('p1', tasksSignature([...tasks, { project_id: 'p1', archived: 1, updated: 990 }], 'p1'));
  expect(io.asked).toEqual(['p1']);
  lists.freshen('p1', tasksSignature([{ project_id: 'p1', archived: null, updated: 150 }], 'p1'));
  await answered();
  lists.freshen('p1', tasksSignature([...tasks, { project_id: 'p1', archived: null, updated: 50 }], 'p1'));
  expect(io.asked).toEqual(['p1', 'p1', 'p1']);
});

test('a change event asks once for each list on screen and never for a list nobody shows', async () => {
  const io = counted();
  const lists = sharedLoad(io.fetch, [CHANGED], io.listen);
  const stop = lists.watch('gone', () => undefined);
  lists.freshen('gone', '');
  for (const key of ['p1', 'p1', 'p2']) { lists.watch(key, () => undefined); lists.freshen(key, ''); }
  stop();
  const shown = Promise.all([shownOnce(lists, 'p1'), shownOnce(lists, 'p2')]);
  io.answerFirst(); io.answerFirst(); io.answerFirst();
  await shown;
  io.asked.length = 0;
  io.fire(CHANGED);
  expect(io.asked.sort()).toEqual(['p1', 'p2']);
});

test('a change during a request asks once more after it, so the screen never keeps the answer from before the change', async () => {
  const io = counted();
  const lists = sharedLoad(io.fetch, [CHANGED], io.listen);
  lists.watch('p1', () => undefined);
  lists.freshen('p1', '');
  io.fire(CHANGED);
  io.fire(CHANGED);
  expect(io.asked).toEqual(['p1']);
  const again = io.nextAsk();
  io.answerFirst();
  await again;
  expect(io.asked).toEqual(['p1', 'p1']);
  const shown = shownOnce(lists, 'p1');
  io.answerFirst();
  await shown;
  expect(lists.read('p1').value).toBe('p1#2');
});

test('a list nobody shows stops listening, and the next screen that shows it asks afresh', async () => {
  const io = counted();
  const lists = sharedLoad(io.fetch, [CHANGED], io.listen);
  const stop = lists.watch('p1', () => undefined);
  lists.freshen('p1', 's');
  const shown = shownOnce(lists, 'p1');
  io.answerFirst();
  await shown;
  stop();
  expect(io.listening(CHANGED)).toBe(0);
  lists.watch('p1', () => undefined);
  expect(lists.read('p1').value).toBe('p1#1');
  lists.freshen('p1', 's');
  expect(io.asked).toEqual(['p1', 'p1']);
});

test('a failed request keeps the last answer and says why', async () => {
  let fail = false;
  const io = counted();
  const lists = sharedLoad(async (key) => { if (fail) throw new Error('server said no'); return key; }, [], io.listen);
  lists.watch('p1', () => undefined);
  const first = shownOnce(lists, 'p1');
  lists.freshen('p1', 'a');
  await first;
  fail = true;
  const second = shownOnce(lists, 'p1');
  lists.freshen('p1', 'b');
  await second;
  expect(lists.read('p1')).toEqual({ value: 'p1', failed: 'server said no' });
});
