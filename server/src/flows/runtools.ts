import { doubtAsk } from './doubt.js';
import { getTask, RUN_KIND, finishedRunsSince } from '../db.js';
import { proseFindings } from '../platform/prose.js';
import { z } from 'zod';
import { processList, processLog, processPoll, processStart, processStop, startTaskProcess } from '../processes/processes.js';
import { linkedTools } from '../projects/linked.js';
import { agentActor, run as execute, type Command } from '../platform/command.js';
import { skillTools } from '../knowledge/skillTools.js';
import { serviceConnections, serviceRequest } from '../services/serviceCommands.js';
import { m } from '../platform/i18n.js';
import { checkedValues } from '../platform/fieldCheck.js';
import type { StoredFile } from '../platform/fields.shared.js';
import { modelCheck, modelConfirm, taskPlan } from '../models/modelCommands.js';
import { mapArea, mapDiff, mapExplain, mapImpact, mapPath, mapSearch, mapTour } from '../map/mapCommands.js';
import type { DockTool, RunRole, ToolContext } from '../knowledge/memory.js';
import { FINDING_STATES, type EarlierAnswer } from './reviewRounds.js';

export const VERDICTS = ['pass', 'changes'] as const;
export type Verdict = (typeof VERDICTS)[number];

export type Severity = 'blocker' | 'major' | 'minor';
export interface Finding { file: string; line: number | null; severity: Severity; text: string; decision?: string; end_line?: number | null }
export interface RunOutcome {
  review: { verdict: Verdict; summary: string; findings: Finding[]; earlier?: EarlierAnswer[] } | null;
  result: { summary: string; checks: { command: string; passed: boolean }[]; criteria: { text: string; met: boolean; evidence: string }[]; unfinished: string; alsoChanged?: string; unverified?: string; data?: Record<string, unknown>; unreported?: boolean } | null;
  files: StoredFile[];
  question: string;
  asks: string[];
  pausedFor: string[];
  unasked: string[];
  lastShell: string;
  blocked: Blocked | null;
  proposed: number;
  loaded: string[];
  saved: string[];
  claimed: Claimed;
}
export interface Claimed { tasks: string[]; files: string[] }
export const emptyOutcome = (): RunOutcome => ({ review: null, result: null, files: [], question: '', asks: [], pausedFor: [], unasked: [], lastShell: '', blocked: null, proposed: 0, loaded: [], saved: [], claimed: { tasks: [], files: [] } });
export const BLOCK = { task: 'task', access: 'access', later: 'later' } as const;
export type Blocked = { kind: typeof BLOCK.task; text: string; task: string } | { kind: typeof BLOCK.access; text: string } | { kind: typeof BLOCK.later; text: string; minutes: number };

export const REPORT_SUMMARY_CHARS = 1200;
export const REPORT_TEXT_CHARS = 1200;
export const REPORT_LIST_ITEMS = 12;
export const CLAIMS_LISTED = 100;
const SPACE = /\s/;
const LAST_WORD = /\s\S*$/;
export function cutText(text: string, chars: number): string {
  if (text.length <= chars) return text;
  const head = text.slice(0, chars);
  const lastSpace = SPACE.test(text.charAt(chars)) ? chars : head.search(LAST_WORD);
  return `${(lastSpace > 0 ? head.slice(0, lastSpace) : head).trimEnd()}…`;
}
const capOf = (data: Record<string, unknown>): Record<string, unknown> => Object.fromEntries(Object.entries(data).map(([key, value]) => [key, capped(value)]));
function capped(value: unknown): unknown {
  if (typeof value === 'string') return cutText(value, REPORT_TEXT_CHARS);
  if (Array.isArray(value)) return value.slice(0, REPORT_LIST_ITEMS).map(capped);
  if (isRecord(value)) return Object.fromEntries(Object.entries(value).map(([key, inner]) => [key, capped(inner)]));
  return value;
}
export const str = (v: unknown) => (typeof v === 'string' ? v.trim() : '');
const isRecord = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);

const unknownDecision = (given: string[], findings: Finding[]): boolean => findings.some((one) => !one.decision || !given.includes(one.decision));
const earlierAnswer = z.object({ number: z.number().int().min(1), state: z.enum(FINDING_STATES) });
const earlierAnswers = (given: unknown): EarlierAnswer[] => Object.entries(given !== null && typeof given === 'object' && !Array.isArray(given) ? given : {}).flatMap(([number, state]) => { const read = earlierAnswer.safeParse({ number: Number(number), state }); return read.success ? [read.data] : []; });

