import { type StepResult, type Waiting, ends, holds, waits } from '../shapes/stepResult.shared.js';
import { stepType, PASS } from './steps.js';
import { BLOCK, formatResult, formatReview, VERDICTS, type Blocked, type Verdict } from './runtools.js';
import { addEvent, getTask, noteReport, setTask, taskNeeds, type Task } from '../db.js';
import { MINUTE_MS } from '../platform/units.js';
import { hasChanges } from '../platform/git.js';
import { m } from '../platform/i18n.js';
import { addedComments } from './noComments.js';
import { AgentRun } from './agentRun.js';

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
  const ask = !outcome.result ? reportAsk : unmet.length ? criteriaAsk : null;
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
  const titles = taskNeeds(getTask(task.id) ?? task).map((id) => getTask(id)?.title ?? id).join(', ');
  setTask(task.id, { status: 'ready', activity: '', pending_input: m().waitedFor(titles) });
  return null;
}

export async function conclude(task: Task, run: AgentRun): Promise<StepResult | null> {
  const { at: { project, stage }, state: { runId }, outcome, worktree } = run;
  if (outcome.result) {
    noteReport(task.id, { work: { by: stage.name, ts: Date.now(), ...outcome.result } });
    addEvent(task.id, 'agent', stage.name, formatResult(outcome.result), { runId });
  }
  if (outcome.review) noteReport(task.id, { review: { by: stage.name, ts: Date.now(), verdict: outcome.review.verdict, summary: outcome.review.summary, findings: outcome.review.findings.length } });
  if (task.pending_input.trim()) { setTask(task.id, { status: 'ready', activity: '' }); return null; }
  if (outcome.question) return holds(m().agentAsks(outcome.question), true);
  if (outcome.blocked) return blockedResult(task, run, outcome.blocked);
  if (!stepType(stage.kind)?.readOnly) {
    if (worktree && !(await hasChanges(project, worktree))) return holds(m().noChanges);
    const sentBack = await withoutComments(task, run);
    if (sentBack !== undefined) return sentBack;
    if (asksAgain(task, run)) return null;
    if (!outcome.result) noteReport(task.id, { work: { by: stage.name, ts: Date.now(), summary: m().noReport, checks: [], criteria: [], unfinished: '' } });
    return ends(PASS, { output: outcome.result || outcome.files.length ? { ...outcome.result, ...(outcome.files.length ? { files: outcome.files } : {}) } : undefined });
  }
  return verdictOf(task, run);
}

export function verdictOf(task: Task, run: AgentRun): Exclude<StepResult, Waiting> {
  const { at: { stage }, state: { runId }, lastMessage, outcome } = run;
  const spoken = readVerdict(lastMessage);
  const review = outcome.review ?? (spoken ? { verdict: spoken, summary: lastMessage, findings: [] } : null);
  if (!review) return holds(m().noVerdict(stage.name));
  if (outcome.review) addEvent(task.id, 'agent', stage.name, `${m().verdictLine(review.verdict)}\n\n${formatReview(review)}`, { runId, detail: JSON.stringify({ verdict: review.verdict }) });
  return review.verdict === PASS ? ends(PASS, { output: review }) : ends(review.verdict, { input: m().reviewerRemarks(stage.name, formatReview(review)), output: review });
}
