import { indexStatus } from '../knowledge/embeddings.js';
import { knowledgeDocumentRead, knowledgeDocuments, knowledgeDocumentsList, knowledgeEmbedders, knowledgeVectors } from '../knowledge/indexCommands.js';
import { documentOriginal } from '../knowledge/documents.js';
import { typeOfPicture } from '../knowledge/pictureFiles.js';
import { searchKnowledge } from '../knowledge/search.js';
import { readFile } from 'node:fs/promises';
import { join } from 'node:path';
import type { Hono } from 'hono';
import { artifactsDir, listArtifacts } from '../flows/browser.js';
import { chatImagesDir } from '../chat/chatTurn.js';
import { getTask, listMemoryVersions } from '../db.js';
import { shownSource, sourcedPages } from '../knowledge/pageSource.js';
import { fileType, filesDir, isFileName } from '../platform/files.js';
import { appViewsDir, isAppViewName } from '../platform/appViews.js';
import { HTTP, body, command, storedContent, type Ctx, type Env } from '../platform/http.js';
import { MemoryConflict } from '../knowledge/memory.js';
import { diagramArrange, diagramEdit, diagramRestore } from '../knowledge/diagramCommands.js';
import { assistRewrite, fileSave, memoryPlace, memoryConfirm, memoryDiscard, memoryRemove, memorySave } from '../knowledge/memoryCommands.js';
import { isAttachedName, isPictureName, shownName } from '../chat/attached.shared.js';

const ATTACHED_TEXT_TYPE = 'text/plain; charset=utf-8';
const APP_VIEW_TYPE = 'text/html; charset=utf-8';
import { areaPropertiesSet, pagePropsSet } from '../knowledge/pageProperties.js';

const KEPT_A_DAY = 'private, max-age=86400';
const KEPT_AN_HOUR = 'private, max-age=3600';

async function picture(c: Ctx, dir: () => string, name: string, named = isFileName): Promise<Response> {
  if (!named(name)) return c.notFound();
  const type = isPictureName(name) ? fileType(name) : ATTACHED_TEXT_TYPE;
  try { return c.body(await readFile(join(dir(), name)), HTTP.ok, storedContent(type, shownName(name), KEPT_A_DAY)); } catch { return c.notFound(); }
}

const DOCUMENT_TYPES: Readonly<Record<string, string>> = { pdf: 'application/pdf' };
const OTHER_FILE = 'application/octet-stream';
async function original(c: Ctx, projectId: string, path: string): Promise<Response> {
  const found = await documentOriginal(projectId, path);
  if (!found) return c.notFound();
  const type = typeOfPicture(path) || DOCUMENT_TYPES[found.item.format] || OTHER_FILE;
  return c.body(new Uint8Array(found.bytes), HTTP.ok, storedContent(type, path.split('/').at(-1) ?? path, KEPT_AN_HOUR));
}

export function knowledgeRoutes(app: Hono<Env>): void {
  app.get('/api/projects/:id/memory', (c) => c.json(sourcedPages(c.req.param('id'))));
  app.get('/api/knowledge/embedders', async (c) => command(c, knowledgeEmbedders, { connection_id: c.req.query('connection') ?? '' }));
  app.post('/api/knowledge/vectors', async (c) => command(c, knowledgeVectors, await body(c)));
  app.get('/api/projects/:id/knowledge/documents', (c) => command(c, knowledgeDocumentsList, { project_id: c.req.param('id') }));
  app.put('/api/projects/:id/knowledge/documents', async (c) => command(c, knowledgeDocuments, { ...(await body(c)), project_id: c.req.param('id') }));
  app.post('/api/projects/:id/knowledge/documents/read', async (c) => command(c, knowledgeDocumentRead, { ...(await body(c)), project_id: c.req.param('id') }));
  app.get('/api/projects/:id/knowledge/documents/original', (c) => original(c, c.req.param('id'), c.req.query('path') ?? ''));
  app.get('/api/projects/:id/memory/index', (c) => c.json(indexStatus(c.req.param('id'))));
  app.get('/api/projects/:id/memory/search', async (c) => { const { found, note } = await searchKnowledge(c.req.param('id'), c.req.query('q') ?? '', { sources: ['pages'] }); return c.json({ note, found: found.map((f) => ({ id: f.ref, section: f.section, heading: f.heading })) }); });
  app.post('/api/projects/:id/memory', async (c) => {
    const input = { ...(await body(c)), project_id: c.req.param('id') };
    try { return await command(c, memorySave, input); }
    catch (e) { if (e instanceof MemoryConflict) return c.json({ error: e.message, current: e.current }, HTTP.conflict); throw e; }
  });
  app.patch('/api/memory/:id/place', async (c) => command(c, memoryPlace, { ...(await body(c)), id: c.req.param('id') }));
  app.put('/api/memory/:id/properties', async (c) => command(c, areaPropertiesSet, { ...(await body(c)), id: c.req.param('id') }));
  app.patch('/api/memory/:id/props', async (c) => command(c, pagePropsSet, { props: await body(c), id: c.req.param('id') }));
  app.get('/api/memory/:id/versions', (c) => c.json(listMemoryVersions(c.req.param('id')).map((v) => ({ ...v, source: shownSource(v) }))));
  app.post('/api/memory/:id/confirm', (c) => command(c, memoryConfirm, { id: c.req.param('id') }));
  app.post('/api/memory/:id/discard', (c) => command(c, memoryDiscard, { id: c.req.param('id') }));
  app.delete('/api/memory/:id', (c) => command(c, memoryRemove, { id: c.req.param('id') }));
  app.post('/api/memory/:id/diagram', async (c) => command(c, diagramEdit, { ...(await body(c)), id: c.req.param('id') }));
  app.post('/api/memory/:id/diagram/restore', async (c) => command(c, diagramRestore, { ...(await body(c)), id: c.req.param('id') }));
  app.put('/api/memory/:id/layout', async (c) => command(c, diagramArrange, { ...(await body(c)), id: c.req.param('id') }));

  app.post('/api/files', async (c) => command(c, fileSave, await body(c)));
  app.get('/api/files/:name', (c) => picture(c, filesDir, c.req.param('name')));
  app.get('/api/chat-images/:name', (c) => picture(c, chatImagesDir, c.req.param('name'), isAttachedName));
  app.get('/api/app-views/:name', async (c) => {
    const name = c.req.param('name');
    if (!isAppViewName(name)) return c.notFound();
    try { return c.body(await readFile(join(appViewsDir(), name)), HTTP.ok, storedContent(APP_VIEW_TYPE, name, KEPT_A_DAY)); } catch { return c.notFound(); }
  });

  app.post('/api/assist/rewrite', async (c) => command(c, assistRewrite, await body(c)));

  app.get('/api/tasks/:id/artifacts', (c) => c.json(getTask(c.req.param('id')) ? listArtifacts(c.req.param('id')) : []));
  app.get('/api/tasks/:id/artifacts/:name', async (c) => {
    const name = c.req.param('name');
    if (!getTask(c.req.param('id')) || !listArtifacts(c.req.param('id')).some((a) => a.name === name)) return c.notFound();
    const body = await readFile(join(artifactsDir(c.req.param('id')), name));
    return c.body(body, HTTP.ok, storedContent(name.toLowerCase().endsWith('.png') ? 'image/png' : 'image/jpeg', name, KEPT_AN_HOUR));
  });
}
