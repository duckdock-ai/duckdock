import { useEffect, useState } from 'react';
import { api, type Task } from '../platform/api';
import { useT, type Dict } from '../platform/i18n';
import { agoText, useAgo } from '../platform/PullRow';
import { glanceOf, type Glance, type GlanceReport } from './glance';

function labelOf(t: Dict, place: Glance, now: number): [string, string] {
  if (place.tab === 'report') return [t.report.tab, agoText(place.at, now, t)];
  if (place.tab === 'diff') return [t.task.tabDiff, t.task.glanceFiles(place.files, place.added, place.removed)];
  if (place.tab === 'run') return [t.task.tabRun, `${t.task.glanceRuns(place.count)} · ${agoText(place.at, now, t)}`];
  if (place.tab === 'diagrams') return [t.diagram.tab, String(place.count)];
  return [t.task.tabShots(place.count), ''];
}

function useGlance(task: Task): Glance[] {
  const [places, setPlaces] = useState<Glance[]>([]);
  useEffect(() => {
    let live = true;
    Promise.all([api<GlanceReport>(`/tasks/${task.id}/report`), api<unknown[]>(`/tasks/${task.id}/diagrams`)])
      .then(([report, diagrams]) => { if (live) setPlaces(glanceOf(report, diagrams.length)); })
      .catch(() => { if (live) setPlaces([]); });
    return () => { live = false; };
  }, [task.id, task.updated, task.status]);
  return places;
}

export function TaskGlance({ task, onTab }: { task: Task; onTab: (tab: string) => void }) {
  const t = useT();
  const now = useAgo();
  const places = useGlance(task);
  if (!places.length) return null;
  return (
    <nav className="task-glance" aria-label={t.task.glance}>
      {places.map((place) => {
        const [name, more] = labelOf(t, place, now);
        return (
          <button key={place.tab} type="button" className="task-glance-chip" onClick={() => onTab(place.tab)}>
            <span className="task-glance-name">{name}</span>
            {more && <span className="task-glance-more">{more}</span>}
          </button>
        );
      })}
    </nav>
  );
}
