import { useEffect, useState } from 'react';
import { Spinner } from '@astryxdesign/core/Spinner';
import { Text } from '@astryxdesign/core/Text';
import { CHANGE, PLANNED, type ChangeMap, type ChangedUnit } from '../../../server/src/models/codeGraph.shared';
import { api } from '../platform/api';
import { useT } from '../platform/i18n';
import { ChangeCanvas } from './ChangeCanvas';

function useChangeMap(taskId: string, stamp: string): ChangeMap | null | undefined {
  const [got, setGot] = useState<{ of: string; map: ChangeMap | null } | null>(null);
  useEffect(() => {
    let current = true;
    api<ChangeMap>(`/tasks/${taskId}/change-map`).then((map) => { if (current) setGot({ of: taskId, map }); }).catch(() => { if (current) setGot({ of: taskId, map: null }); });
    return () => { current = false; };
  }, [taskId, stamp]);
  return got?.of === taskId ? got.map : undefined;
}

interface AreaReach { id: string; changed: number; dependents_outside: number; untested: number }
interface Overlap { b: { id: string; title: string }; kind: 'files' | 'symbols' | 'dependency'; where: string[] }
interface CodeReach { areas: AreaReach[]; overlaps: Overlap[] }
function useCodeReach(taskId: string, stamp: string): CodeReach | null {
  const [got, setGot] = useState<{ of: string; reach: CodeReach } | null>(null);
  useEffect(() => {
    let current = true;
    api<CodeReach>(`/tasks/${taskId}/code-reach`).then((reach) => { if (current) setGot({ of: taskId, reach }); }).catch(() => undefined);
    return () => { current = false; };
  }, [taskId, stamp]);
  return got?.of === taskId ? got.reach : null;
}

function Reach({ taskId, stamp }: { taskId: string; stamp: string }) {
  const t = useT();
  const reach = useCodeReach(taskId, stamp);
  if (!reach || (!reach.areas.length && !reach.overlaps.length)) return null;
  return (
    <div className="change-reach">
      {reach.areas.length > 0 && <Text type="supporting" color="secondary">{t.review.reachAreas(reach.areas.map((area) => t.review.reachArea(area.id, area.dependents_outside, area.untested)).join(' · '))}</Text>}
      {reach.overlaps.map((pair) => (
        <Text key={pair.b.id} type="supporting" color="secondary">
          {`${t.review.reachOverlap[pair.kind]} "${pair.b.title}": ${pair.where.join(', ')}`}
        </Text>
      ))}
    </div>
  );
}

const count = (map: ChangeMap, planned: ChangedUnit['planned']) => map.units.filter((unit) => unit.planned === planned).length;

function Notes({ map }: { map: ChangeMap }) {
  const t = useT();
  const notes = [
    map.plan > 0 ? t.review.planAbout(count(map, PLANNED.done), count(map, PLANNED.waiting), count(map, PLANNED.extra)) : '',
    map.bare > 0 ? t.review.bareAbout(map.bare) : '',
    map.missing.length > 0 ? t.review.mapMissing(map.missing.join(', ')) : '',
    map.hidden > 0 ? t.review.changeHidden(map.hidden) : '',
    map.unread.length > 0 ? t.review.changeUnread(map.unread.join(', ')) : '',
  ];
  return <>{notes.filter(Boolean).map((note) => <Text key={note} type="supporting" color="secondary">{note}</Text>)}</>;
}

export function ChangeMapView({ taskId, stamp }: { taskId: string; stamp: string }) {
  const t = useT();
  const map = useChangeMap(taskId, stamp);
  const chart = Boolean(map?.units.length);
  if (map === null) return null;
  const changed = map?.units.filter((unit) => unit.change !== CHANGE.same).length ?? 0;
  return (
    <section className="model-chart">
      <header>
        <Text type="large" weight="semibold">{t.review.changeMap}</Text>
        <Text type="supporting" color="secondary">{map === undefined ? t.review.changeAbout0 : !map.analysed ? t.review.changeNoProject : chart ? t.review.changeAbout(changed, map.units.length - changed) : t.review.changeNone}</Text>
        {map && <Notes map={map} />}
        <Reach taskId={taskId} stamp={stamp} />
      </header>
      {map === undefined && <div className="sc-loading" role="status"><Spinner size="sm" /><Text color="secondary">{t.review.changeReading}</Text></div>}
      {map && chart && <ChangeCanvas map={map} taskId={taskId} />}
    </section>
  );
}
