import { existsSync, mkdirSync, writeFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { CommandError, define, mayManage, type Actor } from '../platform/command.js';
import { DUCKDOCK_HOME } from '../platform/home.js';
import { LOOPBACK, askedPort, webPort } from '../platform/http.js';
import { m } from '../platform/i18n.js';
import { loginStart, recordedLaunch, serviceEnvironment, type Launch } from './startAtLogin.js';

const PLACE_FILE = 'service.json';

function placeNow() {
  const host = process.env.DUCKDOCK_HOST ?? LOOPBACK;
  const allowed = process.env.DUCKDOCK_ALLOWED_HOSTS ?? '';
  return { port: askedPort(), web_port: webPort(), host, allowed_hosts: allowed };
}

function launchNow(): Launch | null {
  const recorded = recordedLaunch(DUCKDOCK_HOME);
  if (!recorded || !recorded.args[0] || !existsSync(recorded.args[0])) return null;
  const place = placeNow();
  const env = { DUCKDOCK_PORT: String(place.port), DUCKDOCK_WEB_PORT: String(place.web_port), DUCKDOCK_HOST: place.host, ...(place.allowed_hosts ? { DUCKDOCK_ALLOWED_HOSTS: place.allowed_hosts } : {}) };
  const profile = process.env.DUCKDOCK_PROFILE ?? '';
  return { program: recorded.program, args: recorded.args, cwd: recorded.cwd, env: serviceEnvironment(DUCKDOCK_HOME, env, profile, recorded.path), logs: { out: join(DUCKDOCK_HOME, 'logs', 'server.log'), err: join(DUCKDOCK_HOME, 'logs', 'server.err.log') }, profile };
}

const starter = () => loginStart(process.env.DUCKDOCK_PROFILE ?? '', DUCKDOCK_HOME);

function mustManage(actor: Actor) {
  if (!mayManage(actor)) throw new CommandError('forbidden', m().needManage);
}

export const startAtLoginGet = define({
  name: 'startAtLogin.get', effect: 'read', description: 'Whether DuckDock starts by itself when the person logs in to this computer, and whether this installation can do that.',
  input: z.object({}),
  run: () => {
    const start = starter();
    const available = start !== null && launchNow() !== null;
    return { available, enabled: available && start.state().installed, manager: start?.manager ?? null };
  },
});

export const startAtLoginSet = define({
  name: 'startAtLogin.set', effect: 'write', lead: 'ask', description: 'Start DuckDock by itself when the person logs in to this computer, or stop doing that. A DuckDock that runs now keeps running either way.',
  input: z.object({ enabled: z.boolean() }),
  run: ({ enabled }, actor) => {
    mustManage(actor);
    const start = starter();
    const launch = launchNow();
    if (!start || !launch) throw new CommandError('conflict', m().startAtLoginUnavailable);
    if (!enabled) { start.disable(); return { enabled: false }; }
    mkdirSync(DUCKDOCK_HOME, { recursive: true });
    writeFileSync(join(DUCKDOCK_HOME, PLACE_FILE), `${JSON.stringify(placeNow(), null, 2)}\n`);
    start.enable(launch);
    return { enabled: true };
  },
});
