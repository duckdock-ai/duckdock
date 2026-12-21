import { existsSync, readdirSync, readFileSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { z } from 'zod';
import { option } from './lib/args.js';
import { passing } from './passing.js';
import { casesShare, compare, type Interval } from '../../server/src/evals/stats.shared.js';
import { addSpend, readRecord, SKIPPED_FILE, spendTotal, zeroSpend, type CellRecord, type Spend } from './record.js';

const THOUSAND = 1000;
const TOP_TOOLS = 15;
const DIGITS = 2;
const PERCENT = 100;
const SHORT_SHA = 7;
const HEADLINE_DIGITS = 3;
const BUILTIN_PART = 'System tools';
const FULL_SCORE = 1;
const lane = (r: CellRecord) => `${r.arm}/${r.runtime}`;
const span = (i: Interval) => `${f(i.low, DIGITS)}–${f(i.high, DIGITS)}`;

const mean = (xs: number[]) => (xs.length ? xs.reduce((a, b) => a + b, 0) / xs.length : 0);
const sd = (xs: number[]) => { if (xs.length < 2) return 0; const m = mean(xs); return Math.sqrt(xs.reduce((a, x) => a + (x - m) ** 2, 0) / (xs.length - 1)); };
const k = (n: number) => (n / THOUSAND).toFixed(1);
const f = (n: number, digits = 1) => n.toFixed(digits);
const tally = (xs: string[]) => Object.entries(xs.reduce<Record<string, number>>((acc, x) => ({ ...acc, [x]: (acc[x] ?? 0) + 1 }), {})).map(([x, n]) => `${x}×${n}`).join(', ');
const row = (cells: (string | number)[]) => `| ${cells.join(' | ')} |`;
const head = (cells: string[]) => [row(cells), row(cells.map(() => '---'))];

const scored = (records: CellRecord[]) => records.filter((r) => r.outcome !== 'infra');
const efficient = (records: CellRecord[]) => scored(records).filter((r) => r.error === null);

function spendMean(records: CellRecord[], pick: (r: CellRecord) => Spend | undefined): Spend {
  const total = records.reduce((acc, r) => addSpend(acc, pick(r) ?? zeroSpend()), zeroSpend());
  const n = records.length || 1;
  return { runs: total.runs / n, fresh_in: total.fresh_in / n, cache_read: total.cache_read / n, cache_write: total.cache_write / n, cache_write_hour: total.cache_write_hour / n, out: total.out / n, weighted: total.weighted / n, run_s: total.run_s / n };
}

interface Group { task: string; arm: string; all: CellRecord[]; ok: CellRecord[] }
const groups = (records: CellRecord[], tasks: string[], arms: string[]): Group[] => tasks.flatMap((task) => arms.flatMap((arm) => {
  const all = scored(records.filter((r) => r.task === task && lane(r) === arm));
  return all.length ? [{ task, arm, all, ok: efficient(all) }] : [];
}));

function taskTable(records: CellRecord[], tasks: string[], arms: string[]): string[] {
  const lines = head(['task', 'arm', 'n', 'score mean [min–max] sd', 'wall s', 'turns', 'tool calls', 'tokens k', 'fresh in k', 'cache read k', 'cache write k', 'out k', 'route', 'verdicts', 'returns', 'outcomes']);
  for (const { task, arm, all, ok } of groups(records, tasks, arms)) {
    const scores = all.map((r) => r.score);
    const s = spendMean(ok, (r) => r.spend.total);
    lines.push(row([task, arm, all.length, `${f(mean(scores), DIGITS)} [${f(Math.min(...scores), DIGITS)}–${f(Math.max(...scores), DIGITS)}] ${f(sd(scores), DIGITS)}`,
      f(mean(ok.map((r) => r.wall_s)), 0), f(mean(ok.map((r) => r.turns))), f(mean(ok.map((r) => r.tool_calls_total))), k(spendTotal(s)), k(s.fresh_in), k(s.cache_read), k(s.cache_write), k(s.out),
      tally(all.map((r) => r.route ?? 'none')), tally(all.flatMap((r) => r.verdicts.map((v) => v.split(': ').pop() ?? v))) || '-', f(mean(all.map((r) => r.returns))), tally(all.map((r) => r.outcome))]));
  }
  return lines;
}

function kindTable(records: CellRecord[], tasks: string[], arms: string[]): string[] {
  const lines = head(['task', 'arm', 'run kind', 'runs', 'fresh in k', 'cache read k', 'cache write k', 'out k', 'cache read share', 'run s']);
  for (const task of [...tasks, 'ALL']) for (const arm of arms) {
    const ok = efficient(records.filter((r) => (task === 'ALL' || r.task === task) && lane(r) === arm));
    if (!ok.length) continue;
    const kinds = [...new Set(ok.flatMap((r) => Object.keys(r.spend.by_kind)))].sort();
    for (const kind of kinds) {
      const s = spendMean(ok, (r) => r.spend.by_kind[kind]);
      const input = s.fresh_in + s.cache_read + s.cache_write;
      const unsplit = s.cache_read === 0 && s.cache_write === 0 && s.fresh_in > 0;
      lines.push(row([task, arm, unsplit ? `${kind} (input not split: cache not recorded)` : kind, f(s.runs), k(s.fresh_in), k(s.cache_read), k(s.cache_write), k(s.out), input ? `${f((s.cache_read / input) * PERCENT, 0)}%` : '-', f(s.run_s, 0)]));
    }
  }
  return lines;
}

function toolTable(records: CellRecord[], arms: string[], pick: (r: CellRecord) => Record<string, number>): string[] {
  const lines = head(['arm', 'tool', 'calls per cell']);
  for (const arm of arms) {
    const ok = efficient(records.filter((r) => lane(r) === arm));
    const totals: Record<string, number> = {};
    for (const r of ok) for (const [name, n] of Object.entries(pick(r))) totals[name] = (totals[name] ?? 0) + n;
    for (const [name, n] of Object.entries(totals).sort((a, b) => b[1] - a[1]).slice(0, TOP_TOOLS)) lines.push(row([arm, name, f(n / (ok.length || 1))]));
  }
  return lines;
}

function contextTable(records: CellRecord[], arms: string[]): string[] {
  const lines = head(['arm', 'run kind', 'cells', 'start context k', 'built-in tools loaded k', 'DuckDock tools loaded k', 'DuckDock tools loaded', 'MCP tools deferred']);
  for (const arm of arms) {
    const ok = efficient(records.filter((r) => lane(r) === arm));
    const kinds = [...new Set(ok.flatMap((r) => Object.keys(r.contexts)))].sort();
    for (const kind of kinds) {
      const seen = ok.flatMap((r) => r.contexts[kind] ?? []);
      lines.push(row([arm, kind, seen.length, k(mean(seen.map((c) => c.total))), k(mean(seen.map((c) => c.parts[BUILTIN_PART] ?? c.builtin_loaded))), k(mean(seen.map((c) => c.mcp_loaded))), f(mean(seen.map((c) => c.mcp_loaded_names.length))), f(mean(seen.map((c) => c.mcp_deferred)))]));
    }
  }
  return lines;
}

function lessonTable(records: CellRecord[], tasks: string[], arms: string[]): string[] {
  const lines = head(['task', 'arm', 'cells', 'task agent tool calls', 'lesson reviews', 'saved', 'nothing to save', 'lesson tokens k per cell']);
  for (const task of tasks) for (const arm of arms) {
    const ok = efficient(records.filter((r) => r.task === task && lane(r) === arm));
    if (!ok.length) continue;
    const spent = spendMean(ok, (r) => r.spend.by_kind.learning);
    lines.push(row([task, arm, ok.length, f(mean(ok.map((r) => r.tool_calls_total))), ok.reduce((sum, r) => sum + r.lessons.runs, 0), ok.flatMap((r) => r.lessons.saved).join(', ') || '-', ok.reduce((sum, r) => sum + r.lessons.nothing, 0), k(spendTotal(spent))]));
  }
  return lines;
}

const QUEUE_FROM = 2;
function queueTable(records: CellRecord[]): string[] {
  const queued = scored(records).filter((r) => (r.queue?.tasks ?? 0) >= QUEUE_FROM);
  if (!queued.length) return ['none'];
  const lines = head(['cell', 'tasks', 'done', 'with needs', 'needs checked', 'needs broken', 'conflicts', 'settled by the agent', 'left', 'asks', 'For me items', 'needing attention', 'wall s', 'tokens k']);
  for (const r of queued) {
    const q = r.queue;
    if (!q) continue;
    lines.push(row([`${lane(r)}/${r.task}/rep${r.rep}`, q.tasks, q.done, q.dependent, q.deps_checked, q.deps_broken.length, q.conflicts, q.conflicts_by_agent, q.conflicts_left, q.asks, q.for_me, q.attention, f(r.wall_s, 0), k(spendTotal(r.spend.total))]));
  }
  return lines;
}

interface Judging { k: number; pass: number }

function laneTable(records: CellRecord[], tasks: string[], arms: string[], judging: Judging): string[] {
  const lines = head(['arm/runtime', 'model', 'commit', 'cases', 'cells scored', 'infra (not scored)', 'mean score', `pass@1`, 'pass@1 95% over cases', `pass^${judging.k}`, 'weighted tokens k per case', 'wall s per case', 'runs by runtime']);
  for (const arm of arms) {
    const mine = records.filter((r) => lane(r) === arm);
    const perTask = tasks.map((task) => scored(mine.filter((r) => r.task === task)).map((r) => r.score)).filter((xs) => xs.length);
    const judged = perTask.map((xs) => passing(xs, judging.k, judging.pass));
    const ok = efficient(mine);
    lines.push(row([arm, [...new Set(mine.map((r) => r.model || 'default'))].join(' '), [...new Set(mine.map((r) => r.commit.slice(0, SHORT_SHA)))].join(' '), perTask.length, scored(mine).length, mine.length - scored(mine).length,
      f(mean(perTask.map(mean)), HEADLINE_DIGITS), f(mean(judged.map((j) => j.passAt1)), DIGITS), span(casesShare(judged.map((j) => j.passAt1))), f(mean(judged.map((j) => j.passHatK)), DIGITS), k(mean(ok.map((r) => r.weighted))), f(mean(ok.map((r) => r.wall_s)), 0), tally(ok.flatMap((r) => Object.entries(r.run_runtimes).flatMap(([runtime, n]) => Array.from({ length: n }, () => runtime)))) || '-']));
  }
  return lines;
}

function caseTable(records: CellRecord[], tasks: string[], arms: string[], judging: Judging): string[] {
  const lines = head(['task', 'arm/runtime', 'trials', 'passed', 'pass@1', `pass^${judging.k}`, 'weighted tokens k per case', 'wall s per case']);
  for (const { task, arm, all, ok } of groups(records, tasks, arms)) {
    const judged = passing(all.map((r) => r.score), judging.k, judging.pass);
    lines.push(row([task, arm, judged.trials, judged.passed, f(judged.passAt1, DIGITS), f(judged.passHatK, DIGITS), k(mean(ok.map((r) => r.weighted))), f(mean(ok.map((r) => r.wall_s)), 0)]));
  }
  return lines;
}

function pairedTable(records: CellRecord[], tasks: string[], arms: string[], judging: Judging): string[] {
  const [first, ...rest] = arms;
  if (!first || !rest.length) return ['one arm only'];
  const rateOf = (task: string, arm: string) => { const xs = scored(records.filter((r) => r.task === task && lane(r) === arm)).map((r) => r.score); return xs.length ? passing(xs, judging.k, judging.pass).passAt1 : null; };
  const lines = head(['against', 'arm', 'cases in both', 'difference in pass@1', '95% over cases', 'verdict', 'cases more needed']);
  for (const arm of rest) {
    const pairs = tasks.flatMap((task) => { const a = rateOf(task, first); const b = rateOf(task, arm); return a === null || b === null ? [] : [{ a, b }]; });
    const said = compare(pairs);
    lines.push(row([first, arm, said.cases, f(said.value, DIGITS), span(said), said.verdict, said.more || '-']));
  }
  return lines;
}

const skippedShape = z.record(z.string(), z.string());
function skippedRuntimes(dir: string): string[] {
  const file = join(dir, SKIPPED_FILE);
  if (!existsSync(file)) return ['none'];
  const skipped = Object.entries(skippedShape.parse(JSON.parse(readFileSync(file, 'utf8'))));
  return skipped.length ? skipped.map(([runtime, reason]) => `- ${runtime}: ${reason}`) : ['none'];
}

function judgingOf(records: CellRecord[]): Judging {
  const reps = Math.max(0, ...records.map((r) => r.rep));
  return { k: Number(option('k') ?? reps), pass: Number(option('pass') ?? FULL_SCORE) };
}

function main() {
  const dir = resolve(process.argv[2] ?? '');
  const records = readdirSync(dir).filter((name) => name.endsWith('.json') && !name.endsWith('.transcript.json')).flatMap((name) => readRecord(join(dir, name)) ?? []);
  const tasks = [...new Set(records.map((r) => r.task))].sort();
  const arms = [...new Set(records.map(lane))].sort();
  const judging = judgingOf(records);
  const errors = records.filter((r) => r.error !== null).map((r) => `- ${lane(r)}/${r.task}/rep${r.rep}: ${r.error?.split('\n')[0] ?? ''}`);
  const text = [
    `# Battery report: ${dir}`, '',
    `A case passes when its score is at least ${judging.pass}. pass@1 is the share of passing trials; pass^${judging.k} is the chance that ${judging.k} trials of a case all pass (estimated from the trials run). Weighted tokens are DuckDock's own weighing of each run by the price of its model, in units of one fresh input token of the reference model.`, '',
    '## Per runtime', ...laneTable(records, tasks, arms, judging), '',
    '## Against the first arm (paired over cases)', ...pairedTable(records, tasks, arms, judging), '',
    '## Skipped runtimes', ...skippedRuntimes(dir), '',
    '## Per case', ...caseTable(records, tasks, arms, judging), '',
    '## Per task', ...taskTable(records, tasks, arms), '',
    '## Queues (cells with several tasks)', ...queueTable(records), '',
    '## Tokens by run kind (mean per cell)', ...kindTable(records, tasks, arms), '',
    '## What a run carries when it starts (first run of each kind per cell)', ...contextTable(records, arms), '',
    '## Task lessons', ...lessonTable(records, tasks, arms), '',
    '## Skills changed', ...records.flatMap((r) => r.lessons.changes.map((change) => `- ${lane(r)}/${r.task}/rep${r.rep}: ${change}`)), '',
    '## Task agent tool calls', ...toolTable(records, arms, (r) => r.tool_counts), '',
    '## Lead agent tool calls', ...toolTable(records, arms, (r) => r.lead_tool_counts), '',
    '## Errors', ...(errors.length ? errors : ['none']), '',
    '## Notes per cell', ...records.map((r) => `- ${lane(r)}/${r.task}/rep${r.rep} = ${r.score} (${r.outcome}): ${r.notes.join('; ')}`),
  ].join('\n');
  writeFileSync(join(dir, 'report.md'), `${text}\n`);
  console.log(text);
}

main();
