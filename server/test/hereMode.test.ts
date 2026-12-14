import { expect, test } from 'bun:test';
import '../src/flows/dispatcher.js';
import { hereModeNote, hereSystemPrompt } from '../src/here/hereRun.js';
import { m } from '../src/platform/i18n.js';

test('a folder session keeps one system prompt, and a read-only turn says so in its message', () => {
  const agent = { prompt: 'You help in this folder.' };
  expect(hereSystemPrompt(agent)).toContain(m().here.prompt);
  expect(hereSystemPrompt(agent)).not.toContain(m().here.reviewPrompt);
  expect(hereModeNote(undefined, true)).toBe(m().here.reviewPrompt);
  expect(hereModeNote(false, true)).toBe(m().here.reviewPrompt);
  expect(hereModeNote(true, true)).toBe('');
  expect(hereModeNote(true, false)).toBe(m().here.writesAgain);
  expect(hereModeNote(false, false)).toBe('');
  expect(hereModeNote(undefined, false)).toBe('');
});
