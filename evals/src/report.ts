import { readdirSync, writeFileSync } from 'node:fs';
import { join, resolve } from 'node:path';
import { addSpend, readRecord, spendTotal, zeroSpend, type CellRecord, type Spend } from './record.js';

const THOUSAND = 1000;
const TOP_TOOLS = 15;
const DIGITS = 2;
const PERCENT = 100;
const SHORT_SHA = 7;
const HEADLINE_DIGITS = 3;
const BUILTIN_PART = 'System tools';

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
  return { runs: total.runs / n, fresh_in: total.fresh_in / n, cache_read: total.cache_read / n, cache_write: total.cache_write / n, out: total.out / n, run_s: total.run_s / n };
}

function taskTable(records: CellRecord[], tasks: string[], arms: string[]): string[] {
  const lines = head(['task', 'arm', 'n', 'score mean [min–max] sd', 'wall s', 'turns', 'tool calls', 'tokens k', 'fresh in k', 'cache read k', 'cache write k', 'out k', 'route', 'verdicts', 'returns', 'outcomes']);
  for (const task of tasks) for (const arm of arms) {
    const all = scored(records.filter((r) => r.task === task && r.arm === arm));
    if (!all.length) continue;
    const ok = efficient(all);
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
    const ok = efficient(records.filter((r) => (task === 'ALL' || r.task === task) && r.arm === arm));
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
    const ok = efficient(records.filter((r) => r.arm === arm));
    const totals: Record<string, number> = {};
    for (const r of ok) for (const [name, n] of Object.entries(pick(r))) totals[name] = (totals[name] ?? 0) + n;
    for (const [name, n] of Object.entries(totals).sort((a, b) => b[1] - a[1]).slice(0, TOP_TOOLS)) lines.push(row([arm, name, f(n / (ok.length || 1))]));
  }
  return lines;
}

function contextTable(records: CellRecord[], arms: string[]): string[] {
  const lines = head(['arm', 'run kind', 'cells', 'start context k', 'built-in tools loaded k', 'DuckDock tools loaded k', 'DuckDock tools loaded', 'MCP tools deferred']);
  for (const arm of arms) {
    const ok = efficient(records.filter((r) => r.arm === arm));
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
    const ok = efficient(records.filter((r) => r.task === task && r.arm === arm));
    if (!ok.length) continue;
    const spent = spendMean(ok, (r) => r.spend.by_kind.learning);
    lines.push(row([task, arm, ok.length, f(mean(ok.map((r) => r.tool_calls_total))), ok.reduce((sum, r) => sum + r.lessons.runs, 0), ok.flatMap((r) => r.lessons.saved).join(', ') || '-', ok.reduce((sum, r) => sum + r.lessons.nothing, 0), k(spendTotal(spent))]));
  }
  return lines;
}

function headline(records: CellRecord[], tasks: string[], arms: string[]): string[] {
  const lines = head(['arm', 'commit', 'cells scored', 'infra (not scored)', 'mean of task means', 'tokens k per cell', 'wall s per cell']);
  for (const arm of arms) {
    const mine = records.filter((r) => r.arm === arm);
    const means = tasks.map((task) => scored(mine.filter((r) => r.task === task)).map((r) => r.score)).filter((xs) => xs.length).map(mean);
    const ok = efficient(mine);
    lines.push(row([arm, [...new Set(mine.map((r) => r.commit.slice(0, SHORT_SHA)))].join(' '), scored(mine).length, mine.length - scored(mine).length, f(mean(means), HEADLINE_DIGITS), k(mean(ok.map((r) => spendTotal(r.spend.total)))), f(mean(ok.map((r) => r.wall_s)), 0)]));
  }
  return lines;
}

function main() {
  const dir = resolve(process.argv[2] ?? '');
  const records = readdirSync(dir).filter((name) => name.endsWith('.json') && !name.endsWith('.transcript.json')).flatMap((name) => readRecord(join(dir, name)) ?? []);
  const tasks = [...new Set(records.map((r) => r.task))].sort();
  const arms = [...new Set(records.map((r) => r.arm))].sort();
  const errors = records.filter((r) => r.error !== null).map((r) => `- ${r.arm}/${r.task}/rep${r.rep}: ${r.error?.split('\n')[0] ?? ''}`);
  const text = [
    `# Battery report: ${dir}`, '',
    '## Headline', ...headline(records, tasks, arms), '',
    '## Per task', ...taskTable(records, tasks, arms), '',
    '## Tokens by run kind (mean per cell)', ...kindTable(records, tasks, arms), '',
    '## What a run carries when it starts (first run of each kind per cell)', ...contextTable(records, arms), '',
    '## Task lessons', ...lessonTable(records, tasks, arms), '',
    '## Skills changed', ...records.flatMap((r) => r.lessons.changes.map((change) => `- ${r.arm}/${r.task}/rep${r.rep}: ${change}`)), '',
    '## Task agent tool calls', ...toolTable(records, arms, (r) => r.tool_counts), '',
    '## Lead agent tool calls', ...toolTable(records, arms, (r) => r.lead_tool_counts), '',
    '## Errors', ...(errors.length ? errors : ['none']), '',
    '## Notes per cell', ...records.map((r) => `- ${r.arm}/${r.task}/rep${r.rep} = ${r.score} (${r.outcome}): ${r.notes.join('; ')}`),
  ].join('\n');
  writeFileSync(join(dir, 'report.md'), `${text}\n`);
  console.log(text);
}

main();
