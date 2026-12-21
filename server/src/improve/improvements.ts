import { stableJson } from '../shapes/stableJson.shared.js';
import { createHash } from 'node:crypto';
import { z } from 'zod';
import { raise, settle } from '../people/attention.js';
import { addImprovement, EVAL_STATES, getAgent, getImprovement, getPipeline, getProject, improvementByPrint, improvementsOf, IMPROVEMENT_KINDS, IMPROVEMENT_STATES, listAgents, listPipelines, newId, setImprovement, type EvalState, type Improvement, type ImprovementKind, type ImprovementSource } from '../db.js';
import { actorName, CommandError, commandNamed, define, isPerson, run, type Actor } from '../platform/command.js';
import { announce } from '../platform/bus.js';
import { m } from '../platform/i18n.js';
import { listOf, readJson } from '../platform/stored.js';
import { taskCreate } from '../tasks/taskCommands.js';
import '../agents/agentCommands.js';
import '../flows/pipelineCommands.js';
import '../knowledge/skillCommands.js';
import '../projects/projectCommands.js';
import { signalsOf } from './signals.js';

export const CHANGE_COMMANDS = ['pipeline.graph', 'pipeline.publish', 'pipeline.save', 'project.pipeline', 'agent.update', 'agent.create', 'skill.create', 'skill.patch', 'skill.edit', 'skill.enable', 'project.update'] as const;
const MAX_CHANGES = 4;
const MAX_EVIDENCE = 8;
const MAX_TASKS_NAMED = 10;
const TITLE_CHARS = 160;
const TEXT_CHARS = 2000;
const DETAIL_CHARS = 400;
const SIGNAL_CHARS = 60;
const RESULT_CHARS = 1500;
const MAX_SIGNAL_DAYS = 90;
const DEFAULT_SIGNAL_DAYS = 14;
const AGENT_FIELDS_JUDGED = ['prompt', 'skills', 'read_only', 'browser', 'model', 'max_turns', 'effort'];
const PIPELINE_FIELDS_JUDGED = ['"limits"', '"skills"'];
const SKILL_COMMAND = 'skill.';
const AGENT_COMMAND = 'agent.';
const PIPELINE_COMMAND = 'pipeline.';

export const evidenceShape = z.object({
  signal: z.string().trim().min(1).max(SIGNAL_CHARS).describe('Which signal: review_returns, person_rejections, held_steps, failing_steps, retries, tokens, refusals, tool_errors, tool_use, lessons, routes_back, or what you ran into'),
  count: z.number().int().min(0).default(0).describe('How many times it happened in the window'),
  tasks: z.array(z.string()).max(MAX_TASKS_NAMED).default([]).describe('Ids of the tasks it happened in'),
  detail: z.string().trim().max(DETAIL_CHARS).default('').describe('One sentence on what the numbers show'),
});
export const changeShape = z.object({
  command: z.string().describe(`The command that makes the change: one of ${CHANGE_COMMANDS.join(', ')}`),
  input: z.record(z.string(), z.unknown()).describe('The exact input of that command, as its schema asks'),
});
export type Evidence = z.infer<typeof evidenceShape>;
export type Change = z.infer<typeof changeShape>;
export const proposalShape = {
  kind: z.enum(IMPROVEMENT_KINDS).describe('pipeline (steps of a pipeline), purpose (when to use a pipeline), prompt (an agent prompt), skill (a skill or who has it), tools (tools or limits of a step or agent), missing (a tool or command that does not exist), rule (a rule that stood in the way)'),
  title: z.string().trim().min(1).max(TITLE_CHARS).describe('The change in one line of plain words, as a person reads it in the inbox: say what the person gets ("make a task in another project when I ask for it"), never a tool, command, field or mode id'),
  why: z.string().trim().max(TEXT_CHARS).default('').describe('Why this change, tied to the evidence, in the same plain words; ids belong in change'),
  evidence: z.array(evidenceShape).max(MAX_EVIDENCE).default([]),
  change: z.array(changeShape).max(MAX_CHANGES).default([]).describe('The commands DuckDock runs, in order, when a person accepts. Empty when no command can make the change (a missing tool): then accepting puts a task for it on the board.'),
};

export interface ShownImprovement extends Omit<Improvement, 'evidence' | 'change'> { evidence: Evidence[]; change: Change[] }
export const shownImprovement = (row: Improvement): ShownImprovement => ({ ...row, evidence: readJson(row.evidence, listOf(evidenceShape), []), change: readJson(row.change, listOf(changeShape), []) });

export const fingerprintOf = (kind: ImprovementKind, title: string, change: Change[]): string =>
  createHash('sha256').update(change.length ? stableJson(change) : `${kind}:${title.toLowerCase().replace(/\s+/g, ' ').trim()}`).digest('hex');

export function needsEval(change: Change[]): boolean {
  return change.some(({ command, input }) => {
    if (command.startsWith(SKILL_COMMAND)) return true;
    if (command.startsWith(AGENT_COMMAND)) return AGENT_FIELDS_JUDGED.some((field) => field in input);
    if (command.startsWith(PIPELINE_COMMAND)) { const said = JSON.stringify(input); return PIPELINE_FIELDS_JUDGED.some((field) => said.includes(field)); }
    return false;
  });
}

