import { mode } from '../people/people.ee.js';
import { cpus, loadavg, totalmem } from 'node:os';
import type { Hono } from 'hono';
import { CommandError, commandNamed, commands, run, type Listed } from '../platform/command.js';
import { configGet, configSet, configUnset } from '../settings/config.js';
import { body, command, connectWith, localUrl, OPERATOR_MCP_PATH, refusal, type Ctx, type Env } from '../platform/http.js';
import { m } from '../platform/i18n.js';
import { MAX_TAIL_BYTES, tailLog } from '../admin/logfile.js';
import { availableMemory } from '../admin/machine.js';
import { backupCreate, operatorAccessGet, operatorAccessRotate, settingsSet } from '../admin/systemCommands.js';

const LOG_LINES = 200;

function operatorAccess(c: Ctx, cmd: typeof operatorAccessGet) {
  try {
    if (mode() === 'shared') return c.json({ own: true });
    const { key } = run(cmd, {}, c.get('actor'));
    const url = localUrl(OPERATOR_MCP_PATH);
    return c.json({ url, key, command: connectWith(url, key) });
  } catch (e) { if (e instanceof CommandError) return refusal(c, e); throw e; }
}

async function named(c: Ctx, then: (command: Listed) => unknown) {
  try {
    const name = c.req.param('name') ?? '';
    const command = commandNamed(name);
    if (!command) throw new CommandError('not_found', m().noSuchCommand(name));
    return c.json({ output: await then(command) ?? null });
  } catch (e) { if (e instanceof CommandError) return refusal(c, e); throw e; }
}

export function systemRoutes(app: Hono<Env>): void {
  app.get('/api/commands', (c) => c.json(commands().map(({ name, effect, description, lead, rules }) => ({ name, effect, description, lead, rules }))));
  app.get('/api/commands/:name', (c) => named(c, (command) => command.shape()));
  app.post('/api/commands/:name', async (c) => { const input = await body(c); return named(c, (command) => command.run(input, c.get('actor'))); });

  app.get('/api/config', (c) => command(c, configGet, { key: c.req.query('key') }));
  app.put('/api/config/:key', async (c) => command(c, configSet, { key: c.req.param('key'), value: String((await body(c)).value ?? '') }));
  app.delete('/api/config/:key', (c) => command(c, configUnset, { key: c.req.param('key') }));
  app.patch('/api/settings', async (c) => command(c, settingsSet, await c.req.json()));

  app.get('/api/logs', (c) => {
    const cursor = c.req.query('cursor');
    return c.json(tailLog(cursor === undefined ? null : Number(cursor), Number(c.req.query('limit') ?? LOG_LINES), Math.min(Number(c.req.query('max_bytes') ?? MAX_TAIL_BYTES), MAX_TAIL_BYTES)));
  });
  app.get('/api/machine', async (c) => c.json({ load: loadavg()[0], cpus: cpus().length, mem_total: totalmem(), mem_free: await availableMemory() }));

  app.post('/api/backup', (c) => command(c, backupCreate, {}));

  app.get('/api/operator-access', (c) => operatorAccess(c, operatorAccessGet));
  app.post('/api/operator-access/rotate', (c) => operatorAccess(c, operatorAccessRotate));
}
