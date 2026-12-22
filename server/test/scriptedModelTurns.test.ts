import { expect, test } from 'bun:test';
import { z } from 'zod';
import { scriptedModel, type ScriptedModel } from './kit/model.js';
import { runFixtureFile } from './kit/process.js';

const RUN_WITHIN_MS = 30_000;
const said = z.object({ choices: z.array(z.object({ message: z.object({ content: z.string() }) })) });

const ask = async (model: ScriptedModel): Promise<string> => {
  const answer = await fetch(`${model.url}/v1/chat/completions`, { method: 'POST', body: JSON.stringify({ model: 'm', messages: [] }) });
  return said.parse(await answer.json()).choices[0]?.message.content ?? '';
};

test('a request past the scripted turns fails the test, naming the turn, though the code swallowed the error', async () => {
  const ran = await runFixtureFile('asksPastScript.ts');
  expect(ran.output).toContain('the scripted model got request 2 but 1 turns were scripted');
  expect(ran.code).not.toBe(0);
}, RUN_WITHIN_MS);

test('a last turn marked repeat answers every later request', async () => {
  const model = scriptedModel([{ text: 'First.' }, { text: 'Again.', repeat: true }]);
  expect([await ask(model), await ask(model), await ask(model)]).toEqual(['First.', 'Again.', 'Again.']);
  model.everyTurnUsed();
  await model.stop();
});

test('a test learns when the code asked for fewer turns than were scripted', async () => {
  const model = scriptedModel([{ text: 'One.' }, { text: 'Two.' }]);
  await ask(model);
  expect(() => model.everyTurnUsed()).toThrow('the scripted model answered 1 of 2 scripted turns');
  await model.stop();
});

test('only the last scripted turn may repeat', () => {
  expect(() => scriptedModel([{ text: 'Again.', repeat: true }, { text: 'Last.' }])).toThrow('only the last scripted turn may repeat');
});
