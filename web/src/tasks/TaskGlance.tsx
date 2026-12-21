import { useEffect, useState } from 'react';
import { Text } from '@astryxdesign/core/Text';
import { api, type Task } from '../platform/api';
import { useT, type Dict } from '../platform/i18n';
import { agoText, useAgo } from '../platform/PullRow';
import { glanceOf, type Glance, type GlanceReport } from './glance';

function moreOf(t: Dict, place: Glance, now: number): string {
  if (place.tab === 'report') return agoText(place.at, now, t);
  if (place.tab === 'diff') return t.task.glanceLines(place.added, place.removed);
  if (place.tab === 'run') return agoText(place.at, now, t);
  if (place.tab === 'diagrams') return String(place.count);
  return '';
}

export function useGlance(task: Task): Glance[] {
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

export function useGlanceText(places: Glance[]): (tab: string) => string {
  const t = useT();
  const now = useAgo();
  return (tab) => { const place = places.find((one) => one.tab === tab); return place ? moreOf(t, place, now) : ''; };
}

export function GlanceMore({ text }: { text: string }) {
  return text ? <span className="tab-more"><Text type="supporting" color="secondary" hasTabularNumbers>{text}</Text></span> : null;
}