const submitReview: DockTool = {
  name: 'submit_review',
  roles: ['review'],
  description: 'Your verdict, once, at the end: pass, or changes with findings naming file, fault and fix. See duckdock-worker handing-in-work.md.',
  inputSchema: {
    type: 'object',
    properties: {
      verdict: { type: 'string', enum: [...VERDICTS] },
      summary: { type: 'string', description: 'Two or three sentences: what you checked and the state' },
      findings: {
        type: 'array',
        items: {
          type: 'object',
          properties: { file: { type: 'string' }, line: { type: 'number' }, end_line: { type: 'number' }, severity: { type: 'string', enum: ['blocker', 'major', 'minor'] }, text: { type: 'string' }, decision: { type: 'string' } },
          required: ['file', 'severity', 'text'],
        },
      },
      earlier: { type: 'object', additionalProperties: { enum: [...FINDING_STATES] } },
    },
    required: ['verdict', 'summary'],
  },
  run: (args, ctx) => {
    const verdict = args.verdict === 'pass' ? 'pass' : args.verdict === 'changes' ? 'changes' : null;
    if (!verdict) return 'verdict must be "pass" or "changes"';
    if (!str(args.summary)) return 'summary is required';
    const findings: Finding[] = (Array.isArray(args.findings) ? args.findings : []).flatMap((f) => {
      const item = (f ?? {}) as Record<string, unknown>;
      if (!str(item.text)) return [];
      const severity: Severity = item.severity === 'blocker' || item.severity === 'minor' ? item.severity : 'major';
      const decision = str(item.decision);
      return [{ file: str(item.file), line: typeof item.line === 'number' ? item.line : null, severity, text: str(item.text), ...(typeof item.end_line === 'number' ? { end_line: item.end_line } : {}), ...(decision ? { decision } : {}) }];
    });
    if (verdict === 'changes' && !findings.length) return 'A "changes" verdict needs at least one finding that says what to fix.';
    if (ctx.decisions && unknownDecision(ctx.decisions, findings)) return m().findingWithoutDecision(ctx.decisions);
    ctx.outcome.review = { verdict, summary: str(args.summary), findings, earlier: earlierAnswers(args.earlier) };
    return verdict === 'pass' ? 'Recorded: pass. Finish your answer.' : `Recorded: changes, ${findings.length} finding(s). Finish your answer.`;
  },
};

const MARKS = ['unfinished', 'also_changed', 'unverified'] as const;
function contractRefusal(args: Record<string, unknown>, ctx: ToolContext): string {
  if (ctx.contract?.marks) {
    const missing = MARKS.filter((mark) => typeof args[mark] !== 'string' || !args[mark].trim());
    if (missing.length) return `This step needs every mark of the report answered, with "nothing" when there is nothing: ${missing.join(', ')} missing. Call report_result again with them.`;
  }
  const task = ctx.taskId ? getTask(ctx.taskId) : undefined;
  if (ctx.contract?.doubt && task && finishedRunsSince(task.id, RUN_KIND.doubt, task.run_started ?? 0) === 0) return 'This step asks for a doubter before the report: call ask_doubter with your claim, settle every remark, then call report_result again.';
  return '';
}

const strings = (value: unknown): string[] => [...new Set((Array.isArray(value) ? value : []).map(str).filter(Boolean))].slice(0, CLAIMS_LISTED);

