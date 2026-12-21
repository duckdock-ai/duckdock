import { leadCommands, leadModels } from '../chat/leadSetup.js';
import { leadProbe } from '../chat/chat.js';
import type { Hono } from 'hono';
import { serviceAuthorize, serviceAuthorized, serviceCheck, serviceConnect, serviceDelete, serviceList, serviceUpdate } from '../services/serviceCommands.js';
import { agentCreate, agentDelete, agentTakeDefaultPrompt, agentUpdate } from '../agents/agentCommands.js';
import { accountAt, accounts } from '../people/auth.js';
import { getConnection, getProject } from '../db.js';
import { connectionCheck, connectionCosts, connectionCreate, connectionUsage, endpointModels, providerList, connectionDelete, connectionUpdate, signInCancel, signInInput, signInStart } from '../agents/connectionCommands.js';
import { CommandError, run } from '../platform/command.js';
import { HTTP, body, command, type Env } from '../platform/http.js';
import { m } from '../platform/i18n.js';
import { escapeMarkup } from '../platform/markup.js';
import { z } from 'zod';
import { listModels } from '../agents/models.js';
import { setupCheck, setupKnowledge, setupRead } from '../admin/setup.js';
import { RECHECK_PARAM } from '../admin/setup.shared.js';
import { hostCliConnect, hostDeviceCancel, hostDevicePoll, hostDeviceStart, hostOptions } from '../services/hostCommands.js';
import { hostRepositories } from '../services/hostRepos.js';
import { slashMenu } from '../chat/slashMenu.js';
import { toolServerCheck, toolServerCreate, toolServerDelete, toolServerUpdate } from '../agents/toolServerCommands.js';

const CLOSE_AFTER_MS = 2500;

