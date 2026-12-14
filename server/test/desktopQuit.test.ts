import { expect, test } from 'bun:test';
import { createQuitFlow, quitPromptFor, type QuitSteps } from '../../desktop/src/app/quitGuard.js';
import { DESKTOP_TEXTS } from '../../desktop/src/app/texts.js';

interface Held { prevented: boolean; preventDefault: () => void }
const quitEvent = (): Held => ({ prevented: false, preventDefault() { this.prevented = true; } });

function flow(given: Partial<QuitSteps> & { up?: boolean }) {
  const steps: string[] = [];
  const events: Held[] = [];
  let quitNow: () => void = () => undefined;
  const beforeQuit = createQuitFlow({
    serverUp: () => given.up ?? true,
    handingOff: given.handingOff ?? (() => false),
    ask: given.ask ?? (async () => { steps.push('ask'); return true; }),
    decided: () => steps.push('decided'),
    kept: () => steps.push('kept'),
    stop: async () => { steps.push('stop'); await new Promise((resolve) => setImmediate(resolve)); },
    finalQuit: () => { steps.push('final quit'); quitNow(); },
  });
  quitNow = () => { const event = quitEvent(); events.push(event); beforeQuit(event); };
  return { steps, events, quitNow: () => quitNow(), settled: () => new Promise((resolve) => setTimeout(resolve)) };
}

test('with no server to stop the quit goes on at once and is never held', () => {
  const { steps, events, quitNow } = flow({ up: false });
  quitNow();
  expect(events[0]?.prevented).toBe(false);
  expect(steps).toEqual(['decided']);
});

test('Quit anyway stops the server before the final quit, and the final quit is let through', async () => {
  const { steps, events, quitNow, settled } = flow({});
  quitNow();
  quitNow();
  expect(events.map((event) => event.prevented)).toEqual([true, true]);
  await settled();
  await settled();
  expect(steps).toEqual(['ask', 'decided', 'stop', 'final quit']);
  expect(events.at(-1)?.prevented).toBe(false);
});

test('Keep running stops nothing, and the next quit asks again', async () => {
  const { steps, quitNow, settled } = flow({ ask: async () => { steps.push('ask'); return false; } });
  quitNow();
  await settled();
  quitNow();
  await settled();
  expect(steps).toEqual(['ask', 'kept', 'ask', 'kept']);
});

test('an update hand-off quits without asking', async () => {
  const { steps, quitNow, settled } = flow({ handingOff: () => true });
  quitNow();
  await settled();
  await settled();
  expect(steps).toEqual(['decided', 'stop', 'final quit']);
});

test('a question that cannot be asked does not keep DuckDock from quitting', async () => {
  const { steps, quitNow, settled } = flow({ ask: async () => { throw new Error('no window'); } });
  quitNow();
  await settled();
  await settled();
  expect(steps).toEqual(['decided', 'stop', 'final quit']);
});

test('the quit question counts tasks and lead answers apart, with Russian plurals', () => {
  const work = (tasks: number, lead_turns: number) => ({ tasks: Array.from({ length: tasks }, (_, i) => ({ id: `t${i}`, title: `Task ${i}` })), lead_turns });
  expect(quitPromptFor(work(0, 0), DESKTOP_TEXTS.en)).toBeNull();
  expect(quitPromptFor(work(2, 1), DESKTOP_TEXTS.en)?.message).toBe('DuckDock is still working on 2 tasks and answering in 1 chat.');
  expect(quitPromptFor(work(1, 0), DESKTOP_TEXTS.en)?.message).toBe('DuckDock is still working on 1 task.');
  expect(quitPromptFor(work(0, 2), DESKTOP_TEXTS.en)).toMatchObject({ message: 'DuckDock is still answering in 2 chats.', detail: 'Quitting stops the agents mid-task.' });
  expect(quitPromptFor(work(2, 1), DESKTOP_TEXTS.ru)?.message).toBe('DuckDock ещё работает над 2 задачами и отвечает в 1 чате.');
  expect(quitPromptFor(work(21, 5), DESKTOP_TEXTS.ru)?.message).toBe('DuckDock ещё работает над 21 задачей и отвечает в 5 чатах.');
});
