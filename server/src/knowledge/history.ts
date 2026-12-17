import { z } from 'zod';
import { decisionsOfTask, dropRef, dropKnowledgeItems, getConversation, getTask, keepKnowledgeItem, knowledgeItem, projectConversations, seesConversation, eventsOfTasks, listProjects, listTasks, replaceChunks, conversationLines, type ChatMessage, type Conversation, type KnowledgeSourceId, type Task } from '../db.js';
import { announce, onAnnounced } from '../platform/bus.js';
import { when } from '../platform/lifecycle.js';
import { readJson } from '../platform/stored.js';
import { taskReport } from '../shapes/pipeline.shared.js';
import { CHUNKER, chunkBody, hashOf } from './chunks.js';
import { registerSource } from './sources.js';
import { searchKnowledge } from './search.js';

export const TASKS = 'tasks';
export const CONVERSATIONS = 'conversations';
const TASK_PREFIX = 'task:';
const CONVERSATION_PREFIX = 'conversation:';
const FINISHED: readonly string[] = ['done', 'blocked'];
const PERSON_EVENTS = ['user', 'review'];
const DAY_CHARS = 10;
const MAX_FAMILY_DEPTH = 16;

interface HistoryItem { projectId: string; source: KnowledgeSourceId; ref: string; title: string; markdown: string; changed: number }
function indexHistory(item: HistoryItem): boolean {
  const version = `${CHUNKER}:${hashOf(item.title, item.markdown)}`;
  if (knowledgeItem(item.projectId, item.source, item.ref)?.version === version) return false;
  const drafts = chunkBody(item.title, item.markdown);
  replaceChunks({ project_id: item.projectId, source: item.source, ref: item.ref, title: item.title, changed: item.changed }, drafts);
  keepKnowledgeItem({ project_id: item.projectId, source: item.source, ref: item.ref, version, format: '', state: 'indexed', reason: '', detail: '', pages: 0, chars: item.markdown.length });
  return true;
}
const section = (heading: string, lines: string[]) => (lines.some((l) => l.trim()) ? `## ${heading}\n${lines.filter((l) => l.trim()).join('\n\n')}` : '');
const day = (ts: number) => new Date(ts).toISOString().slice(0, DAY_CHARS);

export function taskMarkdown(task: Task): string {
  const report = taskReport(task);
  const work = report.work;
  const review = report.review;
  return [
    section('Task', [task.description]),
    section('Report', work ? [work.summary, work.unfinished ? `Left unfinished: ${work.unfinished}` : '', work.alsoChanged ? `Also changed: ${work.alsoChanged}` : '', work.unverified ? `Not verified: ${work.unverified}` : ''] : []),
    section('Review', review ? [`${review.verdict}: ${review.summary}`] : []),
    section('Decisions', decisionsOfTask(task.id).map((d) => `${d.kind} by ${d.decider}${d.why ? `: ${d.why}` : ''}`)),
    section('What people said', eventsOfTasks([task.id], PERSON_EVENTS).map((e) => `${e.actor}: ${e.text}`)),
  ].filter(Boolean).join('\n\n');
}
function indexTask(taskId: string): void {
  const task = getTask(taskId);
  if (!task || !FINISHED.includes(task.status)) return;
  if (indexHistory({ projectId: task.project_id, source: TASKS, ref: `${TASK_PREFIX}${task.id}`, title: task.title, markdown: taskMarkdown(task), changed: task.updated })) announce({ type: 'knowledge_index' });
}

const Card = z.object({ summary: z.string(), options: z.array(z.object({ label: z.string() })), chosen: z.number().nullable() });
const Saved = z.object({ pages: z.array(z.object({ id: z.string(), title: z.string() })) });
function lineOf(line: ChatMessage): string {
  if (line.role === 'user') return `Person: ${line.text}`;
  if (line.role === 'decision') { const card = readJson(line.text, Card.nullable(), null); const chosen = card?.chosen === null || card?.chosen === undefined ? undefined : card.options[card.chosen]; return card && chosen ? `Decided: ${card.summary} — ${chosen.label}` : ''; }
  if (line.role === 'knowledge') { const saved = readJson(line.text, Saved.nullable(), null); return saved?.pages.length ? `Saved to knowledge: ${saved.pages.map((p) => `[${p.id}] ${p.title}`).join('; ')}` : ''; }
  return '';
}
interface Turn { lines: string[]; answer: string; ts: number }
export function conversationMarkdown(lines: ChatMessage[]): string {
  const turns: Turn[] = [];
  for (const line of lines) {
    const open = turns[turns.length - 1];
    if (line.role === 'user' && (!open || open.answer)) turns.push({ lines: [], answer: '', ts: line.ts });
    const turn = turns[turns.length - 1];
    if (!turn) continue;
    if (line.role === 'agent') turn.answer = line.text; else turn.lines.push(lineOf(line));
  }
  return turns.map((turn, n) => section(`Turn ${n + 1}, ${day(turn.ts)}`, [...turn.lines, turn.answer ? `Lead: ${turn.answer}` : ''])).filter(Boolean).join('\n\n');
}
function indexConversation(c: Conversation): boolean {
  return indexHistory({ projectId: c.project_id, source: CONVERSATIONS, ref: `${CONVERSATION_PREFIX}${c.id}`, title: c.title || day(c.created), markdown: conversationMarkdown(conversationLines(c.id)), changed: c.updated });
}