export function setupRoutes(app: Hono<Env>): void {
  app.get('/api/setup', (c) => command(c, setupRead, { recheck: c.req.query(RECHECK_PARAM) === String(true) }));
  app.get('/api/projects/:id/setup/knowledge', (c) => command(c, setupKnowledge, { project_id: c.req.param('id') }));
  app.post('/api/setup/check', async (c) => command(c, setupCheck, await c.req.json()));
  app.get('/api/projects/:id/chat/commands', async (c) => {
    const project = getProject(c.req.param('id'));
    if (!project) return c.json({ error: m().chatNoProject }, HTTP.notFound);
    try { return c.json(await leadCommands(project, (place) => leadProbe(project, place))); }
    catch (e) { return c.json({ error: e instanceof Error ? e.message : String(e) }, HTTP.upstream); }
  });
  app.get('/api/chat/slash', (c) => c.json(slashMenu()));
  app.get('/api/chat/models', async (c) => {
    try { return c.json(await leadModels()); }
    catch (e) { return c.json({ error: e instanceof Error ? e.message : String(e) }, HTTP.upstream); }
  });
  app.get('/api/models', async (c) => {
    try { return c.json(await listModels(c.req.query('runtime') ?? 'claude-code', c.req.query('connection') || null)); }
    catch (e) { return c.json({ error: e instanceof Error ? e.message : String(e) }, HTTP.upstream); }
  });

  app.get('/api/auth', async (c) => { const at = getConnection(c.req.query('connection') ?? null); return c.json(at?.config_dir ? [await accountAt('claude', at.config_dir)] : await accounts()); });
  app.post('/api/auth/:provider/login', (c) => command(c, signInStart, { provider: c.req.param('provider'), connection_id: c.req.query('connection') }));
  app.post('/api/auth/:provider/input', async (c) => command(c, signInInput, { ...(await body(c)), provider: c.req.param('provider'), connection_id: c.req.query('connection') }));
  app.delete('/api/auth/:provider/login', (c) => command(c, signInCancel, { provider: c.req.param('provider'), connection_id: c.req.query('connection') }));

  app.post('/api/agents', async (c) => command(c, agentCreate, await c.req.json()));
  app.patch('/api/agents/:id', async (c) => command(c, agentUpdate, { ...(await body(c)), id: c.req.param('id') }));
  app.delete('/api/agents/:id', (c) => command(c, agentDelete, { id: c.req.param('id') }));
  app.post('/api/agents/:id/default-prompt', (c) => command(c, agentTakeDefaultPrompt, { id: c.req.param('id') }));

  app.get('/api/model-providers', (c) => command(c, providerList, {}));
  app.get('/api/services', (c) => command(c, serviceList, {}));
  app.post('/api/services', async (c) => command(c, serviceConnect, await c.req.json()));
  app.patch('/api/services/:id', async (c) => command(c, serviceUpdate, { ...(await body(c)), id: c.req.param('id') }));
  app.post('/api/services/:id/authorize', async (c) => command(c, serviceAuthorize, { ...(await body(c)), id: c.req.param('id') }));
  app.get('/api/oauth/callback', async (c) => {
    const page = (title: string, text: string) => `<!doctype html><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1"><title>DuckDock</title><body style="margin:0;min-height:100vh;display:grid;place-items:center;font:15px/1.5 -apple-system,BlinkMacSystemFont,'Segoe UI',sans-serif;background:Canvas;color:CanvasText;color-scheme:light dark"><main style="max-width:26rem;padding:2rem;text-align:center"><h1 style="font-size:1.25rem;margin:0 0 .5rem">${escapeMarkup(title)}</h1><p style="margin:0 0 1.5rem;opacity:.75">${escapeMarkup(text)}</p><button onclick="window.close()" style="font:inherit;padding:.5rem 1rem;border-radius:.5rem;border:1px solid currentColor;background:none;color:inherit;cursor:pointer">${escapeMarkup(m().oauthClose)}</button></main><script>setTimeout(()=>window.close(),${CLOSE_AFTER_MS})</script>`;
    try {
      const done = await run(serviceAuthorized, { code: c.req.query('code') ?? '', state: c.req.query('state') ?? '' }, c.get('actor'));
      return c.html(done.ok ? page('DuckDock', m().oauthDone(done.name)) : page(m().oauthFailed, done.detail));
    } catch (e) { if (e instanceof CommandError || e instanceof z.ZodError) return c.html(page(m().oauthFailed, c.req.query('error_description') ?? c.req.query('error') ?? e.message), HTTP.invalid); throw e; }
  });
  app.post('/api/services/:id/check', (c) => command(c, serviceCheck, { id: c.req.param('id') }));
  app.get('/api/hosts/:service/options', (c) => command(c, hostOptions, { service: c.req.param('service'), site: c.req.query('site') }));
  app.post('/api/hosts/:service/cli', async (c) => command(c, hostCliConnect, { ...(await body(c)), service: c.req.param('service') }));
  app.post('/api/hosts/:service/device', async (c) => command(c, hostDeviceStart, { ...(await body(c)), service: c.req.param('service') }));
  app.post('/api/hosts/device/:flow/poll', (c) => command(c, hostDevicePoll, { flow: c.req.param('flow') }));
  app.delete('/api/hosts/device/:flow', (c) => command(c, hostDeviceCancel, { flow: c.req.param('flow') }));
  app.get('/api/services/:id/repositories', (c) => command(c, hostRepositories, { id: c.req.param('id'), anew: c.req.query('anew') === '1' }));
  app.delete('/api/services/:id', (c) => command(c, serviceDelete, { id: c.req.param('id') }));
  app.post('/api/model-endpoints/models', async (c) => command(c, endpointModels, await c.req.json()));
  app.post('/api/connections', async (c) => command(c, connectionCreate, await c.req.json()));
  app.patch('/api/connections/:id', async (c) => command(c, connectionUpdate, { ...(await body(c)), id: c.req.param('id') }));
  app.delete('/api/connections/:id', (c) => command(c, connectionDelete, { id: c.req.param('id') }));
  app.get('/api/connections/:id/usage', (c) => command(c, connectionUsage, { id: c.req.param('id') }));
  app.get('/api/connections/:id/costs', (c) => command(c, connectionCosts, { id: c.req.param('id') }));
  app.post('/api/connections/:id/check', (c) => command(c, connectionCheck, { id: c.req.param('id') }));

  app.post('/api/tool-servers', async (c) => command(c, toolServerCreate, await c.req.json()));
  app.patch('/api/tool-servers/:id', async (c) => command(c, toolServerUpdate, { ...(await body(c)), id: c.req.param('id') }));
  app.delete('/api/tool-servers/:id', (c) => command(c, toolServerDelete, { id: c.req.param('id') }));
  app.post('/api/tool-servers/:id/check', (c) => command(c, toolServerCheck, { id: c.req.param('id') }));
}
