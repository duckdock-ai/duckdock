import { expect, test } from 'bun:test';
import { chosenProperties, DEFAULT_WINDOW_TOKENS, modelProperties, modelProfile } from '../src/agents/modelLimits.js';
import { chatCompat, chatMessages } from '../src/agents/openaiChatTurn.js';
import type { Message } from '../src/agents/adapters/duckdock/transcript.js';

const SERVER_WINDOW = 65_536;
const CHOSEN_WINDOW = 16_384;
const NOWHERE = 'http://127.0.0.1:9/v1';

test('a model nobody describes gets a 32K window marked assumed, and the server or the person replaces it with its source', async () => {
  const silent = await modelProperties({ baseUrl: NOWHERE, own: async () => null }, 'mystery-a');
  expect(silent.window).toEqual({ value: DEFAULT_WINDOW_TOKENS, source: 'assumed' });
  expect(silent.tools.source).toBe('assumed');
  const told = await modelProperties({ baseUrl: NOWHERE, own: async () => ({ window: SERVER_WINDOW, output: null, tools: false, images: true }) }, 'mystery-b');
  expect(told).toMatchObject({ window: { value: SERVER_WINDOW, source: 'server' }, tools: { value: false, source: 'server' }, images: { value: true, source: 'server' } });
  const chosen = chosenProperties(JSON.stringify({ 'mystery-b': { window: CHOSEN_WINDOW, tools: true } }));
  const place = { baseUrl: NOWHERE, chosen, own: async () => ({ window: SERVER_WINDOW, output: null, tools: false }) };
  expect(await modelProperties(place, 'mystery-b')).toMatchObject({ window: { value: CHOSEN_WINDOW, source: 'user' }, tools: { value: true, source: 'user' } });
  expect((await modelProfile(place, 'mystery-b')).output).toBeLessThanOrEqual(CHOSEN_WINDOW);
  expect(chosenProperties('not json')).toEqual({});
});

test('a model that does not read images is sent a note in their place', () => {
  const messages: Message[] = [{ role: 'user', parts: [{ type: 'text', text: 'look' }, { type: 'image', picture: { type: 'image/png', data: 'AAAA' } }] }];
  const request = { system: 'sys', tools: [], messages };
  const compat = chatCompat(NOWHERE);
  expect(JSON.stringify(chatMessages(request, compat, false, true))).toContain('image_url');
  const blind = JSON.stringify(chatMessages(request, compat, false, false));
  expect(blind).not.toContain('image_url');
  expect(blind).toContain('left out');
});
