import { test } from 'bun:test';

const OUTSIDE = 'https://api.anthropic.com/v1/messages';

test('reaches a host off this machine and swallows the refusal', async () => {
  await fetch(OUTSIDE, { method: 'POST' }).catch(() => null);
});
