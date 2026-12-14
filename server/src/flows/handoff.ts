import { addEvent, flowStore, getTask, inputAdded, setTask, taskNeeds, taskReport, waitingOn, type Task } from '../db.js';
import { STEP } from '../shapes/steps.shared.js';
import { m } from '../platform/i18n.js';
import { when } from '../platform/lifecycle.js';
import { onHanded } from '../people/attention.js';

export const HANDOFF_SUMMARY_CHARS = 2000;
export const HANDOFF_NOTE_CHARS = 1000;
export const HANDOFF_DATA_CHARS = 6000;
export const HANDOFF_TOTAL_CHARS = 16000;
const JSON_INDENT = 2;

export type Ending = 'done' | 'failed' | 'stopped';

export function endingOf(task: Task): Ending {
  if (task.status === 'done') return 'done';
  const last = task.run_id ? flowStore.steps(task.run_id).at(-1) : undefined;
  return last?.status === 'failed' ? 'failed' : 'stopped';
}

interface Cut { text: string; cut: boolean }
const cutTo = (text: string, chars: number): Cut => (text.length > chars ? { text: `${text.slice(0, chars)}…`, cut: true } : { text, cut: false });

const PERSON_STEP = STEP.human;
function personAnswers(task: Task): string {
  const answered = task.run_id ? flowStore.steps(task.run_id).filter((step) => step.kind === PERSON_STEP && step.output.trim() && step.output.trim() !== '{}') : [];
  return answered.map((step) => step.output).join('\n');
}

function partsOf(task: Task, ending: Ending): Cut[] {
  const work = taskReport(task).work;
  const words = m().handoffParts;
  const line = (label: string, value: string | undefined, chars: number): Cut[] => {
    if (!value?.trim()) return [];
    const kept = cutTo(value.trim(), chars);
    return [{ text: `${label}: ${kept.text}`, cut: kept.cut }];
  };
  const data = work?.data && Object.keys(work.data).length ? cutTo(JSON.stringify(work.data, null, JSON_INDENT), HANDOFF_DATA_CHARS) : null;
  return [
    ...(ending === 'done' ? [] : line(words.reason, taskReport(task).held?.text, HANDOFF_NOTE_CHARS)),
    ...line(words.summary, work?.summary, HANDOFF_SUMMARY_CHARS),
    ...line(words.answers, personAnswers(task), HANDOFF_DATA_CHARS),
    ...line(words.unfinished, work?.unfinished, HANDOFF_NOTE_CHARS),
    ...line(words.unverified, work?.unverified, HANDOFF_NOTE_CHARS),
    ...(data ? [{ text: `${words.data}:\n\`\`\`json\n${data.text}\n\`\`\``, cut: data.cut }] : []),
    ...(ending === 'done' ? [] : [{ text: m().handoffFallback, cut: false }]),
  ];
}

function entryOf(task: Task, ending: Ending): string {
  const parts = partsOf(task, ending);
  const head = m().handoffTask(task.title, task.id, m().handoffEnding[ending]);
  const body = parts.length ? parts.map((part) => part.text) : [m().handoffEmpty];
  const cut = parts.some((part) => part.cut) ? [m().handoffCut(task.id)] : [];
  return [head, ...body, ...cut].join('\n');
}

function withinTotal(entries: { task: Task; text: string }[], room: number): string[] {
  const kept: string[] = [];
  let left = room;
  for (const { task, text } of entries) {
    if (left <= 0) { kept.push(m().handoffCut(task.id)); continue; }
    kept.push(text.length > left ? `${text.slice(0, left)}…\n${m().handoffCut(task.id)}` : text);
    left -= text.length;
  }
  return kept;
}

export function handoffOf(title: string, ended: { task: Task; ending: Ending }[], room = HANDOFF_TOTAL_CHARS): string {
  if (!ended.length) return '';
  return [title, ...withinTotal(ended.map(({ task, ending }) => ({ task, text: entryOf(task, ending) })), room)].join('\n\n');
}

export const neededResults = (task: Task): Task[] => taskNeeds(task).flatMap((id) => { const need = getTask(id); return need?.status === 'done' ? [need] : []; });
export const neededBrief = (task: Task): string => handoffOf(m().handoffNeededTitle, neededResults(task).map((need) => ({ task: need, ending: endingOf(need) })));

export function noteNeeded(task: Task, runId: string, sessionId: string | null): void {
  if (sessionId) return;
  for (const one of neededResults(task)) addEvent(task.id, 'system', 'dock', m().handedOver(one.title, m().handoffEnding[endingOf(one)]), { runId });
}

export function handTo(waiter: Task, ended: Task, ending: Ending): void {
  const before = waiter.pending_input.trim();
  const text = handoffOf(m().handoffWaitedTitle, [{ task: ended, ending }], Math.max(0, HANDOFF_TOTAL_CHARS - before.length));
  setTask(waiter.id, { pending_input: inputAdded(waiter.id, text) }, false);
  addEvent(waiter.id, 'system', 'dock', m().handedOver(ended.title, m().handoffEnding[ending]));
}

function handToWaiters(endedId: string, ending: Ending): void {
  const ended = getTask(endedId);
  if (!ended) return;
  for (const waiter of waitingOn(endedId)) if (waiter.stage_id && waiter.status !== 'done') handTo(waiter, ended, ending);
}

when('runOver', ({ taskId, how }) => { if (how !== 'deleted') handToWaiters(taskId, how); });
when('taskFailed', ({ taskId }) => handToWaiters(taskId, 'failed'));

onHanded((task) => handoffOf(m().followUpHanded, [{ task, ending: 'done' }]));
