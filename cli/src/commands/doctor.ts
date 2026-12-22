import { execFileSync } from 'node:child_process';
import { accessSync, chmodSync, constants, existsSync, mkdirSync, readdirSync, statSync, statfsSync } from 'node:fs';
import { join } from 'node:path';
import { Database } from 'bun:sqlite';
import type { Command } from 'commander';
import { home, isLoopback, localKeyFile, place, root, say, serverUrl } from '../lib/env.js';
import { answers, api } from '../lib/http.js';
import { EXIT, printJson, theme, wantsJson } from '../lib/output.js';
import { drifted, manager } from '../lib/service.js';
import { HOUR_MS } from '../lib/units.js';
import { listening } from './server.js';
import { RECHECK_QUERY } from '../../../server/src/admin/setup.shared.js';

const SEVERITIES = ['info', 'warning', 'error'] as const;
type Severity = (typeof SEVERITIES)[number];
interface Finding { checkId: string; severity: Severity; message: string; fixHint?: string; repair?: () => void | Promise<void> }
interface Check { id: string; title: string; deep?: boolean; detect: () => Finding[] | Promise<Finding[]> }

const BUN_NEEDED_MAJOR = 1;
const BUN_NEEDED_MINOR = 5;
const BUN_NEEDED = [BUN_NEEDED_MAJOR, BUN_NEEDED_MINOR] as const;
const OWNER_ONLY_MODE = 0o600;
const GROUP_AND_OTHERS_BITS = 0o077;
const BACKUP_MAX_AGE_H = 24;
const MIN_FREE_BYTES = 1_073_741_824;
const MACHINE_STEPS = ['git', 'models', 'browser', 'languages'];

const found = (cmd: string) => { try { return execFileSync(cmd, ['--version'], { encoding: 'utf8', stdio: ['ignore', 'pipe', 'ignore'] }).trim().split('\n')[0] ?? ''; } catch { return null; } };
const one = (checkId: string, severity: Severity, message: string, fixHint?: string, repair?: Finding['repair']): Finding[] => [{ checkId, severity, message, fixHint, repair }];
const service = () => { try { return manager(); } catch { return null; } };