const allowedCommand = (name: string): name is (typeof CHANGE_COMMANDS)[number] => CHANGE_COMMANDS.some((allowed) => allowed === name);
function checkChange(change: Change[]) {
  for (const { command, input } of change) {
    const listed = allowedCommand(command) ? commandNamed(command) : undefined;
    if (!listed) throw new CommandError('invalid', m().improvementCommandNotAllowed(command, CHANGE_COMMANDS.join(', ')));
    const problem = listed.problem(input);
    if (problem) throw new CommandError('invalid', problem);
  }
}

export interface Proposed { projectId: string; source: ImprovementSource; author: string; kind: ImprovementKind; title: string; why: string; attempted: string; evidence: Evidence[]; change: Change[]; runId: string | null }
export function proposeImprovement(p: Proposed): ShownImprovement {
  if (!getProject(p.projectId)) throw new CommandError('not_found', m().projectMissing);
  checkChange(p.change);
  const fingerprint = fingerprintOf(p.kind, p.title, p.change);
  const before = improvementByPrint(p.projectId, fingerprint);
  if (before?.status === 'rejected') throw new CommandError('conflict', m().improvementRejectedBefore(before.reason));
  if (before?.status === 'accepted') throw new CommandError('conflict', m().improvementAcceptedBefore);
  if (before?.status === 'open') {
    const evidence = [...shownImprovement(before).evidence, ...p.evidence].slice(-MAX_EVIDENCE);
    return shownImprovement(told(setImprovement(before.id, { evidence: JSON.stringify(evidence) }) ?? before));
  }
  const evaluated: EvalState = needsEval(p.change) ? 'needed' : 'none';
  const made = addImprovement({
    id: newId(), project_id: p.projectId, source: p.source, author: p.author, kind: p.kind, title: p.title, why: p.why, attempted: p.attempted,
    evidence: JSON.stringify(p.evidence), change: JSON.stringify(p.change), fingerprint, eval: evaluated, run_id: p.runId,
  });
  raise({ project_id: made.project_id, subject: improvementSubject(made.id), kind: 'improvement', title: made.title, text: made.why, people: [] });
  return shownImprovement(told(made));
}
const improvementSubject = (id: string) => `improvement:${id}`;
const told = (row: Improvement): Improvement => { announce({ type: 'improve', project_id: row.project_id }); return row; };

function projectOf(actor: Actor, given: string | undefined): string {
  if (actor.kind === 'agent') throw new CommandError('forbidden', m().improvementNotForTaskAgents);
  const id = actor.kind === 'lead' ? actor.projectId : given;
  if (!id || (given && given !== id) || !getProject(id)) throw new CommandError('not_found', m().projectMissing);
  return id;
}
const reach = (id: string): Improvement => { const row = getImprovement(id); if (!row) throw new CommandError('not_found', m().improvementMissing); return row; };
const undecided = (id: string, actor: Actor): Improvement => {
  if (!isPerson(actor)) throw new CommandError('forbidden', m().improvementIsPersons);
  const row = reach(id);
  if (row.status !== 'open' && row.status !== 'failed') throw new CommandError('conflict', m().improvementDecided);
  return row;
};

export const improvementSignals = define({
  name: 'improvement.signals',
  effect: 'read',
  description: 'How the work of a project has gone lately, counted from what DuckDock recorded: per pipeline step its runs, review returns, failures, held runs, retries and tokens per run; the reasons people gave when they returned work; tool calls the guards refused; tool errors and tool use per agent; tokens per kind of run; skills changed by lessons; and tasks the lead agent routed that were rerouted or returned by a person.',
  input: z.object({ project_id: z.string(), days: z.number().int().min(1).max(MAX_SIGNAL_DAYS).default(DEFAULT_SIGNAL_DAYS) }),
  run: ({ project_id, days }, actor) => signalsOf(projectOf(actor, project_id), days),
});

export const improvementList = define({
  name: 'improvement.list',
  effect: 'read',
  description: 'Proposed improvements of the harness of a project, newest first, with their evidence, the exact commands they would run, and what became of them (open, accepted, rejected with the reason, failed with the error).',
  input: z.object({ project_id: z.string(), status: z.enum(IMPROVEMENT_STATES).optional() }),
  run: ({ project_id, status }, actor) => improvementsOf(projectOf(actor, project_id), status).map(shownImprovement),
});

export const improvementPropose = define({
  name: 'improvement.propose',
  effect: 'write',
  description: 'Propose an improvement of how DuckDock runs the work of this project: a pipeline, when a pipeline is used, an agent prompt, a skill, the tools of a step, or a tool or rule that is missing or in the way. It goes to the improvements inbox; nothing changes until a person accepts it. A proposal a person rejected before is refused with their reason.',
  input: z.object({ project_id: z.string().optional(), attempted: z.string().trim().max(TEXT_CHARS).default('').describe('What you were trying to do when you ran into this, for a missing tool or a rule in the way'), ...proposalShape }),
  run: ({ project_id, attempted, ...said }, actor) => proposeImprovement({ ...said, attempted, projectId: projectOf(actor, project_id), source: actor.kind === 'lead' ? 'lead' : 'person', author: actorName(actor), runId: null }),
});