const reportResult: DockTool = {
  name: 'report_result',
  roles: ['work'],
  description: 'Hand in finished work, once; list only checks your own tool calls ran. First skill_read name duckdock-worker, file references/handing-in-work.md.',
  inputSchema: {
    type: 'object',
    properties: {
      summary: { type: 'string', description: `What changed and why, briefly (≤${REPORT_SUMMARY_CHARS} chars)` },
      checks: { type: 'array', items: { type: 'object', properties: { command: { type: 'string' }, passed: { type: 'boolean' } }, required: ['command', 'passed'] } },
      criteria: { type: 'array', description: 'One entry for every acceptance criterion of the task: is it met, and what shows it (a test, a file, a command and its result). Say met: false honestly.', items: { type: 'object', properties: { text: { type: 'string', description: 'The criterion, as given' }, met: { type: 'boolean' }, evidence: { type: 'string' } }, required: ['text', 'met'] } },
      unfinished: { type: 'string', description: 'Only when you could not finish: where you stopped, what is done and what is needed to go on.' },
      also_changed: { type: 'string', description: 'What you changed beyond the task itself (a fix you met on the way, a rename, a dependency). Leave out when nothing.' },
      unverified: { type: 'string', description: 'What you state but could not check yourself (no test, could not run it, guessed). Leave out when you checked it all.' },
      data: { type: 'object', description: 'Results for a task that waits for yours. When your brief asks for data: exactly its fields; a file field takes the attach_file id.' },
      created_tasks: { type: 'array', items: { type: 'string' }, description: 'Ids of tasks you proposed' },
      changed_files: { type: 'array', items: { type: 'string' }, description: 'Paths you changed' },
    },
    required: ['summary'],
  },
  run: (args, ctx) => {
    if (!str(args.summary)) return 'summary is required';
    const refused = contractRefusal(args, ctx);
    if (refused) return refused;
    let data: Record<string, unknown> | undefined;
    try { data = ctx.output ? checkedValues(ctx.output, isRecord(args.data) ? args.data : {}) : isRecord(args.data) ? capOf(args.data) : undefined; }
    catch (e) { return `The data does not fit what this step must return: ${e instanceof Error ? e.message : String(e)}. Call report_result again with the data fixed.`; }
    const checks = (Array.isArray(args.checks) ? args.checks : []).flatMap((c) => {
      const item = (c ?? {}) as Record<string, unknown>;
      return str(item.command) ? [{ command: str(item.command), passed: item.passed === true }] : [];
    });
    const criteria = (Array.isArray(args.criteria) ? args.criteria : []).flatMap((c) => {
      const item = (c ?? {}) as Record<string, unknown>;
      return str(item.text) ? [{ text: str(item.text), met: item.met === true, evidence: str(item.evidence) }] : [];
    });
    const summary = cutText(str(args.summary), REPORT_SUMMARY_CHARS);
    ctx.outcome.claimed = { tasks: strings(args.created_tasks), files: strings(args.changed_files) };
    ctx.outcome.result = { summary, checks, criteria, unfinished: str(args.unfinished), ...(str(args.also_changed) ? { alsoChanged: str(args.also_changed) } : {}), ...(str(args.unverified) ? { unverified: str(args.unverified) } : {}), ...(data ? { data } : {}) };
    const found = proseFindings([args.summary, args.unfinished, args.also_changed, args.unverified].filter((one) => typeof one === 'string').join('\n'));
    const cut = summary !== str(args.summary) || (!ctx.output && isRecord(args.data) && JSON.stringify(data) !== JSON.stringify(args.data));
    const said = found.length ? m().proseFound(found.map((one) => `${one.rule} «${one.excerpt}»`).join('; ')) : 'Recorded. Finish your answer.';
    return cut ? `${said} ${m().reportCut(REPORT_SUMMARY_CHARS, REPORT_TEXT_CHARS, REPORT_LIST_ITEMS)}` : said;
  },
};


const askOperator: DockTool = {
  name: 'ask_operator',
  roles: ['work', 'review'],
  description: 'Ask a person what only they can decide, then end your turn; the answer is your next message. See duckdock-worker asking-or-deciding.md.',
  inputSchema: { type: 'object', properties: { question: { type: 'string', description: 'The question, with the options you see and the one you recommend' } }, required: ['question'] },
  run: (args, ctx) => {
    if (!str(args.question)) return 'question is required';
    ctx.outcome.question = str(args.question);
    return 'The operator will see the question. End your turn now.';
  },
};



