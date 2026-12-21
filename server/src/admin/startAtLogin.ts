import { execFileSync, spawn } from 'node:child_process';
import { existsSync, mkdirSync, readFileSync, realpathSync, rmSync, writeFileSync } from 'node:fs';
import { homedir, userInfo } from 'node:os';
import { basename, dirname, join, resolve } from 'node:path';
import { z } from 'zod';
import { readJson } from '../platform/stored.js';

export interface Launch { program: string; args: string[]; cwd: string; env: Record<string, string>; logs: { out: string; err: string }; profile: string }
export interface StartState { installed: boolean; running: boolean; pid: number | null; file: string; manager: string }
export interface LoginStart {
  manager: string;
  file: () => string;
  definition: (launch: Launch) => string;
  enable: (launch: Launch) => void;
  disable: () => void;
  start: () => void;
  stop: () => void;
  state: () => StartState;
}

const RESTART_DELAY_S = 10;
const VERSIONS = 'versions';
export const CURRENT = 'current';
export const CLI_ENTRY = join('cli', 'bin', 'duckdock.mjs');

export function installRootOf(root: string): string | null {
  const versions = dirname(existsSync(root) ? realpathSync(root) : resolve(root));
  return basename(versions) === VERSIONS && existsSync(join(dirname(versions), CURRENT)) ? dirname(versions) : null;
}
export const launchRootOf = (root: string) => { const at = installRootOf(root); return at ? join(at, CURRENT) : resolve(root); };
const sh = (cmd: string, args: string[]) => execFileSync(cmd, args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true });
const quiet = (cmd: string, args: string[]) => { try { return sh(cmd, args); } catch { return null; } };
const xml = (text: string) => text.replaceAll('&', '&amp;').replaceAll('<', '&lt;').replaceAll('>', '&gt;').replaceAll('"', '&quot;');
const suffix = (profile: string) => (profile ? `-${profile}` : '');
const writeDefinition = (file: string, text: string) => { mkdirSync(dirname(file), { recursive: true }); writeFileSync(file, text, { mode: 0o644 }); };

function launchd(profile: string): LoginStart {
  const name = `ai.duckdock.server${suffix(profile).replace('-', '.')}`;
  const domain = `gui/${userInfo().uid}`;
  const file = () => join(homedir(), 'Library', 'LaunchAgents', `${name}.plist`);
  const definition = (launch: Launch) => {
    const env = Object.entries(launch.env).map(([k, v]) => `    <key>${xml(k)}</key><string>${xml(v)}</string>`).join('\n');
    const args = [launch.program, ...launch.args].map((a) => `<string>${xml(a)}</string>`).join('');
    return `<?xml version="1.0" encoding="UTF-8"?>
<!DOCTYPE plist PUBLIC "-//Apple//DTD PLIST 1.0//EN" "http://www.apple.com/DTDs/PropertyList-1.0.dtd">
<plist version="1.0"><dict>
  <key>Label</key><string>${name}</string>
  <key>ProgramArguments</key><array>${args}</array>
  <key>WorkingDirectory</key><string>${xml(launch.cwd)}</string>
  <key>EnvironmentVariables</key><dict>
${env}
  </dict>
  <key>RunAtLoad</key><true/>
  <key>KeepAlive</key><true/>
  <key>ProcessType</key><string>Interactive</string>
  <key>ThrottleInterval</key><integer>${RESTART_DELAY_S}</integer>
  <key>StandardOutPath</key><string>${xml(launch.logs.out)}</string>
  <key>StandardErrorPath</key><string>${xml(launch.logs.err)}</string>
</dict></plist>
`;
  };
  const loaded = () => quiet('launchctl', ['print', `${domain}/${name}`]);
  return {
    manager: 'launchd', file, definition,
    enable(launch) { writeDefinition(file(), definition(launch)); },
    disable() { rmSync(file(), { force: true }); },
    start() { if (loaded() === null) sh('launchctl', ['bootstrap', domain, file()]); else sh('launchctl', ['kickstart', `${domain}/${name}`]); },
    stop() { quiet('launchctl', ['bootout', `${domain}/${name}`]); },
    state() {
      const printed = loaded();
      const pid = printed?.match(/^\s*pid = (\d+)/m)?.[1];
      return { installed: existsSync(file()), running: printed !== null && /^\s*state = running/m.test(printed), pid: pid ? Number(pid) : null, file: file(), manager: 'launchd' };
    },
  };
}