async function applied(row: ShownImprovement, actor: Actor): Promise<string> {
  if (!row.change.length) {
    const task = await run(taskCreate, { project_id: row.project_id, title: m().improvementTaskTitle(row.title), description: m().improvementTaskBody(row.why, row.attempted, row.evidence.map((e) => `${e.signal} ×${e.count}: ${e.detail}`).join('\n')) }, actor);
    return m().improvementTaskMade(task.id);
  }
  const done: string[] = [];
  for (const { command, input } of row.change) {
    const listed = commandNamed(command);
    if (!listed) throw new Error(m().improvementCommandNotAllowed(command, CHANGE_COMMANDS.join(', ')));
    await listed.run(input, actor);
    done.push(command);
  }
  return done.join(', ');
}

export const improvementAccept = define({
  name: 'improvement.accept',
  lead: 'ask',
  effect: 'write',
  description: 'Accept a proposed improvement: DuckDock runs its commands in order on behalf of the person who accepts, or, when it has none, puts a task for it on the board. A change to prompts, skills or tools waits for the evals battery to judge it; without_eval accepts it before that.',
  input: z.object({ id: z.string(), without_eval: z.boolean().default(false) }),
  run: async ({ id, without_eval }, actor) => {
    const row = shownImprovement(undecided(id, actor));
    if (!without_eval && (row.eval === 'needed' || row.eval === 'worse')) throw new CommandError('conflict', row.eval === 'worse' ? m().improvementJudgedWorse : m().improvementNeedsEval);
    const by = actorName(actor);
    settle(improvementSubject(id));
    try {
      const result = await applied(row, actor);
      return shownImprovement(told(setImprovement(id, { status: 'accepted', decided_by: by, decided: Date.now(), result: result.slice(0, RESULT_CHARS) }) ?? reach(id)));
    } catch (e) {
      const said = e instanceof Error ? e.message : String(e);
      return shownImprovement(told(setImprovement(id, { status: 'failed', decided_by: by, decided: Date.now(), result: m().improvementFailed(said).slice(0, RESULT_CHARS) }) ?? reach(id)));
    }
  },
});

export const improvementReject = define({
  name: 'improvement.reject',
  lead: 'ask',
  effect: 'write',
  description: 'Reject a proposed improvement with the reason. The reason is kept: the same change is not proposed again, and the next improvement review reads it.',
  input: z.object({ id: z.string(), reason: z.string().trim().max(TEXT_CHARS) }),
  run: ({ id, reason }, actor) => {
    if (!reason) throw new CommandError('invalid', m().improvementReasonRequired);
    undecided(id, actor);
    settle(improvementSubject(id));
    return shownImprovement(told(setImprovement(id, { status: 'rejected', reason, decided_by: actorName(actor), decided: Date.now() }) ?? reach(id)));
  },
});

export const improvementJudge = define({
  name: 'improvement.judge',
  lead: 'ask',
  effect: 'write',
  description: 'Record what the evals battery said about a proposed change to prompts, skills or tools: better, same or worse than without it, and the numbers in a note.',
  input: z.object({ id: z.string(), verdict: z.enum(EVAL_STATES).exclude(['none', 'needed']), note: z.string().trim().max(TEXT_CHARS).default('') }),
  run: ({ id, verdict, note }, actor) => {
    const row = undecided(id, actor);
    if (row.eval === 'none') throw new CommandError('invalid', m().improvementJudgeNothing);
    return shownImprovement(told(setImprovement(id, { eval: verdict, eval_note: note }) ?? row));
  },
});

const named = (value: unknown): unknown => {
  if (Array.isArray(value)) return value.map(named);
  if (value && typeof value === 'object') return Object.fromEntries(Object.entries(value).map(([k, v]) => [k, k === 'project_id' ? { $project: true } : named(v)]));
  if (typeof value !== 'string') return value;
  const agent = getAgent(value);
  if (agent) return { $agent: agent.name };
  const pipeline = getPipeline(value);
  return pipeline ? { $pipeline: pipeline.name } : value;
};
export const improvementEvalSeed = define({
  name: 'improvement.eval_seed',
  effect: 'read',
  description: 'The commands of a proposed improvement with ids of agents, pipelines and the project replaced by names, as the evals battery seeds a fresh DuckDock with them: save it as a file and run the battery with an arm that names it.',
  input: z.object({ id: z.string() }),
  run: ({ id }) => {
    const row = shownImprovement(reach(id));
    return { id: row.id, title: row.title, agents: listAgents().map((a) => a.name), pipelines: listPipelines().map((p) => p.name), commands: row.change.map((c) => ({ command: c.command, input: named(c.input) })) };
  },
});