const told = async (work: () => unknown): Promise<string> => { try { return JSON.stringify(await work()); } catch (e) { return e instanceof Error ? e.message : String(e); } };
export type SlowTool = Omit<DockTool, 'run'> & { run(args: Record<string, unknown>, ctx: ToolContext): Promise<string> };
const WORK_ONLY: RunRole[] = ['work'];
export function commandTool<I>(name: string, command: Command<I, unknown>, more: { fixed?: { [K in keyof I]?: (ctx: ToolContext) => I[K] }; advice?: string; roles?: RunRole[] } = {}): SlowTool {
  const asked = z.toJSONSchema(command.input, { io: 'input' });
  const fixed = Object.entries<((ctx: ToolContext) => unknown) | undefined>(more.fixed ?? {});
  const given = fixed.map(([key]) => key);
  const properties = Object.fromEntries(Object.entries(asked.properties ?? {}).filter(([key]) => !given.includes(key)));
  return {
    name,
    ...(more.roles ? { roles: more.roles } : {}),
    description: [command.description, more.advice].filter(Boolean).join(' '),
    inputSchema: { type: 'object', properties, required: (asked.required ?? []).filter((key) => !given.includes(key)) },
    run: (args, ctx) => told(() => execute(command, { ...args, ...Object.fromEntries(fixed.map(([key, from]) => [key, from?.(ctx)])) }, agentActor(ctx))),
  };
}
export const ownTask = { task_id: (ctx: ToolContext) => ctx.taskId ?? '' };
const ownProject = { project_id: (ctx: ToolContext) => ctx.projectId };
const startFromRun = commandTool('start_process', processStart, { fixed: ownTask, advice: 'The command must listen on the port given in the PORT variable. Use this instead of starting a server in your own shell: what you start yourself is not seen by anyone and is not cleaned up. It runs with the same checks, sandbox and environment as your shell commands.' });
const startProcessTool: SlowTool = {
  ...startFromRun,
  run: (args, ctx) => told(() => {
    if (!ctx.launch) throw new Error(m().processOnlyFromRun);
    return startTaskProcess(processStart.input.parse({ ...args, task_id: ctx.taskId ?? '' }), agentActor(ctx), ctx.launch, ctx.ownPort);
  }),
};
export const processTools: SlowTool[] = [
  startProcessTool,
  commandTool('list_processes', processList, { fixed: ownTask }),
  commandTool('process_poll', processPoll),
  commandTool('process_log', processLog),
  commandTool('stop_process', processStop),
];
export const modelTools: SlowTool[] = [
  commandTool('model_check', modelCheck, { fixed: ownTask, advice: 'Run it while you write a model and after every change to code a model describes. The checker is DuckDock\'s own and this tool runs it: never search the disk for TLC, tla2tools.jar or Java (which, find, brew), and when the answer says what this machine lacks, ask the person.' }),
  commandTool('model_confirm', modelConfirm, { fixed: ownTask, roles: WORK_ONLY }),
  commandTool('ask_doubter', doubtAsk, { fixed: ownTask, roles: WORK_ONLY, advice: 'Call it after the change is made and the checks ran, before report_result, when the step or a skill asks for doubt or a quiet mistake here would be expensive.' }),
  commandTool('map_search', mapSearch, { fixed: ownProject, advice: 'The first message of a task already holds the places the map ranks for its words. Ask it when the work leads to code those places do not cover: one call by words or a name gives the place, its first line and what links to it, where a text search would need several. To find a literal value or message, search the text instead.' }),
  commandTool('map_area', mapArea, { fixed: ownProject, advice: 'Ask it for what an area holds and what depends on it, or which code a finding is about.' }),
  commandTool('map_explain', mapExplain, { fixed: ownProject, advice: 'Ask it before changing a function that other files use: one call lists who calls it and the tests that reach it, instead of searching for each caller. A function used only in its own file does not need it.' }),
  commandTool('map_impact', mapImpact, { fixed: ownProject, advice: 'Ask it before changing an exported function, a type or a shared file that other areas use: it lists what depends on it up to two steps away and the tests to run, which a text search misses when the uses go through other code.' }),
  commandTool('map_path', mapPath, { fixed: ownProject, advice: 'Ask it when you need to know how one place reaches another.' }),
  commandTool('map_tour', mapTour, { fixed: ownProject, advice: 'Ask it when you are new to a project or an area: it gives an order to read the code in and the files to open first.' }),
  commandTool('map_diff', mapDiff, { fixed: ownProject, advice: 'Ask it with since task:<this task id> to see what changed on the base branch since this task started.' }),
  commandTool('plan_change', taskPlan, { fixed: ownTask, roles: WORK_ONLY, advice: 'Call it before you write code when the task changes more than a couple of functions, or when the step asks for a plan.' }),
];
export const serviceTools: SlowTool[] = [commandTool('list_services', serviceConnections, { roles: WORK_ONLY }), commandTool('service_request', serviceRequest, { roles: WORK_ONLY })];
const added: (DockTool | SlowTool)[] = [];
export const addRunTools = (...tools: (DockTool | SlowTool)[]) => { added.push(...tools); };
export const runTools = (): (DockTool | SlowTool)[] => [submitReview, reportResult, askOperator, ...skillTools, ...linkedTools, ...added];

export function formatResult(result: NonNullable<RunOutcome['result']>): string {
  return [
    result.summary,
    ...result.checks.map((c) => `- \`${c.command}\`: ${m().claimedCheck(c.passed)}`),
    ...result.criteria.map((c) => `- ${c.text}: ${m().claimedCriterion(c.met)}${c.evidence ? ` — ${c.evidence}` : ''}`),
    ...(result.unfinished ? ['', result.unfinished] : []),
    ...(result.alsoChanged ? ['', `${m().alsoChangedTitle}: ${result.alsoChanged}`] : []),
    ...(result.unverified ? ['', `${m().unverifiedTitle}: ${result.unverified}`] : []),
  ].join('\n');
}

export function formatReview(review: NonNullable<RunOutcome['review']>): string {
  const lines = review.findings.map((f) => `- **${f.severity}** \`${f.file}${f.line ? `:${f.line}` : ''}\` — ${f.text}`);
  return [review.summary, ...(lines.length ? ['', ...lines] : [])].join('\n');
}
