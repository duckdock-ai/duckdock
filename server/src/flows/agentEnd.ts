import { type StepResult, type Waiting, ends, holds, waits } from '../shapes/stepResult.shared.js';
import { stepType, PASS } from './steps.js';
import { BLOCK, cutText, formatResult, formatReview, REPORT_SUMMARY_CHARS, VERDICTS, type Blocked, type Verdict } from './runtools.js';
import { addEvent, evidenceOfTask, getTask, inputAdded, noteReport, setTask, type Project, type Task } from '../db.js';
import { endingOf, handTo } from './handoff.js';
import { changeLookedAtAfter } from './route.js';
import { waitEnds } from '../shapes/pipeline.shared.js';
import { MINUTE_MS } from '../platform/units.js';
import { dropTaskCopy, hasChanges } from '../platform/git.js';
import { heldForAsks, readsOnly } from './agentLimits.js';
import { m } from '../platform/i18n.js';
import { addedComments } from './noComments.js';
import { AgentRun, goAgain } from './agentRun.js';
import { EVIDENCE_SOURCE, OPEN_FIELD, recordEvidence } from './evidence.js';
import { EVIDENCE_KIND } from '../shapes/evidence.shared.js';
import { z } from 'zod';
import { readJson } from '../platform/stored.js';
import { reportLinksChecked } from './reportLinks.js';
import { proposeGotcha, type SettledFinding } from '../knowledge/fromFindings.js';
import { earlierFindings, nextRound, verdictKindOf } from './reviewRounds.js';
import { decisionsData } from './decisions.js';

export const reviewerRemarks = (stage: string, text: string) => `Review findings (step "${stage}"). Fix them:\n\n${text}`;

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
  return goAgain(task.id, run.at, { pending_input: inputAdded(task.id, ask.input) });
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
  goAgain(task.id, run.at, { pending_input: inputAdded(task.id, m().removeComments(named)) });
  return null;
}

function blockedResult(task: Task, run: AgentRun, blocked: Blocked): StepResult | null {
  if (blocked.kind === BLOCK.access) return holds(m().blockedAccess(blocked.text));
  if (blocked.kind === BLOCK.later) {
    addEvent(task.id, 'system', 'dock', m().blockedLater(blocked.minutes, blocked.text), { runId: run.state.runId });
    setTask(task.id, { pending_input: inputAdded(task.id, m().laterAgain(blocked.text)) }, false);
    return waits(Date.now() + blocked.minutes * MINUTE_MS);
  }
  const waiter = getTask(task.id) ?? task;
  const awaited = getTask(blocked.task);
  if (awaited && waitEnds(waiter, awaited)) handTo(waiter, awaited, endingOf(awaited));
  goAgain(task.id, run.at);
  return null;
}

async function unchanged(task: Task, project: Project): Promise<StepResult> {
  const now = getTask(task.id) ?? task;
  await dropTaskCopy(project, now);
  setTask(task.id, { worktree: null, branch: null }, false);
  return holds(m().noChanges);
}

async function changedNothing(task: Task, run: AgentRun, writable: boolean): Promise<StepResult | null> {
  if (writable && !(await hasChanges(run.at.project, run.worktree))) return unchanged(task, run.at.project);
  return run.inPlace && changeLookedAtAfter(run.at.pipeline, run.at.stage) ? holds(m().noChanges) : null;
}

async function reportedInText(task: Task, run: AgentRun): Promise<void> {
  const said = run.lastMessage.trim();
  if (run.outcome.result || !said) return;
  run.outcome.result = { summary: cutText(said, REPORT_SUMMARY_CHARS), checks: [], criteria: [], unfinished: '', unreported: true };
  addEvent(task.id, 'system', 'dock', m().reportedInText, { runId: run.state.runId });
  await resultNoted(task, run);
}

async function resultNoted(task: Task, run: AgentRun): Promise<void> {
  const { at: { stage }, state: { runId }, outcome: { result } } = run;
  if (!result) return;
  noteReport(task.id, { work: { by: stage.name, ts: Date.now(), ...result } });
  addEvent(task.id, 'agent', stage.name, formatResult(result), { runId });
  await goalsAnswered(task, run);
  await reportLinksChecked(task, run);
}

const saidMore = (taskId: string): boolean => !!getTask(taskId)?.pending_input.trim();

export async function conclude(task: Task, run: AgentRun): Promise<StepResult | null> {
  const { at: { stage }, outcome, worktree } = run;
  await resultNoted(task, run);
  if (outcome.review) noteReport(task.id, { review: { by: stage.name, ts: Date.now(), verdict: outcome.review.verdict, summary: outcome.review.summary, findings: outcome.review.findings.length } });
  if (saidMore(task.id)) { goAgain(task.id, run.at); return null; }
  const asked = heldForAsks(outcome);
  if (asked) return asked;
  if (outcome.question) return holds(m().agentAsks(outcome.question), true);
  if (outcome.blocked) return blockedResult(task, run, outcome.blocked);
  if (!stepType(stage.kind)?.readOnly) {
    if (!outcome.result && !readsOnly(run) && asksAgain(task, run)) return null;
    await reportedInText(task, run);
    const writable = !readsOnly(run) && !!worktree;
    const nothing = await changedNothing(task, run, writable);
    if (nothing) return nothing;
    const sentBack = writable ? await withoutComments(task, run) : undefined;
    if (sentBack !== undefined) return sentBack;
    if (asksAgain(task, run)) return null;
    if (!outcome.result) noteReport(task.id, { work: { by: stage.name, ts: Date.now(), summary: m().noReport, checks: [], criteria: [], unfinished: '', unreported: true } });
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
  const kind = verdictKindOf(run.at.stage.kind);
  if (review && kind) {
    const settled = review.verdict === PASS ? lastFindings(task.id, run.at.stage.name) : [];
    if (settled.length) proposeGotcha(getTask(task.id) ?? task, run.at.stage.name, settled);
    const findings = nextRound(earlierFindings(task.id, run.at.stage.name, kind), review.earlier ?? [], review.findings, review.verdict === PASS);
    const open = findings.filter((one) => one.state === 'open');
    const decided = run.decisions ? decisionsData(run.decisions.given, findings) : {};
    await recordEvidence({ task: getTask(task.id) ?? task, project: run.at.project, kind, step: run.at.stage.name, source: EVIDENCE_SOURCE.review, status: review.verdict === PASS ? 'passed' : 'failed', data: { verdict: review.verdict, summary: review.summary.slice(0, REPORT_SUMMARY_CHARS), findings, [OPEN_FIELD]: open.length, ...decided } });
    return verdictOf(task, run, { ...review, findings: open });
  }
  return verdictOf(task, run, review);
}

function verdictOf(task: Task, run: AgentRun, review: ReturnType<typeof reviewOf>): Exclude<StepResult, Waiting> {
  const { at: { stage }, state: { runId }, outcome } = run;
  if (!review) return holds(m().noVerdict(stage.name));
  if (outcome.review) addEvent(task.id, 'agent', stage.name, `${m().verdictLine(review.verdict)}\n\n${formatReview(review)}`, { runId, detail: JSON.stringify({ verdict: review.verdict }) });
  return review.verdict === PASS ? ends(PASS, { output: review }) : ends(review.verdict, { input: reviewerRemarks(stage.name, formatReview(review)), output: review });
}
