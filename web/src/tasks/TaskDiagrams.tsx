import { useCallback, useEffect, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Text } from '@astryxdesign/core/Text';
import { pageLink } from '../../../server/src/knowledge/links.shared';
import { DiagramView, type DiagramPage } from '../knowledge/Diagram';
import { api } from '../platform/api';
import { useT } from '../platform/i18n';
import { ChangeMapView } from '../review/ChangeMapView';
import { ModelChart } from '../review/ModelChart';
import { useCharts } from '../review/charts';

interface TaskDiagram extends DiagramPage { title: string; author: string; task_id: string | null }
interface Props { taskId: string; projectId: string; stamp: string; editable: boolean; notify: (m: string) => void }

export function TaskDiagrams({ taskId, projectId, stamp, editable, notify }: Props) {
  const t = useT();
  const [list, setList] = useState<TaskDiagram[] | null>(null);
  const load = useCallback(() => api<TaskDiagram[]>(`/tasks/${taskId}/diagrams`).then(setList).catch((e: Error) => notify(e.message)), [taskId, notify]);
  useEffect(() => { void load(); }, [load, stamp]);
  const { charts } = useCharts(projectId, notify);
  const add = () => api(`/tasks/${taskId}/diagrams`, 'POST', { title: t.diagram.freshTitle }).then(load).catch((e: Error) => notify(e.message));
  const mine = (charts ?? []).filter((c) => c.task_id === taskId);
  if (list === null) return editable ? <div className="task-diagrams"><Text color="secondary">{t.common.loading}</Text></div> : null;
  if (!list.length && !mine.length && !editable) return null;
  return (
    <div className="task-diagrams">
      {!editable && <Text weight="semibold">{t.diagram.ofTask}</Text>}
      {editable && <div className="row"><Text type="supporting" color="secondary">{list.length ? t.diagram.taskHint : t.diagram.taskEmpty}</Text><span className="spacer" /><Button size="sm" label={t.memory.add.diagram} onClick={() => void add()} /></div>}
      {editable && <ChangeMapView taskId={taskId} stamp={stamp} />}
      {mine.map((chart) => <ModelChart key={chart.id} chart={chart} />)}
      {list.map((d) => (
        <section key={d.id} className="task-diagram">
          <header>
            <a href={pageLink(projectId, d.id)}>{d.title}</a>
            <Text type="supporting" color="secondary">{d.task_id === taskId ? t.diagram.madeHere(d.author) : t.diagram.linked}</Text>
          </header>
          <DiagramView page={d} notify={notify} onChanged={editable && d.task_id === taskId ? load : undefined} />
        </section>
      ))}
    </div>
  );
}
