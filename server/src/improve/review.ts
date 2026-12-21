import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { z } from 'zod';
import { askService } from '../agents/ask.js';
import { getProject, improvementsOf, lastRunOf, listAgents, listPipelines, listProjects, newId, RUN_KIND, tasksStartedSince, type Project } from '../db.js';
import { listSkills } from '../knowledge/skills.js';
import { CommandError, commandNamed, define, isPerson, mayManage, type Actor } from '../platform/command.js';
import { m } from '../platform/i18n.js';
import { readJson } from '../platform/stored.js';
import { improvementDays, serviceRun } from '../settings/config.js';
import { CHANGE_COMMANDS, proposalShape, proposeImprovement, shownImprovement } from './improvements.js';
import { DAY_MS, signalsOf } from './signals.js';

export const IMPROVER = 'Improvement review';
export const IMPROVE_SWEEP_MS = 3_600_000;
const WINDOW_DAYS = 14;
const MAX_PROPOSALS = 5;
const MIN_CONFIDENCE = 0.7;
const PROMPT_CHARS = 1500;
const RULES_FILE = 'AGENTS.md';
const RULES_CHARS = 4000;
export const sharedRulesOf = (repoPath: string): string => {
  const file = join(repoPath, RULES_FILE);
  return existsSync(file) ? readFileSync(file, 'utf8').slice(0, RULES_CHARS) : '';
};

export const SYSTEM = `You are the improvement reviewer of DuckDock, a harness that delegates software work to AI agents through tasks. A task goes through a pipeline of steps (work, review, check, person, merge); agents with prompts, skills and tools perform the steps; the lead agent talks to people and routes each task to a pipeline by its purpose.

You read signals counted from the recent work of one project and propose changes to the harness that would make the next tasks go better: fewer returns from review and from people, fewer held, failed and retried steps, fewer refused tool calls, fewer tokens for the same result, better routing. You never change anything yourself: every proposal goes to a person, who accepts or rejects it.

What you may propose, each as the exact commands DuckDock runs on acceptance:
- change when a pipeline is used: pipeline.graph with id and purpose only (it changes the purpose and leaves the steps);
- change the steps of a pipeline: pipeline.graph with id, stages and edges (the same shape as the pipeline shown below), then pipeline.publish with id and a note;
- change an agent's prompt, when-to-call line (about), skills, read_only or max_turns: agent.update with id and only the fields that change; for a prompt send the whole new prompt;
- give a skill to an agent (agent.update skills, the whole list) or fix a skill (skill.patch, skill.edit, skill.create);
- limit the tools of a step (pipeline.graph stage limits) when the signals show a tool is never used or always refused there;
- a tool or command that is missing, or a rule in the way, with an empty change list: accepting it puts a task on the board.

Rules:
- Every proposal stands on evidence from the signals: name the signal, the count and the task ids. No evidence, no proposal.
- One or two returns are noise; propose when a pattern repeats. Most reviews propose little; "nothing" is a good answer when the work went well.
- Do not propose what a person already rejected: the rejected list gives their reasons. Do not repeat an open proposal.
- Do not propose fixes for the environment (a missing program, a key not set, a broken install, a provider limit): people fix those.
- Tasks that keep going to the wrong agent (routes_back, returns that say this was not work for the agent, or two agents taking the same kind of task): propose a new about (the agent's "When to call") with agent.update, as kind prompt. Write it as one or two sentences that name the kind of work, where it is done and, when another agent is close, what is not for this one. Name the tasks that were misrouted in the evidence.
- When an agent's prompt repeats what the repository's AGENTS.md (shown below) already gives every agent, propose agent.update with a shorter prompt that keeps only what differs for this agent, and quote the repeated sentences in why. What is common to all agents belongs in AGENTS.md; do not move agent-specific rules there.
- A change must fit the whole project, not one task. Keep prompts short; replace a wrong sentence instead of appending notes.
- Use only ids that appear below. Every command input must match its schema exactly.
- kind is exactly one of: pipeline (the steps of a pipeline), purpose (when a pipeline is used), prompt (an agent prompt), skill (a skill or who has it), tools (the tools or limits of a step or agent), missing (a tool or command that does not exist), rule (a rule in the way). One proposal is one kind: split a change of two kinds into two proposals.
- signal is one of: review_returns, person_rejections, held_steps, failing_steps, retries, tokens, refusals, tool_errors, tool_use, lessons, routes_back.
- confidence is how sure you are the change helps, from 0 to 1; below ${MIN_CONFIDENCE} leave it out.

Answer with one JSON object and nothing else:
{"summary": "one or two sentences on how the work went and what you propose", "proposals": [{"kind": "...", "title": "...", "why": "...", "confidence": 0.8, "evidence": [{"signal": "...", "count": 3, "tasks": ["..."], "detail": "..."}], "change": [{"command": "...", "input": {}}]}]}
At most ${MAX_PROPOSALS} proposals.`;

const proposalItem = z.object({ ...proposalShape, confidence: z.number().min(0).max(1).default(0) });
const answerShape = z.object({ summary: z.string().default(''), proposals: z.array(z.unknown()).default([]) });
const UNREADABLE_SHOWN_CHARS = 300;
const titleOf = z.object({ title: z.string() });

function harness(project: Project) {
  return {
    pipelines: listPipelines().map((p) => ({ id: p.id, name: p.name, purpose: p.purpose, default: p.id === project.pipeline_id, max_loops: p.max_loops, stages: p.stages, edges: p.edges })),
    agents: listAgents().map((a) => ({ id: a.id, name: a.name, about: a.about, read_only: !!a.read_only, skills: a.skills, max_turns: a.max_turns, prompt: a.prompt.slice(0, PROMPT_CHARS) })),
    skills: listSkills(project.repo_path).map((s) => ({ name: s.name, description: s.description, source: s.scope })),
  };
}

