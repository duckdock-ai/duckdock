import { afterAll, beforeAll, expect, test } from 'bun:test';
import { join } from 'node:path';
import { MCP_CALL_MS, mcpTools } from '../src/agents/adapters/duckdock/mcpTools.js';
import { appPolicy, NO_CSP, shownAppOf, uiResourceOf, withPolicy } from '../src/agents/mcpApps.shared.js';
import { keptApp } from '../src/platform/appViews.js';
import { startApp, type App } from './kit/app.js';

const TEST_WITHIN_MS = 20_000;
const FIXTURE = join(import.meta.dir, 'kit', 'fixtures', 'stdio-mcp', 'app.ts');
let dock: App;
beforeAll(async () => { dock = await startApp(); }, TEST_WITHIN_MS);
afterAll(async () => { await dock.stop(); });

test('a tool that declares a view brings the view with its result, and a tool without one does not', async () => {
  const link = await mcpTools({ yard: { command: process.execPath, args: [FIXTURE], env: {} } }, { PATH: process.env.PATH ?? '' }, MCP_CALL_MS);
  try {
    expect(link.failed).toEqual([]);
    const signal = new AbortController().signal;
    const viewed = await link.tools.find((one) => one.guardName === 'mcp__yard__heap_view')?.run({ items: 3 }, signal);
    expect(viewed?.text).toBe('heap_view: 740 items');
    expect(viewed?.app?.uri).toBe('ui://yard/heap.html');
    expect(viewed?.app?.html).toContain('<h1>The heap</h1>');
    expect(viewed?.app?.csp).toEqual({ connectDomains: ['https://api.example.com'], resourceDomains: ['https://cdn.example.com'], frameDomains: [], baseUriDomains: [] });
    expect(viewed?.app?.input).toEqual({ items: 3 });
    expect(viewed?.app?.result).toEqual({ content: [{ type: 'text', text: 'heap_view: 740 items' }], structuredContent: { items: 740 } });
    const counted = await link.tools.find((one) => one.guardName === 'mcp__yard__heap_count')?.run({}, signal);
    expect(counted?.app).toBeUndefined();
  } finally { await link.close(); }
}, TEST_WITHIN_MS);

test('only a ui:// resource named in the tool\'s _meta is a view, the current key first and the older one after', () => {
  expect(uiResourceOf({ ui: { resourceUri: 'ui://a/view.html' }, 'ui/resourceUri': 'ui://b/old.html' })).toBe('ui://a/view.html');
  expect(uiResourceOf({ 'ui/resourceUri': 'ui://b/old.html' })).toBe('ui://b/old.html');
  expect(uiResourceOf({ ui: { resourceUri: 'https://example.com/page.html' } })).toBeNull();
  expect(uiResourceOf(null)).toBeNull();
});

test('a view runs under a policy that allows only the domains it declared, and nothing to reach out by default', () => {
  const policy = appPolicy(NO_CSP);
  expect(policy).toContain("default-src 'none'");
  expect(policy).toContain("connect-src 'none'");
  expect(policy).toContain("frame-src 'none'");
  expect(policy).toContain("script-src 'unsafe-inline'");
  const placed = withPolicy('<html><head><title>x</title></head><body></body></html>', { ...NO_CSP, connectDomains: ['https://api.example.com'] });
  expect(placed).toStartWith(`<html><head><meta http-equiv="Content-Security-Policy" content="default-src 'none'`);
  expect(placed).toContain('connect-src https://api.example.com;');
  expect(withPolicy('<p>bare</p>', NO_CSP)).toMatch(/^<!doctype html><html><head><meta [^>]+><\/head><body><p>bare<\/p><\/body><\/html>$/);
  expect(withPolicy('<html lang="en"><body>x</body></html>', NO_CSP)).toMatch(/^<html lang="en"><head><meta [^>]+><\/head><body>/);
});

test('a kept view is served as a sandboxed download, and only DuckDock\'s own view address is ever shown', async () => {
  const shown = keptApp({ uri: 'ui://yard/heap.html', html: '<p>heap</p>', csp: NO_CSP, input: { items: 3 }, result: { content: [] } });
  expect(shownAppOf(shown)).toEqual(shown);
  const served = await dock.raw(shown.src);
  expect(served.status).toBe(200);
  expect(served.headers.get('content-type')).toStartWith('text/html');
  expect(served.headers.get('content-disposition')).toStartWith('attachment');
  expect(served.headers.get('content-security-policy')).toContain('sandbox');
  expect(await served.text()).toBe('<p>heap</p>');
  expect((await dock.raw('/api/app-views/..%2Fduckdock.db')).status).toBe(404);
  expect(shownAppOf({ ...shown, src: 'https://example.com/view.html' })).toBeNull();
  expect(shownAppOf({ ...shown, src: '/api/files/x.png' })).toBeNull();
  expect(shown.src).toMatch(/^\/api\/app-views\/[\w-]+\.html$/);
}, TEST_WITHIN_MS);
