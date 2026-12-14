import { type StepResult, type Waiting, ends, holds, waits } from '../shapes/stepResult.shared.js';
import { stepType, PASS } from './steps.js';
import { BLOCK, formatResult, formatReview, REPORT_SUMMARY_CHARS, VERDICTS, type Blocked, type Verdict } from './runtools.js';
import { addEvent, evidenceOfTask, getTask, noteReport, setTask, type Project, type Task } from '../db.js';
import { endingOf, handTo } from './handoff.js';
import { waitEnds } from '../shapes/pipeline.shared.js';
import { MINUTE_MS } from '../platform/units.js';
import { dropTaskCopy, hasChanges } from '../platform/git.js';
import { readsOnly } from './agentLimits.js';
import { m } from '../platform/i18n.js';
import { addedComments } from './noComments.js';
import { AgentRun } from './agentRun.js';
import { STEP } from '../shapes/steps.shared.js';
import { EVIDENCE_KIND, EVIDENCE_SOURCE, OPEN_FIELD, recordEvidence } from './evidence.js';
import { z } from 'zod';
import { readJson } from '../platform/stored.js';
import { proposeGotcha, type SettledFinding } from '../knowledge/fromFindings.js';

function readVerdict(text: string): Verdict | null {
  const said = [...text.matchAll(/VERDICT:\s*(\w+)/gi)].at(-1)?.[1]?.toLowerCase();
  return VERDICTS.find((v) => v === said) ?? null;
}
const askedForReport = new Set<string>();
const askedForCriteria = new Set<string>();
function asksAgain(task: Task, run: AgentRun): boolean {
  const { outcome, state: { runId } } = run;
  const unmet = outcome.result?.criteria.filter((c) => !c.met).map((c) => `- ${c.text}`) ?? [];
  const reportAsk = { asked: askedForReport, said: m().askedReport, input: m().askReport };
  const criteriaAsk = { asked: askedForCriteria, said: m().askedCriteria(unmet.length), input: m().askCriteria(unmet.join('\n')) };
  const ask = !outcome.result ? reportAsk : unmet.length && !readsOnly(run) ? criteriaAsk : null;
  if (!ask || ask.asked.has(task.id)) {
    askedForReport.delete(task.id);
    askedForCriteria.delete(task.id);
    return false;
  }
  ask.asked.add(task.id);
  addEvent(task.id, 'system', 'dock', ask.said, { runId });
  setTask(task.id, { status: 'ready', activity: '', pending_input: ask.input });
  return true;
}
const commentAsks = new Map<string, number>();
const COMMENT_ASKS = 2;
const COMMENTS_NAMED = 30;
async function withoutComments(task: Task, run: AgentRun): Promise<StepResult | null | undefined> {
  const found = run.worktree ? await addedComments(run.at.project, run.worktree) : [];
  if (!found.length) { commentAsks.delete(task.id); return undefined; }
  const named = found.slice(0, COMMENTS_NAMED).join('\n');
  const asked = commentAsks.get(task.id) ?? 0;
  if (asked >= COMMENT_ASKS) return holds(m().commentsStay(found.length, named));
  commentAsks.set(task.id, asked + 1);
  addEvent(task.id, 'system', 'dock', m().commentsFound(found.length), { runId: run.state.runId });
  setTask(task.id, { status: 'ready', activity: '', pending_input: m().removeComments(named) });
  return null;
}

function blockedResult(task: Task, run: AgentRun, blocked: Blocked): StepResult | null {
  if (blocked.kind === BLOCK.access) return holds(m().blockedAccess(blocked.text));
  if (blocked.kind === BLOCK.later) {
    addEvent(task.id, 'system', 'dock', m().blockedLater(blocked.minutes, blocked.text), { runId: run.state.runId });
    setTask(task.id, { pending_input: m().laterAgain(blocked.text) }, false);
    return waits(Date.now() + blocked.minutes * MINUTE_MS);
  }
  const waiter = getTask(task.id) ?? task;
  const awaited = getTask(blocked.task);
  if (awaited && waitEnds(waiter, awaited)) handTo(waiter, awaited, endingOf(awaited));
  setTask(task.id, { status: 'ready', activity: '' });
  return null;
}

async function unchanged(task: Task, project: Project): Promise<StepResult> {
  const now = getTask(task.id) ?? task;
  await dropTaskCopy(project, now);
  setTask(task.id, { worktree: null, branch: null }, false);
  return holds(m().noChanges);
}

function reportedInText(task: Task, run: AgentRun) {
  const said = run.lastMessage.trim();
  if (run.outcome.result || !said || stepType(run.at.stage.kind)?.readOnly) return;
  run.outcome.result = { summary: said.slice(0, REPORT_SUMMARY_CHARS), checks: [], criteria: [], unfinished: '' };
  addEvent(task.id, 'system', 'dock', m().reportedInText, { runId: run.state.runId });
}