const CHECKS: Check[] = [
  { id: 'bun-runtime', title: 'Bun', detect: () => {
    const [major = 0, minor = 0] = Bun.version.split('.').map(Number);
    return major > BUN_NEEDED[0] || (major === BUN_NEEDED[0] && minor >= BUN_NEEDED[1]) ? [] : one('bun-runtime', 'error', `Bun ${Bun.version} is too old: DuckDock needs ${BUN_NEEDED.join('.')} or newer.`, 'bun upgrade');
  } },
  { id: 'tools', title: 'bun and git', detect: () => (['bun', 'git'] as const).flatMap((cmd) => (found(cmd) === null ? one('tools', 'error', `${cmd} is not found in PATH: DuckDock cannot start or keep task branches without it.`, `install ${cmd}`) : [])) },
  { id: 'claude-cli', title: 'Claude Code', detect: () => (found('claude') === null ? one('claude-cli', 'warning', 'The claude program is not found in PATH: agents on the Claude Code runtime will not start.', 'install Claude Code and sign in') : []) },
  { id: 'programs', title: 'Programs that features need', detect: async () => {
    if (!await answers()) return [];
    const { steps } = await api<{ steps: { id: string; state: string; title: string; value: string; hint: string }[] }>(`/setup?${RECHECK_QUERY}`);
    return steps.filter((s) => MACHINE_STEPS.includes(s.id) && s.state !== 'done').flatMap((s) => one('programs', s.state === 'todo' ? 'error' : 'info', `${s.title}: ${s.value}`, s.hint));
  } },
  { id: 'data-folder', title: 'Data folder', detect: () => { try { mkdirSync(home(), { recursive: true }); accessSync(home(), constants.W_OK); return []; } catch { return one('data-folder', 'error', `DuckDock cannot write to its data folder ${home()}.`, 'give your user write access to it, or set DUCKDOCK_HOME'); } } },
  { id: 'local-key', title: 'Key of this machine', detect: () => {
    if (!existsSync(localKeyFile())) return [];
    const open = statSync(localKeyFile()).mode & GROUP_AND_OTHERS_BITS;
    return open ? one('local-key', 'warning', `${localKeyFile()} can be read by other users of this machine: whoever reads it controls DuckDock.`, `chmod 600 ${localKeyFile()}`, () => chmodSync(localKeyFile(), OWNER_ONLY_MODE)) : [];
  } },
  { id: 'interface-build', title: 'Interface build', detect: () => (existsSync(join(root, 'web', 'dist', 'index.html')) ? [] : one('interface-build', 'warning', 'The interface is not built yet; the first start builds it.', 'bun run build',
    () => { execFileSync('bun', ['run', '--filter', '@duckdock/web', 'build'], { cwd: root, stdio: 'inherit' }); })) },
  { id: 'server-service', title: 'Service', detect: () => {
    const m = service();
    if (!m) return one('server-service', 'info', `No background service on ${process.platform}: DuckDock runs only while "${say('server run')}" does.`);
    const state = m.state();
    if (!state.installed) return one('server-service', 'info', 'DuckDock is not installed as a service: it does not start at login.', say('server install'));
    if (drifted(m, place())) return one('server-service', 'warning', 'The installed service definition is out of date.', say('server install --force'), () => { m.install(place()); m.stop(); m.start(); });
    return state.running ? [] : one('server-service', 'warning', 'The service is installed but not running.', say('server start'), () => m.start());
  } },
  { id: 'server-health', title: 'Server', detect: async () => {
    if (await answers()) return [];
    const taken = await listening(place().port);
    return taken ? one('server-health', 'error', `Port ${place().port} is taken, but what listens there is not DuckDock.`, `stop that program, or give DuckDock another port: ${say('server install --port <port>')}`)
      : one('server-health', service()?.state().running ? 'error' : 'info', `DuckDock does not answer at ${serverUrl()}.`, say(service()?.state().installed ? 'logs' : 'server run'));
  } },
  { id: 'open-door', title: 'Who can reach DuckDock', detect: async () => {
    if (isLoopback(place().host) || !await answers()) return [];
    const { mode } = await api<{ mode: string }>('/session');
    return mode === 'shared' ? [] : one('open-door', 'error', `The interface listens on ${place().host}, but DuckDock is not open to people by invite: everyone who reaches it controls it.`, 'open it to people in Settings → People, or install the service with --host 127.0.0.1');
  } },
  { id: 'backups', title: 'Backups', detect: async () => {
    if (!existsSync(join(home(), 'duckdock.db'))) return [];
    const dir = join(home(), 'backups');
    const last = existsSync(dir) ? readdirSync(dir).filter((f) => f.endsWith('.db')).sort().at(-1) : undefined;
    const age = last ? (Date.now() - statSync(join(dir, last)).mtimeMs) / HOUR_MS : Infinity;
    if (age <= BACKUP_MAX_AGE_H) return [];
    const live = await answers();
    return one('backups', 'warning', last ? `The newest copy of the database is ${Math.round(age)} hours old.` : 'There is no copy of the database yet.', say('backup create'), live ? async () => { await api('/backup', 'POST', {}); } : undefined);
  } },
  { id: 'disk-space', title: 'Disk space', detect: () => { const fs = statfsSync(home()); const free = fs.bavail * fs.bsize; return free < MIN_FREE_BYTES ? one('disk-space', 'warning', `Only ${(free / MIN_FREE_BYTES).toFixed(1)} GB is free where DuckDock keeps its data; each task gets its own working copy.`, 'free some space, or archive finished tasks') : []; } },
  { id: 'database-integrity', title: 'Database', deep: true, detect: () => {
    const file = join(home(), 'duckdock.db');
    if (!existsSync(file)) return [];
    const db = new Database(file, { readonly: true });
    try { const rows = db.prepare('PRAGMA quick_check').all(); const ok = rows.length === 1 && Object.values(rows[0] ?? {})[0] === 'ok'; return ok ? [] : one('database-integrity', 'error', `The database ${file} is damaged.`, say('backup restore <archive>')); }
    finally { db.close(); }
  } },
];

