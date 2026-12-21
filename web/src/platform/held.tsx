import { useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { useT } from './i18n';
import { api, type Task } from './api';

const MS_IN_SECOND = 1000;

const isAccepting = (task: Task): boolean => typeof task.accepting === 'number';
export const sendingAccept = (busy: boolean, task: Task): boolean => busy || isAccepting(task);

function HeldNote({ tasks, due, notify }: { tasks: Task[]; due: number; notify: (text: string) => void }) {
  const t = useT();
  const [left] = useState(() => Math.max(due - Date.now(), 0));
  const settle = (how: 'undo' | 'now') => { for (const task of tasks) api(`/tasks/${task.id}/accept/${how}`, 'POST').catch((e: Error) => notify(e.message)); };
  const [one] = tasks;
  const what = one && tasks.length === 1 ? t.common.accepting(one.title) : t.common.acceptingMany(tasks.length);
  return (
    <div className="held-note" role="status">
      <span className="held-text">{t.common.heldFor(what, Math.ceil(left / MS_IN_SECOND))}</span>
      <Button size="sm" label={t.common.undo} onClick={() => settle('undo')} />
      <Button size="sm" variant="ghost" label={t.common.sendNow} onClick={() => settle('now')} />
      <span className="held-left" style={{ animationDuration: `${left}ms` }} aria-hidden="true" />
    </div>
  );
}

export function HeldAction({ tasks, notify }: { tasks: Task[]; notify: (text: string) => void }) {
  const held = tasks.filter(isAccepting);
  const due = Math.max(0, ...held.map((task) => task.accepting ?? 0));
  return held.length ? <HeldNote key={held.map((task) => `${task.id}:${task.accepting}`).join(',')} tasks={held} due={due} notify={notify} /> : null;
}