export function indexHistoryNow(): void {
  const tasks = listTasks().filter((t) => FINISHED.includes(t.status));
  for (const task of tasks) indexTask(task.id);
  for (const project of listProjects()) {
    const kept = projectConversations(project.id);
    for (const c of kept) indexConversation(c);
    dropKnowledgeItems(project.id, TASKS, tasks.filter((t) => t.project_id === project.id).map((t) => `${TASK_PREFIX}${t.id}`));
    dropKnowledgeItems(project.id, CONVERSATIONS, kept.map((c) => `${CONVERSATION_PREFIX}${c.id}`));
  }
}

const historyHit = (kind: string) => (chunk: { changed: number }) => ({ kind, trust: 'history' as const, stamp: day(chunk.changed) });
const conversationHit = (chunk: { ref: string; changed: number }, viewer: string | null) => {
  const conversation = getConversation(chunk.ref.slice(CONVERSATION_PREFIX.length));
  return conversation && seesConversation(conversation, viewer ?? '') ? historyHit('conversation')(chunk) : null;
};
registerSource({ id: TASKS, describe: 'past tasks of the project: what was asked, the reports and hand-offs, the review, the decisions and what people said', hit: historyHit('task') });
registerSource({ id: CONVERSATIONS, describe: 'earlier conversations with the lead agent: what people asked, the answers, what was decided and saved', hit: conversationHit });

when('taskMoved', ({ taskId }) => indexTask(taskId));
when('decisionMade', ({ taskId }) => indexTask(taskId));
when('runOver', ({ taskId, how }) => { if (how === 'deleted') dropRef(TASKS, `${TASK_PREFIX}${taskId}`); else indexTask(taskId); });
when('leadAnswered', ({ conversationId }) => { const c = getConversation(conversationId); if (c && indexConversation(c)) announce({ type: 'knowledge_index' }); });
onAnnounced({ task_deleted: (e) => { if (e.id) dropRef(TASKS, `${TASK_PREFIX}${e.id}`); } });


const HINT_RANK = 3;
const HINTS = 3;
export interface EarlierConversation { ref: string; title: string; stamp: string; heading: string }
export async function earlierConversations(projectId: string, text: string, current: string): Promise<EarlierConversation[]> {
  const { found } = await searchKnowledge(projectId, text, { viewer: getConversation(current)?.person_id ?? null });
  return found.slice(0, HINT_RANK).filter((x) => x.source === CONVERSATIONS && x.ref !== `${CONVERSATION_PREFIX}${current}`).slice(0, HINTS).map((x) => ({ ref: x.ref, title: x.title, stamp: x.stamp, heading: x.heading }));
}

const HINT_HEAD = 'Earlier conversations that may be related (history: they may be out of date; open one with memory_read and its id):';
export async function earlierHint(projectId: string, text: string, conversationId: string): Promise<string> {
  const earlier = await earlierConversations(projectId, text, conversationId);
  return earlier.length ? [HINT_HEAD, ...earlier.map((x) => `- [${x.ref}] ${x.title}, ${x.stamp}${x.heading ? ` › ${x.heading}` : ''}`)].join('\n') : '';
}

const above = (task: Task) => task.parent_id ?? task.called_by;
export function taskFamilyRefs(taskId: string): string[] {
  const all = listTasks();
  const byId = new Map(all.map((t) => [t.id, t]));
  const under = new Map<string, string[]>();
  for (const t of all) { const up = above(t); if (up) under.set(up, [...(under.get(up) ?? []), t.id]); }
  let root = byId.get(taskId);
  for (let depth = 0; root && above(root) && depth < MAX_FAMILY_DEPTH; depth++) root = byId.get(above(root) ?? '') ?? root;
  const ids = new Set([taskId]);
  const walk = (id: string, depth: number) => { ids.add(id); if (depth < MAX_FAMILY_DEPTH) for (const child of under.get(id) ?? []) walk(child, depth + 1); };
  if (root) walk(root.id, 0);
  return [...ids].map((id) => `${TASK_PREFIX}${id}`);
}