function systemd(profile: string): LoginStart {
  const name = `duckdock-server${suffix(profile)}.service`;
  const file = () => join(homedir(), '.config', 'systemd', 'user', name);
  const user = (...args: string[]) => sh('systemctl', ['--user', ...args]);
  const quoted = (word: string) => (/^[\w./:@%+=,-]+$/.test(word) ? word : `"${word.replaceAll('\\', '\\\\').replaceAll('"', '\\"')}"`);
  const definition = (launch: Launch) => `[Unit]
Description=DuckDock server${profile ? ` (${profile})` : ''}
After=network-online.target
Wants=network-online.target

[Service]
ExecStart=${[launch.program, ...launch.args].map(quoted).join(' ')}
WorkingDirectory=${launch.cwd}
${Object.entries(launch.env).map(([k, v]) => `Environment="${k}=${v.replaceAll('\\', '\\\\').replaceAll('"', '\\"')}"`).join('\n')}
Restart=always
RestartSec=${RESTART_DELAY_S}
KillMode=mixed
SuccessExitStatus=0 143

[Install]
WantedBy=default.target
`;
  return {
    manager: 'systemd', file, definition,
    enable(launch) { writeDefinition(file(), definition(launch)); user('daemon-reload'); user('enable', name); },
    disable() { quiet('systemctl', ['--user', 'disable', name]); rmSync(file(), { force: true }); quiet('systemctl', ['--user', 'daemon-reload']); },
    start() { user('start', name); },
    stop() { quiet('systemctl', ['--user', 'stop', name]); },
    state() {
      const pid = Number(quiet('systemctl', ['--user', 'show', '-p', 'MainPID', '--value', name])?.trim() ?? 0);
      return { installed: existsSync(file()), running: quiet('systemctl', ['--user', 'is-active', name])?.trim() === 'active', pid: pid || null, file: file(), manager: 'systemd' };
    },
  };
}

export const RUN_FILE = 'server-run.json';
const SCHTASKS_WAIT_MS = 30_000;
const vbsText = (text: string) => `"${text.replaceAll('"', '""')}"`;
const commandLine = (words: string[]) => words.map((w) => `"${w}"`).join(' ');

const RunFile = z.object({ pid: z.number().int().positive() });
export function runningPid(home: string): number | null {
  const file = join(home, RUN_FILE);
  const pid = existsSync(file) ? readJson(readFileSync(file, 'utf8'), RunFile)?.pid : undefined;
  if (!pid) return null;
  try { process.kill(pid, 0); return pid; } catch { return null; }
}

function taskScheduler(profile: string, home: string): LoginStart {
  const name = `DuckDock Server${profile ? ` (${profile})` : ''}`;
  const file = () => join(home, 'autostart', 'server.vbs');
  const startup = () => join(process.env.APPDATA ?? join(homedir(), 'AppData', 'Roaming'), 'Microsoft', 'Windows', 'Start Menu', 'Programs', 'Startup', `${name}.vbs`);
  const schtasks = (args: string[]) => execFileSync('schtasks', args, { encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], windowsHide: true, timeout: SCHTASKS_WAIT_MS });
  const registered = () => { try { schtasks(['/Query', '/TN', name]); return true; } catch { return false; } };
  const definition = (launch: Launch) => [
    'Set shell = CreateObject("WScript.Shell")',
    'Set env = shell.Environment("Process")',
    ...Object.entries(launch.env).map(([k, v]) => `env(${vbsText(k)}) = ${vbsText(v)}`),
    `shell.CurrentDirectory = ${vbsText(launch.cwd)}`,
    `WScript.Quit shell.Run(${vbsText(commandLine([launch.program, ...launch.args]))}, 0, True)`,
    '',
  ].join('\r\n');
  const task = () => `<?xml version="1.0" encoding="UTF-16"?>
<Task version="1.2" xmlns="http://schemas.microsoft.com/windows/2004/02/mit/task">
  <RegistrationInfo><Description>${xml(name)}</Description></RegistrationInfo>
  <Triggers><LogonTrigger><Enabled>true</Enabled><UserId>${xml(process.env.USERDOMAIN ? `${process.env.USERDOMAIN}\\${userInfo().username}` : userInfo().username)}</UserId></LogonTrigger></Triggers>
  <Principals><Principal id="Author"><LogonType>InteractiveToken</LogonType><RunLevel>LeastPrivilege</RunLevel></Principal></Principals>
  <Settings>
    <MultipleInstancesPolicy>IgnoreNew</MultipleInstancesPolicy>
    <DisallowStartIfOnBatteries>false</DisallowStartIfOnBatteries>
    <StopIfGoingOnBatteries>false</StopIfGoingOnBatteries>
    <ExecutionTimeLimit>PT0S</ExecutionTimeLimit>
    <RestartOnFailure><Interval>PT1M</Interval><Count>999</Count></RestartOnFailure>
    <Enabled>true</Enabled>
  </Settings>
  <Actions Context="Author"><Exec><Command>wscript.exe</Command><Arguments>${xml(`//B //Nologo "${file()}"`)}</Arguments></Exec></Actions>
