import { expect, test } from 'bun:test';
import { homedir } from 'node:os';
import { dirname } from 'node:path';

test('sees no sign-in from the environment and a home inside its own root', () => {
  expect(process.env.ANTHROPIC_API_KEY).toBeUndefined();
  expect(process.env.CLAUDE_CODE_OAUTH_TOKEN).toBeUndefined();
  expect(process.env.CLAUDE_CONFIG_DIR).toBeUndefined();
  expect(homedir().startsWith(dirname(process.env.DUCKDOCK_HOME ?? ''))).toBe(true);
});
