import { afterAll, beforeAll, expect, test } from 'bun:test';
import { z } from 'zod';
import { repository } from './kit/git.js';
import { startInstance, type Instance } from './kit/instance.js';

const TEST_WITHIN_MS = 30_000;
const fileShape = z.object({ id: z.string() });
const PAGE_WITH_SCRIPT = '<!doctype html><script>fetch("/api/state")</script>';
const DRAWING_WITH_SCRIPT = '<svg xmlns="http://www.w3.org/2000/svg"><script>fetch("/api/state")</script></svg>';

let dock: Instance;
let projectId = '';
beforeAll(async () => {
  dock = await startInstance();
  projectId = (await dock.call('project.create', { repo_path: repository({ 'a.txt': 'a' }) }, z.object({ id: z.string() }))).id;
}, TEST_WITHIN_MS);
afterAll(async () => { await dock.stop(); });

const kept = (name: string, mime: string, text: string) => dock.call('file.upload', { project_id: projectId, name, mime, data: Buffer.from(text).toString('base64') }, fileShape);
const served = async (name: string, mime: string, text: string) => dock.raw(`/api/projects/${projectId}/files/${(await kept(name, mime, text)).id}`);

test('a kept page or drawing is downloaded in a sandbox, never opened as a page of DuckDock', async () => {
  for (const answer of [await served('report.html', 'text/html', PAGE_WITH_SCRIPT), await served('shot.svg', 'image/svg+xml', DRAWING_WITH_SCRIPT)]) {
    expect(answer.headers.get('content-security-policy')).toMatch(/(^|[;,]\s*)sandbox(;|,|$)/);
    expect(answer.headers.get('x-content-type-options')).toBe('nosniff');
    expect(answer.headers.get('content-disposition')).toStartWith('attachment;');
  }
}, TEST_WITHIN_MS);

test('a kept picture still opens in place, sandboxed and never sniffed', async () => {
  const answer = await served('chair.png', 'image/png', '<script>alert(1)</script>');
  expect(answer.headers.get('content-type')).toBe('image/png');
  expect(answer.headers.get('content-disposition')).toStartWith('inline;');
  expect(answer.headers.get('content-security-policy')).toMatch(/(^|[;,]\s*)sandbox(;|,|$)/);
  expect(answer.headers.get('x-content-type-options')).toBe('nosniff');
}, TEST_WITHIN_MS);

test('a type that only names a picture before other words is not taken for one', async () => {
  const answer = await served('page.png', 'text/html; image/png', PAGE_WITH_SCRIPT);
  expect(answer.headers.get('content-disposition')).toStartWith('attachment;');
}, TEST_WITHIN_MS);

test('no other page can put DuckDock in a frame', async () => {
  for (const path of ['/healthz', '/api/state', `/api/projects/${projectId}/files/none`]) {
    const answer = await dock.raw(path);
    expect(answer.headers.get('x-frame-options')).toBe('SAMEORIGIN');
    expect(answer.headers.get('content-security-policy') ?? '').toContain("frame-ancestors 'self'");
  }
}, TEST_WITHIN_MS);
