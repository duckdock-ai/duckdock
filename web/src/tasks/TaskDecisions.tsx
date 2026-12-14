import { useEffect, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Text } from '@astryxdesign/core/Text';
import { api, type Task } from '../platform/api';
import { useT } from '../platform/i18n';
import { showPage } from '../platform/route';

export interface LoggedDecision { id: string; kind: string; decider_kind: string; decider: string; why: string; page_id: string | null; ts: number }

export function TaskDecisions({ task }: { task: Task }) {
  const t = useT();
  const [rows, setRows] = useState<LoggedDecision[]>([]);
  useEffect(() => {
    let live = true;
    api<{ output: LoggedDecision[] }>('/commands/decision.log', 'POST', { task_id: task.id }).then((r) => { if (live) setRows(r.output); }).catch(() => undefined);
    return () => { live = false; };
  }, [task.id, task.updated]);
  if (!rows.length) return null;
  return (
    <section className="task-decisions">
      <h3>{t.task.decisionsTitle}</h3>
      {rows.map((row) => (
        <div key={row.id} className="task-decision">
          <Text>{`${t.task.decisionKinds[row.kind] ?? row.kind} · ${row.decider} · ${new Date(row.ts).toLocaleString(t.lang)}`}</Text>
          {row.why && <Text type="supporting" color="secondary">{row.why}</Text>}
          {row.page_id && <Button size="sm" variant="ghost" label={t.task.decisionPage} onClick={() => showPage(task.project_id, row.page_id ?? '')} />}
        </div>
      ))}
    </section>
  );
}