export async function machineFindings(ids: string[]): Promise<{ title: string; findings: Omit<Finding, 'repair'>[] }[]> {
  const out = [];
  for (const check of CHECKS.filter((c) => ids.includes(c.id))) out.push({ title: check.title, findings: (await examine(check, false, [])).map((f) => ({ checkId: f.checkId, severity: f.severity, message: f.message, fixHint: f.fixHint })) });
  return out;
}

interface Options { fix?: boolean; repair?: boolean; json?: boolean; lint?: boolean; deep?: boolean; severityMin: string; only?: string[]; skip?: string[] }
const rank = (s: Severity) => SEVERITIES.indexOf(s);
const MARK: Record<Severity, string> = { info: theme.muted('info'), warning: theme.warn('warn'), error: theme.error('FAIL') };

async function examine(check: Check, fixing: boolean, repaired: string[]): Promise<Finding[]> {
  let own: Finding[];
  try { own = await check.detect(); } catch (e) { process.exitCode = EXIT.incomplete; own = one(check.id, 'error', `The check itself failed: ${e instanceof Error ? e.message : String(e)}`); }
  if (!fixing) return own;
  for (const f of own.filter((x) => x.repair)) { await f.repair?.(); repaired.push(f.checkId); }
  return own.some((x) => x.repair) ? check.detect() : own;
}
const checkLine = (check: Check, own: Finding[]) => (own.length ? `${MARK[own.reduce<Severity>((worst, f) => (rank(f.severity) > rank(worst) ? f.severity : worst), 'info')]}  ${check.title}` : `${theme.success('ok  ')}  ${check.title}`);

async function doctor(opts: Options) {
  const fixing = opts.fix === true || opts.repair === true;
  const checks = CHECKS.filter((c) => (!c.deep || opts.deep) && (!opts.only?.length || opts.only.includes(c.id)) && !opts.skip?.includes(c.id));
  const findings: Finding[] = [];
  const repaired: string[] = [];
  for (const check of checks) {
    const own = await examine(check, fixing, repaired);
    if (!wantsJson(opts)) console.log(checkLine(check, own));
    findings.push(...own);
  }
  const floor = SEVERITIES.find((s) => s === opts.severityMin) ?? 'warning';
  const counted = findings.filter((f) => rank(f.severity) >= rank(floor));
  if (wantsJson(opts)) printJson({ schemaVersion: 1, ok: counted.length === 0, checksRun: checks.map((c) => c.id), repaired, findings: findings.map(({ repair, ...f }) => ({ ...f, repairable: repair !== undefined })) });
  else if (findings.length) {
    console.log(`\n${theme.heading('Fix now:')}`);
    for (const f of findings) console.log(`- ${f.message}${f.fixHint ? `\n  ${theme.muted('Next step:')} ${theme.command(f.fixHint)}` : ''}${f.repair && !fixing ? `\n  ${theme.muted('Or:')} ${theme.command(say('doctor --fix'))}` : ''}`);
  } else console.log('\nDoctor complete: nothing to fix.');
  if (opts.lint && counted.length && process.exitCode !== EXIT.incomplete) process.exitCode = EXIT.failed;
}

export function registerDoctor(program: Command) {
  program.command('doctor').description('Health checks and quick fixes for the DuckDock on this machine')
    .option('--fix', 'Apply the repairs the checks know').option('--repair', 'Same as --fix').option('--deep', 'Also check the database file')
    .option('--lint', 'Exit 1 when something is found, 2 when a check itself failed').option('--severity-min <level>', `What counts for --lint: ${SEVERITIES.join(', ')}`, 'warning')
    .option('--only <id...>', 'Run only these checks').option('--skip <id...>', 'Leave these checks out').option('--json', 'Print JSON')
    .action(doctor);
}
