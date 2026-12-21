import { createInterface } from 'node:readline/promises';
import type { Command } from 'commander';
import { z } from 'zod';
import { interfaceUrl, place, say, serverUrl } from '../lib/env.js';
import { answers, api } from '../lib/http.js';
import { EXIT, hint, printJson, theme, wantsJson } from '../lib/output.js';
import { manager } from '../lib/service.js';
import { SINGLE_USE_NOTE, openInterface } from './dashboard.js';
import { machineFindings } from './doctor.js';
import { installService, runHere, untilReady } from './server.js';
import { RECHECK_QUERY } from '../../../server/src/admin/setup.shared.js';

const MACHINE_CHECKS = ['bun-runtime', 'tools', 'claude-cli', 'data-folder'];
const CHECK_WAIT_MS = 120_000;
const STATUS_WAIT_MS = 60_000;
const fix = z.union([z.object({ kind: z.literal('setting'), key: z.string(), value: z.string(), label: z.string() }), z.object({ kind: z.literal('command'), command: z.string(), label: z.string() }), z.object({ kind: z.literal('run'), name: z.string(), input: z.record(z.string(), z.unknown()), label: z.string() })]);
const step = z.object({ id: z.string(), state: z.enum(['done', 'todo', 'optional']), title: z.string(), required: z.boolean(), value: z.string(), hint: z.string(), checkable: z.boolean(), fix: fix.nullish() });
function fixLine(f: z.infer<typeof fix> | null | undefined): string {
  if (!f) return '';
  if (f.kind === 'command') return `${f.label}: ${f.command}`;
  if (f.kind === 'run') return `${f.label}: ${say(`run ${f.name} --input '${JSON.stringify(f.input)}'`)}`;
  return `${f.label} (${say(`config set ${f.key} ${f.value}`)})`;
}
const status = z.object({ ready: z.boolean(), later: z.boolean(), steps: z.array(step) });
const checked = z.object({ ok: z.boolean(), detail: z.string() });
type Step = z.infer<typeof step>;
type Checked = z.infer<typeof checked>;

interface Options { json?: boolean; nonInteractive?: boolean; service?: boolean; open: boolean; check: boolean }
interface Report {
  machine: { title: string; findings: { checkId: string; severity: string; message: string; fixHint?: string }[] }[];
  server: { url: string; answers: boolean; service: 'installed' | 'declined' | 'unavailable' | 'not-asked'; here: boolean };
  steps: (Step & { checked?: Checked })[];
  ready: boolean;
  interface: string | null;
}

const MARK: Record<Step['state'], string> = { done: theme.success('ok  '), todo: theme.error('todo'), optional: theme.muted('opt ') };
const heading = (quiet: boolean, text: string) => { if (!quiet) console.log(`\n${theme.heading(text)}`); };

async function confirm(question: string): Promise<boolean> {
  const io = createInterface({ input: process.stdin, output: process.stdout });
  try { return !/^n/i.test((await io.question(`${question} [Y/n] `)).trim()); } finally { io.close(); }
}

async function machine(quiet: boolean): Promise<Report['machine']> {
  const found = await machineFindings(MACHINE_CHECKS);
  heading(quiet, 'This machine');
  for (const { title, findings } of found) {
    if (quiet) continue;
    console.log(`${findings.some((f) => f.severity === 'error') ? theme.error('FAIL') : findings.length ? theme.warn('warn') : theme.success('ok  ')}  ${title}`);
    for (const f of findings) console.log(`      ${f.message}${f.fixHint ? `\n      ${theme.muted('Next step:')} ${theme.command(f.fixHint)}` : ''}`);
  }
  return found;
}

async function wantsService(opts: Options, asking: boolean): Promise<Report['server']['service']> {
  try { manager(); } catch { return 'unavailable'; }
  if (opts.service === false) return 'declined';
  if (opts.service === true) return 'installed';
  if (!asking) return 'not-asked';
  return await confirm('DuckDock does not run yet. Start it now and whenever you log in, in the background?') ? 'installed' : 'declined';
}

async function server(opts: Options, asking: boolean): Promise<Report['server']> {
  const quiet = wantsJson(opts);
  heading(quiet, 'DuckDock');
  if (await answers()) { if (!quiet) console.log(`${theme.success('ok  ')}  Runs at ${serverUrl()}`); return { url: serverUrl(), answers: true, service: 'not-asked', here: false }; }
  const service = await wantsService(opts, asking);
  if (service === 'installed') await installService({ json: quiet });
  const here = service !== 'installed' && asking;
  if (here) {
    console.log(`${theme.muted('Starting DuckDock in this terminal…')}`);
    runHere(place(), 'ignore');
    await untilReady();
  }
  const live = await answers();
  if (!live && !quiet) {
    console.log(`${theme.error('todo')}  DuckDock does not answer at ${serverUrl()}: the rest of the setup needs it running.`);
    hint('Next', say(service === 'unavailable' ? 'server run' : 'setup --service'));
    if (service !== 'unavailable') hint('Next', `${say('server run')}   (in this terminal, without a service)`);
  }
  return { url: serverUrl(), answers: live, service, here };
}

