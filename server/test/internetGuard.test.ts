import { expect, test } from 'bun:test';
import { browserOrigins, guard } from '../src/flows/policy.js';
import { NETWORK_ASK } from '../src/agents/adapters/types.js';

const at = (hosts: string[] | null) => ({ cwd: '/work', readOnly: false, hosts });

test('with the internet off, search, page reads, the browser and the shell all stay on this machine', () => {
  const off = at([]);
  expect(guard(off, 'WebSearch', { query: 'bun' }).allow).toBe(false);
  expect(guard(off, 'WebFetch', { url: 'https://bun.sh/blog' }).allow).toBe(false);
  expect(guard(off, 'mcp__playwright__browser_navigate', { url: 'https://bun.sh' }).allow).toBe(false);
  expect(guard(off, NETWORK_ASK, { host: 'registry.npmjs.org' }).allow).toBe(false);
  expect(guard(off, 'mcp__playwright__browser_navigate', { url: 'http://localhost:5173' }).allow).toBe(true);
});

test('with a list of sites, only those open and search stays closed', () => {
  const listed = at(['bun.sh', '*.github.com']);
  expect(guard(listed, 'WebFetch', { url: 'https://bun.sh/blog' }).allow).toBe(true);
  expect(guard(listed, 'WebFetch', { url: 'https://api.github.com/repos' }).allow).toBe(true);
  expect(guard(listed, 'WebFetch', { url: 'https://example.com' }).allow).toBe(false);
  expect(guard(listed, 'WebSearch', { query: 'bun' }).allow).toBe(false);
});

test('with the internet open, nothing on the web is refused', () => {
  expect(guard(at(null), 'WebSearch', { query: 'bun' }).allow).toBe(true);
  expect(guard(at(null), 'WebFetch', { url: 'https://example.com' }).allow).toBe(true);
});

test('the browser is given only this machine and the listed sites', () => {
  expect(browserOrigins([])).toEqual(['http://localhost:*', 'https://localhost:*', 'http://127.0.0.1:*', 'https://127.0.0.1:*']);
  expect(browserOrigins(['bun.sh'])).toContain('https://bun.sh:*');
});
