import { expect, test } from 'bun:test';
import { triedPart } from '../../web/src/settings/triedPart.js';

const named = (...names: string[]) => names.map((name) => ({ name }));

test('Try picks the main skill of a plugin, not the first one in the folder', () => {
  expect(triedPart({ name: 'understand-anything', skills: named('understand-chat', 'understand-knowledge', 'understand', 'understand-dashboard') })).toBe('understand');
  expect(triedPart({ name: 'graphify', skills: named('export', 'graphify') })).toBe('graphify');
  expect(triedPart({ name: 'kit', skills: named('release-notes', 'ship'), commands: named('deploy-all') })).toBe('ship');
  expect(triedPart({ name: 'empty' })).toBe('');
});
