import { expect, test } from 'bun:test';
import { nextLeadMode } from '../src/platform/leadModes.shared.js';

test('Shift+Tab walks the modes in the order the switch shows them and comes back to the first', () => {
  expect([nextLeadMode('read'), nextLeadMode('ask'), nextLeadMode('auto')]).toEqual(['ask', 'auto', 'read']);
});
