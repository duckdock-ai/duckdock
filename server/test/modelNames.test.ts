import { expect, test } from 'bun:test';
import { modelNamed, type ModelOption } from '../src/agents/models.js';
import { switchedOf } from '../src/chat/chat.js';

const offered: ModelOption[] = [
  { id: 'default', name: 'Default (recommended)', description: '', tier: 'main', standard: true, resolves: 'claude-opus-5-5' },
  { id: 'opus', name: 'Opus 5.5', description: '', tier: 'main', resolves: 'claude-opus-5-5' },
  { id: 'haiku', name: 'Haiku 5.5', description: '', tier: 'main', resolves: 'claude-haiku-5-5' },
];
const named = (id: string) => modelNamed(offered, id);

test('a model is named by its row whether it is given as the alias or as the id it resolves to', () => {
  expect(named('haiku')).toBe('Haiku 5.5');
  expect(named('claude-haiku-5-5')).toBe('Haiku 5.5');
  expect(named('claude-opus-5-5')).toBe('Opus 5.5');
  expect(named('claude-unknown-1')).toBe('claude-unknown-1');
});

test('the line about the lead changing models names the models, not their ids', () => {
  expect(switchedOf('claude-opus-5-5 · Claude', 'claude-haiku-5-5 · Claude', named)).toEqual(['Opus 5.5', 'Haiku 5.5']);
  expect(switchedOf('claude-opus-5-5 · Claude', 'claude-haiku-5-5 · Work', named)).toEqual(['Opus 5.5 · Claude', 'Haiku 5.5 · Work']);
});
