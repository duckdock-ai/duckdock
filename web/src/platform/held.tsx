import { useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { useT } from './i18n';
import { api, type Task } from './api';

const MS_IN_SECOND = 1000;

const isAccepting = (task: Task): boolean => typeof task.accepting === 'number';
export const sendingAccept = (busy: boolean, task: Task): boolean => busy || isAccepting(task);

function HeldNote({ task, due, notify }: { task: Task; due: number; notify: (text: string) => void }) {
  const t = useT();
  const [left] = useState(() => Math.max(due - Date.now(), 0));
  const settle = (how: 'undo' | 'now') => { api(`/tasks/${task.id}/accept/${how}`, 'POST').catch((e: Error) => notify(e.message)); };
  return (
    <div className="held-note" role="status">
      <span className="held-text">{t.common.heldFor(t.common.accepting(task.title), Math.ceil(left / MS_IN_SECOND))}</span>
      <Button size="sm" label={t.common.undo} onClick={() => settle('undo')} />
      <Button size="sm" variant="ghost" label={t.common.sendNow} onClick={() => settle('now')} />
      <span className="held-left" style={{ animationDuration: `${left}ms` }} aria-hidden="true" />
    </div>
  );
}

export function HeldAction({ tasks, notify }: { tasks: Task[]; notify: (text: string) => void }) {
  const one = tasks.find(isAccepting);
  return one?.accepting ? <HeldNote key={`${one.id}:${one.accepting}`} task={one} due={one.accepting} notify={notify} /> : null;
}
