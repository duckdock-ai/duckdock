import { useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Markdown } from '@astryxdesign/core/Markdown';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { COMMENT } from '../../../server/src/shapes/taskComments.shared';
import { api, type Task, type TaskEvent } from '../platform/api';
import { MARKDOWN_PARTS } from '../platform/Formula';
import { useT } from '../platform/i18n';
import { moverName } from '../platform/Said';
import type { Act } from './taskActions';

const COMMENT_ROWS = 2;

export function TaskComments({ task, events, act }: { task: Task; events: TaskEvent[]; act: Act }) {
  const t = useT();
  const [text, setText] = useState('');
  const comments = events.filter((e) => e.kind === COMMENT);
  const send = () => { const said = text.trim(); if (!said) return; act(api('/commands/task.comment', 'POST', { id: task.id, text: said })); setText(''); };
  return (
    <section className="task-comments">
      <h3>{t.comments.title(comments.length)}</h3>
      {comments.map((comment) => (
        <div key={comment.id} className="task-comment">
          <Text type="supporting" color="secondary">{moverName(t, comment.actor)} · {new Date(comment.ts).toLocaleString(t.time.locale, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' })}</Text>
          <Markdown density="compact" components={MARKDOWN_PARTS}>{comment.text}</Markdown>
        </div>
      ))}
      <TextArea label={t.comments.write} isLabelHidden rows={COMMENT_ROWS} placeholder={t.comments.placeholder} value={text} onChange={setText} />
      <div className="row end"><Button size="sm" label={t.comments.send} isDisabled={!text.trim()} onClick={send} /></div>
    </section>
  );
}
