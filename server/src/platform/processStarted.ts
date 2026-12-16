import { spawnSync } from 'node:child_process';

const ASK_TIMEOUT_MS = 5000;

export function startCommand(pid: number, system: NodeJS.Platform = process.platform): string[] {
  if (system === 'win32') return ['powershell.exe', '-NoProfile', '-NonInteractive', '-Command', `(Get-Process -Id ${pid} -ErrorAction Stop).StartTime.ToUniversalTime().ToString('o')`];
  return ['ps', '-o', 'lstart=', '-p', String(pid)];
}

export function startOutputAt(output: string, system: NodeJS.Platform = process.platform): number | null {
  const said = output.trim();
  if (!said) return null;
  const at = Date.parse(system === 'win32' ? said : `${said} UTC`);
  return Number.isNaN(at) ? null : at;
}

export function startedAt(pid: number): number | null {
  const [file, ...args] = startCommand(pid);
  if (!file) return null;
  const ran = spawnSync(file, args, { encoding: 'utf8', timeout: ASK_TIMEOUT_MS, windowsHide: true, stdio: ['ignore', 'pipe', 'ignore'], env: { ...process.env, LC_ALL: 'C', TZ: 'UTC' } });
  return ran.status === 0 ? startOutputAt(ran.stdout) : null;
}
