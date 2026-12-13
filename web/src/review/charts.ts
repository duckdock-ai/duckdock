import { useCallback, useEffect, useState } from 'react';
import type { StoredChart } from '../../../server/src/shapes/statechart.shared';
import { api } from '../platform/api';

export const CHARTS_CHANGED = 'duckdock-charts';
export type { StoredChart };

export function useCharts(projectId: string, notify: (m: string) => void): { charts: StoredChart[] | null; reload: () => void } {
  const [got, setGot] = useState<{ of: string; charts: StoredChart[] } | null>(null);
  const reload = useCallback(() => { api<StoredChart[]>(`/projects/${projectId}/charts`).then((charts) => setGot({ of: projectId, charts })).catch((e: Error) => notify(e.message)); }, [projectId, notify]);
  useEffect(() => {
    reload();
    window.addEventListener(CHARTS_CHANGED, reload);
    return () => window.removeEventListener(CHARTS_CHANGED, reload);
  }, [reload]);
  return { charts: got?.of === projectId ? got.charts : null, reload };
}
