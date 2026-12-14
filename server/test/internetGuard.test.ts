import { expect, test } from 'bun:test';
import { blockedOrigins, browserOrigins, guard, hostAllowed, hostRuleMatches } from '../src/flows/policy.js';
import { serverPort } from '../src/platform/http.js';
import { NETWORK_ASK } from '../src/agents/adapters/types.js';

const at = (hosts: string[] | null) => ({ cwd: '/work', readOnly: false, hosts });

test('with the internet off, search, page reads, the browser and the shell all stay on this machine', () => {
  const off = at([]);
  expect(guard(off, 'WebSearch', { query: 'bun' }).allow).toBe(false);
  expect(guard(off, 'WebFetch', { url: 'https://bun.sh/blog' }).allow).toBe(false);
  expect(guard(off, 'mcp__playwright__browser_navigate', { url: 'https://bun.sh' }).allow).toBe(false);
  expect(guard(off, NETWORK_ASK, { host: 'registry.npmjs.org' }).allow).toBe(false);
  expect(guard(off, 'mcp__playwright__browser_navigate', { url: 'http://localhost:5173' }).allow).toBe(false);
  expect(guard({ ...off, localPorts: () => [5173] }, 'mcp__playwright__browser_navigate', { url: 'http://localhost:5173' }).allow).toBe(true);
});

test('this machine opens port by port, and DuckDock itself stays closed whatever the list says', () => {
  const own = `127.0.0.1:${serverPort()}`;
  expect(guard(at(['localhost:5432']), NETWORK_ASK, { host: '127.0.0.1:5432' }).allow).toBe(true);
  expect(guard(at(['localhost:5432']), NETWORK_ASK, { host: '127.0.0.1:5433' })).toEqual(expect.objectContaining({ allow: false, host: 'localhost:5433' }));
  expect(guard(at(['localhost:*']), 'WebFetch', { url: 'http://[::1]:8080/' }).allow).toBe(true);
  for (const hosts of [['localhost:*'], [`localhost:${serverPort()}`], null]) {
    const refused = guard(at(hosts), NETWORK_ASK, { host: own });
    expect(refused.allow).toBe(false);
    expect(refused.host).toBeUndefined();
    expect(guard(at(hosts), 'WebFetch', { url: `http://localhost:${serverPort()}/api/state` }).allow).toBe(false);
    expect(guard(at(hosts), 'WebFetch', { url: 'http://localhost:4401/' }).allow).toBe(false);
  }
  expect(guard(at(null), NETWORK_ASK, { host: 'localhost' }).allow).toBe(false);
  expect(hostAllowed(own, ['localhost:*'])).toBe(false);
  expect(hostRuleMatches(own, 'localhost:*')).toBe(false);
  expect(hostRuleMatches('localhost:3000', 'localhost:3000')).toBe(true);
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
  expect(browserOrigins([])).toEqual([]);
  expect(browserOrigins([], [5173])).toEqual(['http://localhost:5173', 'https://localhost:5173', 'http://127.0.0.1:5173', 'https://127.0.0.1:5173']);
  expect(browserOrigins(['localhost:*'])).toContain('http://127.0.0.1:*');
  expect(blockedOrigins()).toContain(`http://127.0.0.1:${serverPort()}`);
  expect(browserOrigins(['bun.sh'])).toContain('https://bun.sh:*');
});