export async function conclude(task: Task, run: AgentRun): Promise<StepResult | null> {
  reportedInText(task, run);
  const { at: { project, stage }, state: { runId }, outcome, worktree } = run;
  if (outcome.result) {
    noteReport(task.id, { work: { by: stage.name, ts: Date.now(), ...outcome.result } });
    addEvent(task.id, 'agent', stage.name, formatResult(outcome.result), { runId });
    await goalsAnswered(task, run);
  }
  if (outcome.review) noteReport(task.id, { review: { by: stage.name, ts: Date.now(), verdict: outcome.review.verdict, summary: outcome.review.summary, findings: outcome.review.findings.length } });
  if (task.pending_input.trim()) { setTask(task.id, { status: 'ready', activity: '' }); return null; }
  if (outcome.denials.length) return holds(m().agentDenialsHeld(outcome.denials), true, [], outcome.denials);
  if (outcome.hosts.length) return holds(m().agentAsksHosts(outcome.hosts), true, outcome.hosts);
  if (outcome.question) return holds(m().agentAsks(outcome.question), true);
  if (outcome.blocked) return blockedResult(task, run, outcome.blocked);
  if (!stepType(stage.kind)?.readOnly) {
    const writable = !readsOnly(run) && !!worktree;
    if (writable && !(await hasChanges(project, worktree))) return unchanged(task, project);
    const sentBack = writable ? await withoutComments(task, run) : undefined;
    if (sentBack !== undefined) return sentBack;
    if (asksAgain(task, run)) return null;
    if (!outcome.result) noteReport(task.id, { work: { by: stage.name, ts: Date.now(), summary: m().noReport, checks: [], criteria: [], unfinished: '' } });
    return ends(PASS, { output: outcome.result || outcome.files.length ? { ...outcome.result, ...(outcome.files.length ? { files: outcome.files } : {}) } : undefined });
  }
  return judged(task, run);
}

async function goalsAnswered(task: Task, run: AgentRun): Promise<void> {
  const criteria = run.outcome.result?.criteria ?? [];
  if (!criteria.length) return;
  const open = criteria.filter((one) => !one.met).length;
  await recordEvidence({ task: getTask(task.id) ?? task, project: run.at.project, kind: EVIDENCE_KIND.goals, step: run.at.stage.name, source: EVIDENCE_SOURCE.worker, status: open ? 'failed' : 'passed', data: { criteria, [OPEN_FIELD]: open } });
}

const reviewOf = (run: AgentRun) => {
  const spoken = readVerdict(run.lastMessage);
  return run.outcome.review ?? (spoken ? { verdict: spoken, summary: run.lastMessage, findings: [] } : null);
};

const findingShape = z.object({ findings: z.array(z.object({ file: z.string(), line: z.number().nullable(), severity: z.string(), text: z.string() })).default([]) });
const lastFindings = (taskId: string, step: string): SettledFinding[] => {
  const last = evidenceOfTask(taskId).find((row) => row.kind === EVIDENCE_KIND.review && row.step === step);
  return last?.status === 'failed' ? readJson(last.data, findingShape, { findings: [] }).findings : [];
};

export async function judged(task: Task, run: AgentRun): Promise<Exclude<StepResult, Waiting>> {
  const review = reviewOf(run);
  if (review && run.at.stage.kind === STEP.review) {
    const settled = review.verdict === PASS ? lastFindings(task.id, run.at.stage.name) : [];
    if (settled.length) proposeGotcha(getTask(task.id) ?? task, run.at.stage.name, settled);
    const findings = review.findings.map((one) => ({ ...one, state: 'open' }));
    await recordEvidence({ task: getTask(task.id) ?? task, project: run.at.project, kind: EVIDENCE_KIND.review, step: run.at.stage.name, source: EVIDENCE_SOURCE.review, status: review.verdict === PASS ? 'passed' : 'failed', data: { verdict: review.verdict, summary: review.summary.slice(0, REPORT_SUMMARY_CHARS), findings, [OPEN_FIELD]: findings.length } });
  }
  return verdictOf(task, run);
}

function verdictOf(task: Task, run: AgentRun): Exclude<StepResult, Waiting> {
  const { at: { stage }, state: { runId }, outcome } = run;
  const review = reviewOf(run);
  if (!review) return holds(m().noVerdict(stage.name));
  if (outcome.review) addEvent(task.id, 'agent', stage.name, `${m().verdictLine(review.verdict)}\n\n${formatReview(review)}`, { runId, detail: JSON.stringify({ verdict: review.verdict }) });
  return review.verdict === PASS ? ends(PASS, { output: review }) : ends(review.verdict, { input: m().reviewerRemarks(stage.name, formatReview(review)), output: review });
}