async function steps(opts: Options): Promise<Report['steps']> {
  const quiet = wantsJson(opts);
  heading(quiet, 'Setup');
  const out: Report['steps'] = [];
  for (const s of status.parse(await api(`/setup?${RECHECK_QUERY}`, 'GET', undefined, STATUS_WAIT_MS)).steps) {
    const told = s.hint || (s.state !== 'done' ? fixLine(s.fix) : '');
    if (!quiet) console.log(`${MARK[s.state]}  ${s.title}: ${s.value}${told ? `\n      ${theme.muted(told)}` : ''}`);
    if (!opts.check || !s.checkable) { out.push(s); continue; }
    if (!quiet) process.stdout.write(`      ${theme.muted('Testing with a real request…')} `);
    const result = checked.parse(await api('/setup/check', 'POST', { step: s.id }, CHECK_WAIT_MS));
    if (!quiet) console.log(result.ok ? theme.success(result.detail) : theme.error(result.detail));
    out.push({ ...s, checked: result });
  }
  return out;
}

function summary(report: Report, singleUse: boolean) {
  const left = report.steps.filter((s) => s.state === 'todo' || s.checked?.ok === false);
  heading(false, report.ready ? 'DuckDock is ready' : 'Left to do');
  for (const s of left) console.log(`- ${s.title}: ${s.checked?.ok === false ? s.checked.detail : s.hint || s.value}`);
  if (report.interface) console.log(`${theme.muted('Interface:')} ${report.interface}${singleUse ? `\n${theme.muted(SINGLE_USE_NOTE)}` : ''}`);
  hint('Next', `${say('status')}   (what every project is doing)`);
  hint('Next', `${say('doctor')}   (health of this machine)`);
  if (!report.ready) hint('Next', `${say('setup')}   (run again after the steps above)`);
}

async function setup(opts: Options) {
  const quiet = wantsJson(opts);
  const asking = process.stdin.isTTY === true && !opts.nonInteractive && !quiet;
  const report: Report = { machine: await machine(quiet), server: { url: serverUrl(), answers: false, service: 'not-asked', here: false }, steps: [], ready: false, interface: null };
  const broken = report.machine.some((c) => c.findings.some((f) => f.severity === 'error'));
  if (!broken) report.server = await server(opts, asking);
  let singleUse = false;
  if (report.server.answers) {
    report.steps = await steps(opts);
    report.ready = report.steps.every((s) => s.state !== 'todo' && s.checked?.ok !== false);
    const opened = await openInterface(opts.open && asking);
    report.interface = opened.url;
    singleUse = opened.singleUse;
  }
  if (!report.ready) process.exitCode = broken ? EXIT.failed : EXIT.incomplete;
  if (quiet) { printJson({ ok: report.ready, ...report }); return; }
  if (broken) { console.log(`\n${theme.error('Fix what is marked FAIL above, then run this again.')}`); hint('Next', say('doctor --fix')); return; }
  if (!report.server.answers) { console.log(`\n${theme.muted(`Nothing else was checked: start DuckDock, then run ${say('setup')} again. Interface: ${interfaceUrl()}`)}`); return; }
  summary(report, singleUse);
  if (report.server.here) console.log(`\n${theme.heading('DuckDock runs in this terminal.')} ${theme.muted(`Press Ctrl+C to stop it; ${say('service install')} starts it when you log in instead.`)}`);
}

export const setupDone = async () => status.parse(await api('/setup', 'GET', undefined, STATUS_WAIT_MS)).ready;
export const firstRun = () => setup({ open: true, check: false });

export function registerSetup(program: Command) {
  program.command('setup').description('First-time setup: checks this machine, starts DuckDock, verifies the agent connection with a real request and shows what is left')
    .option('--non-interactive', 'Ask nothing; decide with the flags below').option('--service', 'Install and start the background service without asking').option('--no-service', 'Do not install the background service')
    .option('--no-open', 'Do not open the interface in a browser').option('--no-check', 'Do not send real requests to verify the steps').option('--json', 'Print one JSON document')
    .action(setup);
}
