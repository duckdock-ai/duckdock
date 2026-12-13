import { execFileSync } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, userInfo } from 'node:os';
import { dirname, join } from 'node:path';
import { home, profile, root, say, type Placed } from './env.js';
import { Expected } from './output.js';

export interface ServiceState { installed: boolean; running: boolean; pid: number | null; file: string; manager: string }
interface Manager {
  name: string;
  file: () => string;
  definition: (place: Placed) => string;
  install: (place: Placed) => void;
  uninstall: () => void;
  start: () => void;
  stop: () => void;
  state: () => ServiceState;
}

const RESTART_DELAY_S = 10;
const suffix = () => (profile() ? `-${profile()}` : '');
const serviceLogs = () => ({ out: join(home(), 'logs', 'server.log'), err: join(home(), 'logs', 'server.err.log') });
export const serviceLogFiles = serviceLogs;
const entry = join(root, 'cli', 'bin', 'duckdock.mjs');
const environment = (place: Placed): Record<string, string> => ({
  DUCKDOCK_HOME: home(), DUCKDOCK_PORT: String(place.port), DUCKDOCK_WEB_PORT: String(place.web_port), DUCKDOCK_HOST: place.host,
  ...(profile() ? { DUCKDOCK_PROFILE: profile() } : {}), PATH: process.env.PATH ?? '', HOME: homedir(),
});
const sh = (cmd: string, args: string[]) => execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'] });
const quiet = (cmd: string, args: string[]) => { try { return sh(cmd, args); } catch { return null; } };
const xml = (text: string) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;');

function launchd(): Manager {
  const name = `ai.duckdock.server${suffix().replace('-', '.')}`;
  const domain = `gui/${userInfo().uid}`;
  const file = () => join(homedir(), 'Library', 'LaunchAgents', `${name}.plist`);
  const definition = (place: Placed) => {
    const logs = serviceLogs();
    const env = Object.entries(environment(place)).map(([k, v]) => `    <key>${xml(k)}</key><string>${xml(v)}</string>`).join('\n');
    return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>${name}</string>
  <key>ProgramArguments</key><array><string>${xml(process.execPath)}</string><string>${xml(entry)}</string><string>server</string><string>run</string></array>
  <key>WorkingDirectory</key><string>${xml(root)}</string>
  <key>EnvironmentVariables</key><dict>
${env}
  </dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ProcessType</key><string>Interactive</string>
  <key>ThrottleInterval</key><integer>${RESTART_DELAY_S}</integer>
  <key>StandardOutPath</key><string>${xml(logs.out)}</string>
  <key>StandardErrorPath</key><string>${xml(logs.err)}</string>
</dict></plist>
`;
  };
  const state = (): ServiceState => {
    const printed = quiet('launchctl', ['print', `${domain}/${name}`]);
    const pid = printed?.match(/^\s*pid = (\d+)/m)?.[1];
    return { installed: existsSync(file()), running: printed !== null && /^\s*state = running/m.test(printed), pid: pid ? Number(pid) : null, file: file(), manager: 'launchd' };
  };
  const stop = () => { quiet('launchctl', ['bootout', `${domain}/${name}`]); };
  return {
    name, file, definition, state, stop,
    install(place) { mkdirSync(dirname(file()), { recursive: true }); writeFileSync(file(), definition(place), { mode: 0o644 }); },
    uninstall() { stop(); rmSync(file(), { force: true }); },
    start() { if (quiet('launchctl', ['print', `${domain}/${name}`]) === null) sh('launchctl', ['bootstrap', domain, file()]); else sh('launchctl', ['kickstart', `${domain}/${name}`]); },
  };
}

function systemd(): Manager {
  const name = `duckdock-server${suffix()}.service`;
  const file = () => join(homedir(), '.config', 'systemd', 'user', name);
  const user = (...args: string[]) => sh('systemctl', ['--user', ...args]);
  const definition = (place: Placed) => `[Unit]
Description=DuckDock server${profile() ? ` (${profile()})` : ''}
After=network-online.target
Wants=network-online.target

[Service]
ExecStart=${process.execPath} ${entry} server run
WorkingDirectory=${root}
${Object.entries(environment(place)).map(([k, v]) => `Environment="${k}=${v.replaceAll('"', '\\"')}"`).join('\n')}
Restart=always
RestartSec=${RESTART_DELAY_S}
KillMode=mixed
SuccessExitStatus=0 143

[Install]
WantedBy=default.target
`;
  return {
    name, file, definition,
    install(place) { mkdirSync(dirname(file()), { recursive: true }); writeFileSync(file(), definition(place)); user('daemon-reload'); user('enable', name); },
    uninstall() { quiet('systemctl', ['--user', 'disable', '--now', name]); rmSync(file(), { force: true }); quiet('systemctl', ['--user', 'daemon-reload']); },
    start() { user('start', name); },
    stop() { quiet('systemctl', ['--user', 'stop', name]); },
    state() {
      const pid = Number(quiet('systemctl', ['--user', 'show', '-p', 'MainPID', '--value', name])?.trim() ?? 0);
      return { installed: existsSync(file()), running: quiet('systemctl', ['--user', 'is-active', name])?.trim() === 'active', pid: pid || null, file: file(), manager: 'systemd' };
    },
  };
}

const MANAGERS: Partial<Record<NodeJS.Platform, () => Manager>> = { darwin: launchd, linux: systemd };
export function manager(): Manager {
  const make = MANAGERS[process.platform];
  if (!make) throw new Expected(`DuckDock has no background service for ${process.platform} yet. Run it in a terminal: ${say('server run')}`);
  return make();
}
export const drifted = (m: Manager, place: Placed) => existsSync(m.file()) && readFileSync(m.file(), 'utf8') !== m.definition(place);
