import { test } from 'bun:test';
import { scriptedModel } from '../../model.js';

test('asks the model twice when one turn was scripted and swallows the error', async () => {
  const model = scriptedModel([{ text: 'Only once.' }]);
  const ask = () => fetch(`${model.url}/v1/chat/completions`, { method: 'POST', body: JSON.stringify({ model: 'm', messages: [] }) }).catch(() => null);
  await ask();
  await ask();
  await model.stop();
});