</Task>
`;
  const register = () => {
    const xmlFile = join(dirname(file()), 'server-task.xml');
    writeFileSync(xmlFile, `﻿${task()}`, { encoding: 'utf16le' });
    try { schtasks(['/Create', '/F', '/TN', name, '/XML', xmlFile]); return true; } catch { return false; } finally { rmSync(xmlFile, { force: true }); }
  };
  const stop = () => {
    if (registered()) quiet('schtasks', ['/End', '/TN', name]);
    const pid = runningPid(home);
    if (pid) quiet('taskkill', ['/PID', String(pid), '/T', '/F']);
  };
  return {
    manager: 'Task Scheduler', file, definition, stop,
    enable(launch) {
      writeDefinition(file(), definition(launch));
      if (register()) { rmSync(startup(), { force: true }); return; }
      writeDefinition(startup(), `CreateObject("WScript.Shell").Run ${vbsText(`wscript.exe //B //Nologo "${file()}"`)}, 0, False\r\n`);
    },
    disable() {
      if (registered()) schtasks(['/Delete', '/F', '/TN', name]);
      rmSync(startup(), { force: true });
      rmSync(file(), { force: true });
    },
    start() {
      spawn('wscript.exe', ['//B', '//Nologo', file()], { stdio: 'ignore', windowsHide: true, detached: true }).unref();
    },
    state() {
      const pid = runningPid(home);
      return { installed: existsSync(file()) && (registered() || existsSync(startup())), running: pid !== null, pid, file: file(), manager: registered() ? 'Task Scheduler' : 'Startup folder' };
    },
  };
}

export const LOGIN_STARTS: Partial<Record<NodeJS.Platform, (profile: string, home: string) => LoginStart>> = { darwin: launchd, linux: systemd, win32: taskScheduler };
export function loginStart(profile: string, home: string): LoginStart | null {
  return LOGIN_STARTS[process.platform]?.(profile, home) ?? null;
}

export function serviceEnvironment(home: string, place: Record<string, string>, profile: string, path: string): Record<string, string> {
  return { DUCKDOCK_HOME: home, ...place, ...(profile ? { DUCKDOCK_PROFILE: profile } : {}), PATH: path, HOME: homedir() };
}

export const LAUNCH_FILE = 'launch.json';
const RecordedLaunch = z.object({ program: z.string(), args: z.array(z.string()), cwd: z.string(), path: z.string() });
export type RecordedLaunch = z.infer<typeof RecordedLaunch>;
export const recordLaunch = (home: string, launch: RecordedLaunch) => { mkdirSync(home, { recursive: true }); writeFileSync(join(home, LAUNCH_FILE), JSON.stringify(launch)); };
export function recordedLaunch(home: string): RecordedLaunch | null {
  const file = join(home, LAUNCH_FILE);
  return (existsSync(file) ? readJson(readFileSync(file, 'utf8'), RecordedLaunch) : undefined) ?? null;
}
