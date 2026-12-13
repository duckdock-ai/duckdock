import { expect, test } from 'bun:test';
import { actionEffect } from '../src/services/services.shared.js';

test('an action says what it does; without a word of its own it is judged by its method', () => {
  expect(actionEffect({ method: 'GET' })).toBe('read');
  expect(actionEffect({ method: 'POST' })).toBe('write');
  expect(actionEffect({ method: 'DELETE' })).toBe('destructive');
  expect(actionEffect({ method: 'POST', effect: 'destructive' })).toBe('destructive');
});
