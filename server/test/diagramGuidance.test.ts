import { afterAll, beforeAll, expect, test } from 'bun:test';
import { leadSystemPrompt } from '../src/chat/chat.js';
import { runSystemPrompt } from '../src/flows/agentStart.js';
import { getLanguage, setLanguage } from '../src/platform/i18n.js';

const before = getLanguage();
beforeAll(() => setLanguage('en'));
afterAll(() => setLanguage(before));
const noContract = { doubt: false, marks: false };
const WHEN = ['states and transitions', 'flows between services', 'architecture'];

test('a task agent is told when to draw a diagram and to update the one its change touches', () => {
  const work = runSystemPrompt('<agent>', false, noContract, false);
  for (const when of WHEN) expect(work).toContain(when);
  expect(work).toContain('diagram_create');
  expect(work).toContain('diagram_edit');
  expect(work).toContain('update it');
});

test('a reviewer is not told to draw', () => {
  expect(runSystemPrompt('<agent>', true, noContract, true)).not.toContain('diagram_create');
});

test('the lead is told when to draw a diagram and to update the one a change touches', () => {
  const lead = leadSystemPrompt({ name: 'Example', base_branch: 'main' });
  for (const when of WHEN) expect(lead).toContain(when);
  expect(lead).toContain('memory_save kind "diagram"');
  expect(lead).toContain('update it with diagram_edit');
});
