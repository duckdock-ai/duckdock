import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { CLI_ENTRY, loginStart, serviceEnvironment, type Launch, type RecordedLaunch, type StartState } from '../../../server/src/admin/startAtLogin.js';
import { home, launchRoot, placeEnv, profile, say, type Placed } from './env.js';
import { Expected } from './output.js';

export type ServiceState = StartState;
interface Manager {
  manager: string;
  file: () => string;
  definition: (place: Placed) => string;
  install: (place: Placed) => void;
  uninstall: () => void;
  start: () => void;
  stop: () => void;
  state: () => ServiceState;
}

const serviceLogs = () => ({ out: join(home(), 'logs', 'server.log'), err: join(home(), 'logs', 'server.err.log') });
export const serviceLogFiles = serviceLogs;
export const ownLaunch = (): RecordedLaunch => ({ program: process.execPath, args: [join(launchRoot(), CLI_ENTRY), 'server', 'run'], cwd: launchRoot(), path: process.env.PATH ?? '' });
export const launchOf = (place: Placed): Launch => {
  const own = ownLaunch();
  return { program: own.program, args: own.args, cwd: own.cwd, env: serviceEnvironment(home(), placeEnv(place), profile(), own.path), logs: serviceLogs(), profile: profile() };
};

export function manager(): Manager {
  const start = loginStart(profile(), home());
  if (!start) throw new Expected(`DuckDock has no background service for ${process.platform} yet. Run it in a terminal: ${say('server run')}`);
  return {
    manager: start.manager, file: start.file, start: start.start, stop: start.stop, state: start.state,
    definition: (place) => start.definition(launchOf(place)),
    install: (place) => start.enable(launchOf(place)),
    uninstall: () => { start.stop(); start.disable(); },
  };
}
export const drifted = (m: Manager, place: Placed) => existsSync(m.file()) && readFileSync(m.file(), 'utf8') !== m.definition(place);