export function asked(project: Project, signals: ReturnType<typeof signalsOf>): string {
  const decided = improvementsOf(project.id).map(shownImprovement);
  const rejected = decided.filter((p) => p.status === 'rejected').map((p) => ({ title: p.title, change: p.change, reason: p.reason }));
  const open = decided.filter((p) => p.status === 'open').map((p) => ({ title: p.title, change: p.change }));
  const schemas = Object.fromEntries(CHANGE_COMMANDS.map((name) => [name, commandNamed(name)?.shape() ?? null]));
  return [
    `# Project\n${project.name} (${project.id})`,
    `# Signals of the last ${signals.days} days\n${JSON.stringify(signals)}`,
    `# The harness now\n${JSON.stringify(harness(project))}`,
    `# The repository's ${RULES_FILE}, which every agent reads (do not repeat it in an agent's prompt)\n${sharedRulesOf(project.repo_path) || '(none)'}`,
    `# Rejected by people (do not propose again)\n${JSON.stringify(rejected)}`,
    `# Open proposals (do not repeat)\n${JSON.stringify(open)}`,
    `# Commands you may use and their input schemas\n${JSON.stringify(schemas)}`,
  ].join('\n\n');
}

export const answerOf = (text: string) => {
  const from = text.indexOf('{');
  const to = text.lastIndexOf('}');
  return from >= 0 && to > from ? readJson(text.slice(from, to + 1), answerShape) : undefined;
};

export interface Reviewed { summary: string; proposed: string[]; skipped: { title: string; why: string }[]; tokens: number }
type Answer = z.infer<typeof answerShape>;
function file(project: Project, answer: Answer, runId: string): Omit<Reviewed, 'tokens'> {
  const proposed: string[] = [];
  const skipped: { title: string; why: string }[] = [];
  for (const raw of answer.proposals.slice(0, MAX_PROPOSALS)) {
    const read = proposalItem.safeParse(raw);
    if (!read.success) { skipped.push({ title: titleOf.safeParse(raw).data?.title ?? '', why: read.error.issues.map((i) => `${i.path.join('.')} ${i.message}`).join('; ') }); continue; }
    const { confidence, ...p } = read.data;
    if (confidence < MIN_CONFIDENCE) { skipped.push({ title: p.title, why: m().improveUnsure(confidence) }); continue; }
    try { proposed.push(proposeImprovement({ ...p, attempted: '', projectId: project.id, source: 'review', author: IMPROVER, runId }).id); } catch (e) {
      if (!(e instanceof CommandError)) throw e;
      skipped.push({ title: p.title, why: e.message });
    }
  }
  return { summary: answer.summary, proposed, skipped };
}

const reviewing = new Set<string>();
export async function reviewProject(project: Project): Promise<Reviewed> {
  const signals = signalsOf(project.id, WINDOW_DAYS);
  if (!signals.tasks_worked) return { summary: m().improveNothingToRead, proposed: [], skipped: [], tokens: 0 };
  if (reviewing.has(project.id)) throw new CommandError('conflict', m().improveRunning);
  reviewing.add(project.id);
  const runId = newId();
  const role = serviceRun('improvement');
  try {
    const said = await askService({ id: runId, kind: RUN_KIND.improvement, projectId: project.id, agent: IMPROVER }, { system: SYSTEM, prompt: asked(project, signals), model: role.model || undefined, connectionId: role.connectionId }, (told) => answerOf(told.text) !== null);
    const answer = answerOf(said.text);
    if (!answer) throw new CommandError('invalid', `${m().improveUnreadable}: ${said.text.slice(0, UNREADABLE_SHOWN_CHARS)}`);
    return { ...file(project, answer, runId), tokens: said.spent.tokens_in + said.spent.tokens_out };
  } finally {
    reviewing.delete(project.id);
  }
}

export const improvementReview = define({
  name: 'improvement.review',
  effect: 'write',
  description: `Review how the work of a project has gone in the last ${WINDOW_DAYS} days and propose improvements of the harness: an agent reads the signals (review returns, people's rejections and reasons, held, failed and retried steps, refused tool calls, tool use, tokens, lessons, routing that went back) and files proposals with evidence into the improvements inbox. Nothing changes until a person accepts. Answers with the summary, the proposals filed and the ones left out with why.`,
  input: z.object({ project_id: z.string() }),
  run: async ({ project_id }, actor: Actor) => {
    if (!isPerson(actor) && actor.kind !== 'lead') throw new CommandError('forbidden', m().improvementIsPersons);
    if (!mayManage(actor)) throw new CommandError('forbidden', m().needManage);
    if (actor.kind === 'lead' && actor.projectId !== project_id) throw new CommandError('not_found', m().projectMissing);
    const project = getProject(project_id);
    if (!project) throw new CommandError('not_found', m().projectMissing);
    return reviewProject(project);
  },
});

export function dueForReview(project: Project, now: number, days: number): boolean {
  if (!days) return false;
  const last = lastRunOf(project.id, RUN_KIND.improvement) ?? project.created;
  return now - last >= days * DAY_MS && tasksStartedSince(project.id, last) > 0;
}

export function sweepImprovements(now = Date.now()) {
  const days = improvementDays();
  for (const project of listProjects()) {
    if (!dueForReview(project, now, days) || reviewing.has(project.id)) continue;
    void reviewProject(project).catch((e: unknown) => { console.error('duckdock improvement review failed:', e instanceof Error ? e.message : String(e)); });
  }
}
