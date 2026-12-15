import { expect, test } from 'bun:test';
import { sendingOf } from '../../web/src/platform/requestId.js';

test('MainChat sends a stable request id on retry of the same send', () => {
  let made = 0;
  const newId = () => { made += 1; return `id-${made}`; };
  const first = sendingOf(null, 'hello', newId);
  expect(sendingOf(first, 'hello', newId).id).toBe(first.id);
  expect(sendingOf(first, 'hello, changed', newId).id).not.toBe(first.id);
  expect(sendingOf(null, 'hello', newId).id).not.toBe(first.id);
});
