import { leftoversList, leftoversRemove } from '../projects/leftovers.js';
import { spendOfAgent, spendOfProject, spendOfTask, spendOfPeople } from '../projects/budget.js';
import type { Hono } from 'hono';
import { stopProjectChats } from '../chat/chat.js';
import { getProject, getTask } from '../db.js';
import { copyFile } from '../tasks/copyFiles.js';
import { nameOfPath, pictureTypeOf } from '../tasks/pictures.shared.js';
import { listSnapshots, trackedFiles } from '../platform/git.js';
import { readFile } from 'node:fs/promises';
import { HTTP, body, command, storedContent, type Ctx, type Env } from '../platform/http.js';
import { filePath, fileUpload, storedFile } from '../fields/inputFiles.js';
import { m } from '../platform/i18n.js';
import { sourceHosts } from '../admin/versionControl.js';
import { taskOpenCopy } from '../tasks/openCopy.js';
import { onProjectDelete, projectBranches, projectRepository, projectDelete, projectUpdate, sourceFolders, sourcePick } from '../projects/projectCommands.js';
import { projectCreate, projectImport } from '../admin/projectSetup.js';
import { skillCreate, skillDelete, skillEdit, skillEnable, skillFileRemove, skillFileWrite, skillHistory, skillImport, skillInspect, skillInstall, skillDiscard, skillList, skillPin, skillRollback, skillShow, skillSource } from '../knowledge/skillCommands.js';
import { github } from '../projects/sources.js';
import { snapshotRestore } from '../tasks/taskCommands.js';
import { exportProject, parseParts } from '../admin/transfer.js';

const FILES_FOUND = 8;
const KEPT_AN_HOUR = 'private, max-age=3600';
const words = (e: unknown) => (e instanceof Error ? e.message : String(e));

async function uploaded(c: Ctx) {
  const form = await c.req.formData();
  const file = form.get('file');
  if (!(file instanceof File)) return c.json({ error: m().noFileSent }, HTTP.invalid);
  return command(c, fileUpload, { project_id: c.req.param('id'), name: file.name, mime: file.type, data: new Uint8Array(await file.arrayBuffer()) });
}

async function sentFile(c: Ctx) {
  const projectId = c.req.param('id') ?? '';
  const file = storedFile(projectId, c.req.param('file') ?? '');
  if (!file) return c.notFound();
  return c.body(await readFile(filePath(projectId, file.id)), HTTP.ok, storedContent(file.mime, file.name, KEPT_AN_HOUR));
}

const COPY_FILE_PREFIX = /^\/api\/tasks\/[^/]+\/files\//;
const OTHER_FILE = 'application/octet-stream';
async function copyFileSent(c: Ctx) {
  const task = getTask(c.req.param('id') ?? '');
  let path: string;
  try { path = decodeURIComponent(c.req.path.replace(COPY_FILE_PREFIX, '')); } catch { return c.notFound(); }
  const file = task ? await copyFile(task, path) : null;
  if (!file) return c.notFound();
  return c.body(file.bytes, HTTP.ok, storedContent(pictureTypeOf(path) || OTHER_FILE, nameOfPath(path), KEPT_AN_HOUR));
}

