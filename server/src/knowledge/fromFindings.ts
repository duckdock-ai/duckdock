import { addProposal, newId, proposalsNaming, taskProposals, type Task } from '../db.js';
import { announce } from '../platform/lifecycle.js';
import { m } from '../platform/i18n.js';

export interface SettledFinding { file: string; line: number | null; severity: string; text: string }
const TITLE_CHARS = 80;
const where = (one: SettledFinding): string => (one.file ? `\`${one.file}${one.line ? `:${one.line}` : ''}\`` : '');

export function proposeGotcha(task: Task, step: string, findings: SettledFinding[]): void {
  const first = findings[0];
  if (!first) return;
  const title = m().gotchaTitle(first.text.slice(0, TITLE_CHARS));
  if (taskProposals(task.id).some((one) => one.kind === 'gotcha' && one.status === 'open')) return;
  const body = [
    m().gotchaFound(step),
    findings.map((one) => `- ${[where(one), one.text].filter(Boolean).join(' — ')}`).join('\n'),
    m().gotchaSettled(task.title, task.id),
  ].join('\n\n');
  addProposal({ id: newId(), project_id: task.project_id, task_id: task.id, memory_id: null, parent_id: null, base_version: null, kind: 'gotcha', title, body, reason: m().gotchaReason, author: step });
  const place = first.file;
  const lines = findings.map((one) => [where(one), one.text].filter(Boolean).join(' — ')).join('\n');
  announce('lessonKept', { taskId: task.id, source: 'finding', place, title: first.text.slice(0, TITLE_CHARS), text: lines, seen: place ? proposalsNaming(task.project_id, 'gotcha', `\`${place}`) : 1 });
}
