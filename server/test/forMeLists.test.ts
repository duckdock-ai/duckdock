import { expect, test } from 'bun:test';
import { QueryObserver, type QueryClient } from '../../web/node_modules/@tanstack/react-query/build/modern/index.js';
import { LIST, listClient, listQuery, refreshList, refreshLists } from '../../web/src/platform/lists.js';
import { tasksSignature } from '../../web/src/shell/tasksSignature.js';

function server() {
  const asked: string[] = [];
  let fail = '';
  let onAsk = () => {};
  const nextAsk = () => new Promise<void>((done) => { onAsk = done; });
  const fetch = (key: string) => async () => {
    asked.push(key);
    onAsk();
    await Promise.resolve();
    if (fail) throw new Error(fail);
    return `${key}#${asked.length}`;
  };
  return { asked, fetch, nextAsk, failWith: (message: string) => { fail = message; } };
}

function screen(client: QueryClient, key: string, parts: string[], fetch: () => Promise<string>, version = '') {
  const observer = new QueryObserver(client, listQuery(LIST.pullWaits, parts, fetch, version));
  const shown: (string | undefined)[] = [];
  const stop = observer.subscribe((result: { data: string | undefined }) => shown.push(result.data));
  const settled = () => new Promise<void>((done) => {
    const check = () => { if (observer.getCurrentResult().fetchStatus === 'idle') { off(); done(); } };
    const off = observer.subscribe(check);
    check();
  });
  return { observer, shown, stop, settled, key };
}

test('every screen showing a project list asks the server once and sees the same answer', async () => {
  const client = listClient();
  const io = server();
  const screens = Array.from({ length: 6 }, () => screen(client, 'p1', ['p1'], io.fetch('p1')));
  await Promise.all(screens.map((one) => one.settled()));
  expect(io.asked).toEqual(['p1']);
  for (const one of screens) expect(one.observer.getCurrentResult().data).toBe('p1#1');
});

test('a list asks again only when the tasks behind it change, not when the same tasks arrive again', async () => {
  const client = listClient();
  const io = server();
  const tasks: { project_id: string; archived: number | null; updated: number }[] = [{ project_id: 'p1', archived: null, updated: 100 }, { project_id: 'p2', archived: null, updated: 900 }];
  const showing = async (list: typeof tasks) => { const one = screen(client, 'p1', ['p1', tasksSignature(list, 'p1')], io.fetch('p1')); await one.settled(); return one; };
  await showing(tasks);
  await showing(tasks.map((task) => ({ ...task })));
  await showing([...tasks, { project_id: 'p2', archived: null, updated: 950 }]);
  await showing([...tasks, { project_id: 'p1', archived: 1, updated: 990 }]);
  expect(io.asked).toEqual(['p1']);
  await showing([{ project_id: 'p1', archived: null, updated: 150 }]);
  await showing([...tasks, { project_id: 'p1', archived: null, updated: 50 }]);
  expect(io.asked).toEqual(['p1', 'p1', 'p1']);
});

test('a change event asks once for each list on screen and never for a list nobody shows', async () => {
  const client = listClient();
  const io = server();
  const gone = screen(client, 'gone', ['gone'], io.fetch('gone'));
  const shown = [screen(client, 'p1', ['p1'], io.fetch('p1')), screen(client, 'p1', ['p1'], io.fetch('p1')), screen(client, 'p2', ['p2'], io.fetch('p2'))];
  await Promise.all([gone, ...shown].map((one) => one.settled()));
  gone.stop();
  io.asked.length = 0;
  await refreshList(LIST.pullWaits, client);
  expect(io.asked.sort()).toEqual(['p1', 'p2']);
  expect(shown[0]?.observer.getCurrentResult().data).toBe(shown[1]?.observer.getCurrentResult().data);
});

test('a change while a list is being refreshed ends with the answer from after the change', async () => {
  const client = listClient();
  const io = server();
  const one = screen(client, 'p1', ['p1'], io.fetch('p1'));
  await one.settled();
  const asking = io.nextAsk();
  void refreshList(LIST.pullWaits, client);
  await asking;
  await refreshList(LIST.pullWaits, client);
  await one.settled();
  expect(io.asked).toEqual(['p1', 'p1', 'p1']);
  expect(one.observer.getCurrentResult().data).toBe('p1#3');
});

test('a list nobody shows keeps its answer, and asks afresh only when it changed meanwhile', async () => {
  const client = listClient();
  const io = server();
  const first = screen(client, 'p1', ['p1'], io.fetch('p1'));
  await first.settled();
  first.stop();
  const back = screen(client, 'p1', ['p1'], io.fetch('p1'));
  expect(back.observer.getCurrentResult().data).toBe('p1#1');
  await back.settled();
  expect(io.asked).toEqual(['p1']);
  back.stop();
  await refreshList(LIST.pullWaits, client);
  expect(io.asked).toEqual(['p1']);
  const later = screen(client, 'p1', ['p1'], io.fetch('p1'));
  await later.settled();
  expect(io.asked).toEqual(['p1', 'p1']);
});

test('a failed request keeps the last answer and says why', async () => {
  const client = listClient();
  const io = server();
  const one = screen(client, 'p1', ['p1'], io.fetch('p1'));
  await one.settled();
  io.failWith('server said no');
  await refreshList(LIST.pullWaits, client);
  await one.settled();
  const result = one.observer.getCurrentResult();
  expect(result.data).toBe('p1#1');
  expect(result.error?.message).toBe('server said no');
});

test('another project shows nothing of the last project while its own list loads, and a new version of the same list keeps the last answer', async () => {
  const client = listClient();
  const io = server();
  const one = screen(client, 'p1', ['p1'], io.fetch('p1'), 'v1');
  await one.settled();
  one.observer.setOptions(listQuery(LIST.pullWaits, ['p1'], io.fetch('p1'), 'v2'));
  expect(one.observer.getCurrentResult().data).toBe('p1#1');
  await one.settled();
  one.observer.setOptions(listQuery(LIST.pullWaits, ['p2'], io.fetch('p2'), 'v2'));
  expect(one.observer.getCurrentResult().data).toBeUndefined();
  await one.settled();
  expect(one.observer.getCurrentResult().data).toBe('p2#3');
});

test('after the event stream comes back every list on screen asks again, whatever its name', async () => {
  const client = listClient();
  const io = server();
  const pulls = screen(client, 'p1', ['p1'], io.fetch('p1'));
  const memory = new QueryObserver(client, listQuery(LIST.memory, ['p1'], io.fetch('m1')));
  const stop = memory.subscribe(() => {});
  await pulls.settled();
  await refreshLists(client);
  expect(io.asked.filter((key) => key === 'p1')).toHaveLength(2);
  expect(io.asked.filter((key) => key === 'm1')).toHaveLength(2);
  stop();
});