export function projectRoutes(app: Hono<Env>): void {
  app.get('/api/tasks/:id/files/*', copyFileSent);
  app.post('/api/projects/:id/files', uploaded);
  app.get('/api/projects/:id/files/:file', sentFile);
  onProjectDelete(stopProjectChats);

  app.get('/api/fs', (c) => command(c, sourceFolders, { path: c.req.query('path') }));
  app.post('/api/fs/pick', async (c) => command(c, sourcePick, await body(c)));
  app.post('/api/tasks/:id/open-copy', (c) => command(c, taskOpenCopy, { id: c.req.param('id') }));
  app.get('/api/sources/hosts', (c) => command(c, sourceHosts, { path: c.req.query('path'), url: c.req.query('url') }));
  app.get('/api/github', async (c) => {
    try { return c.json(await github()); }
    catch (e) { return c.json({ error: words(e) }, HTTP.upstream); }
  });

  app.post('/api/projects', async (c) => command(c, projectCreate, await c.req.json()));
  app.get('/api/projects/:id/export', async (c) => {
    try {
      const archive = await exportProject(c.req.param('id'), parseParts(c.req.query('parts')));
      const file = `${archive.project.name.replace(/[^\w.-]+/g, '-') || 'project'}.duckdock.json`;
      return c.body(JSON.stringify(archive, null, 1), HTTP.ok, { 'content-type': 'application/json', 'content-disposition': `attachment; filename="${file}"` });
    } catch (e) { return c.json({ error: words(e) }, HTTP.notFound); }
  });
  app.post('/api/projects/import', async (c) => command(c, projectImport, await c.req.json()));
  app.get('/api/projects/:id/spend', (c) => command(c, spendOfProject, { project_id: c.req.param('id') }));
  app.get('/api/people/spend', (c) => command(c, spendOfPeople, {}));
  app.get('/api/tasks/:id/spend', (c) => command(c, spendOfTask, { task_id: c.req.param('id') }));
  app.get('/api/agents/:id/spend', (c) => command(c, spendOfAgent, { agent_id: c.req.param('id'), days: c.req.query('days') }));
  app.get('/api/projects/:id/repository', (c) => command(c, projectRepository, { id: c.req.param('id') }));
  app.get('/api/projects/:id/branches', (c) => command(c, projectBranches, { id: c.req.param('id') }));
  app.patch('/api/projects/:id', async (c) => command(c, projectUpdate, { ...(await body(c)), id: c.req.param('id') }));
  app.get('/api/leftovers', (c) => command(c, leftoversList, {}));
  app.delete('/api/leftovers/:id', (c) => command(c, leftoversRemove, { id: c.req.param('id') }));
  app.delete('/api/projects/:id', (c) => command(c, projectDelete, { id: c.req.param('id') }));

  app.get('/api/projects/:id/files', async (c) => {
    const project = getProject(c.req.param('id'));
    if (!project) return c.notFound();
    const asked = (c.req.query('query') ?? '').toLowerCase().split(/\s+/).filter(Boolean);
    const all = await trackedFiles(project).catch(() => []);
    return c.json(all.filter((path) => { const low = path.toLowerCase(); return asked.every((w) => low.includes(w)); }).slice(0, FILES_FOUND));
  });


  app.get('/api/projects/:id/snapshots', async (c) => {
    const project = getProject(c.req.param('id'));
    if (!project) return c.json({ error: m().projectMissing }, HTTP.notFound);
    try { return c.json(await listSnapshots(project)); }
    catch (e) { return c.json({ error: words(e) }, HTTP.failed); }
  });
  app.post('/api/projects/:id/snapshots/:snapshot/restore', (c) => command(c, snapshotRestore, { project_id: c.req.param('id'), id: c.req.param('snapshot') }));

  app.get('/api/skills', (c) => command(c, skillList, { project_id: c.req.query('project') }));
  app.get('/api/skills/:name', (c) => command(c, skillShow, { name: c.req.param('name'), project_id: c.req.query('project'), file: c.req.query('file') }));
  app.post('/api/skills', async (c) => command(c, skillCreate, await c.req.json()));
  app.post('/api/skills/inspect', async (c) => command(c, skillInspect, await c.req.json()));
  app.post('/api/skills/install', async (c) => command(c, skillInstall, await c.req.json()));
  app.delete('/api/skills/quarantine/:id', (c) => command(c, skillDiscard, { id: c.req.param('id') }));
  app.post('/api/skills/import', async (c) => command(c, skillImport, await c.req.json()));
  app.patch('/api/skill-sources/:source', async (c) => command(c, skillSource, { ...(await body(c)), source: c.req.param('source') }));
  app.patch('/api/skills/:name', async (c) => command(c, skillEnable, { ...(await body(c)), name: c.req.param('name') }));
  app.put('/api/skills/:name', async (c) => command(c, skillEdit, { ...(await body(c)), name: c.req.param('name') }));
  app.put('/api/skills/:name/file', async (c) => command(c, skillFileWrite, { ...(await body(c)), name: c.req.param('name') }));
  app.delete('/api/skills/:name/file', (c) => command(c, skillFileRemove, { name: c.req.param('name'), file: c.req.query('file') }));
  app.get('/api/skills/:name/history', (c) => command(c, skillHistory, { name: c.req.param('name') }));
  app.post('/api/skills/:name/pin', async (c) => command(c, skillPin, { ...(await body(c)), name: c.req.param('name') }));
  app.post('/api/skill-changes/:id/rollback', (c) => command(c, skillRollback, { id: Number(c.req.param('id')) }));
  app.delete('/api/skills/:name', (c) => command(c, skillDelete, { name: c.req.param('name') }));
}
