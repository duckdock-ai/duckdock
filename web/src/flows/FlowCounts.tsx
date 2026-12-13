import { useEffect, useState } from 'react';
import { SegmentedControl, SegmentedControlItem } from '@astryxdesign/core/SegmentedControl';
import { command, type Task } from '../platform/api';
import { useT } from '../platform/i18n';
import { NavIcon } from '../platform/icons';

export interface StepCount { passed: number; failed: number }
export interface FlowCounts { since: number; runs: number; capped: boolean; steps: Record<string, StepCount>; lines: Record<string, number> }
export const COUNT_PERIODS = { off: 0, day: 1, week: 7, month: 30 } as const;
export type CountPeriod = keyof typeof COUNT_PERIODS;
const isPeriod = (value: string): value is CountPeriod => Object.hasOwn(COUNT_PERIODS, value);

export function useFlowCounts(pipelineId: string | null, period: CountPeriod, tasks: Task[], fail: (e: Error) => void): FlowCounts | null {
  const days = COUNT_PERIODS[period];
  const stamp = tasks.filter((task) => task.pipeline_id === pipelineId).map((task) => `${task.id}:${task.updated}`).join(',');
  const [counts, setCounts] = useState<{ key: string; counts: FlowCounts } | null>(null);
  const key = `${pipelineId}:${days}`;
  useEffect(() => {
    if (!pipelineId || !days) return;
    let live = true;
    command<FlowCounts>('pipeline.counts', { id: pipelineId, days }).then((found) => { if (live) setCounts({ key: `${pipelineId}:${days}`, counts: found }); }).catch(fail);
    return () => { live = false; };
  }, [pipelineId, days, stamp, fail]);
  return days && counts?.key === key ? counts.counts : null;
}

export function CountsControl({ period, counts, onPeriod }: { period: CountPeriod; counts: FlowCounts | null; onPeriod: (next: CountPeriod) => void }) {
  const t = useT();
  return (
    <div className="canvas-counts" role="group" aria-label={t.canvas.counts}>
      <SegmentedControl size="sm" label={t.canvas.counts} value={period} onChange={(next) => { if (isPeriod(next)) onPeriod(next); }}>
        {Object.keys(COUNT_PERIODS).filter(isPeriod).map((one) => <SegmentedControlItem key={one} value={one} label={t.canvas.periods[one]} />)}
      </SegmentedControl>
      {counts && <span className="canvas-counts-sum">{t.canvas.countedRuns(counts.runs, counts.capped)}</span>}
    </div>
  );
}

export function StepCountView({ count, days }: { count: StepCount | undefined; days: number }) {
  const t = useT();
  if (!count) return null;
  return (
    <span className="flow-count" title={t.canvas.stepCountHint(count.passed, count.failed, days)}>
      <span className="flow-count-passed"><NavIcon name="check" />{count.passed}</span>
      {count.failed > 0 && <span className="flow-count-failed"><NavIcon name="close" />{count.failed}</span>}
    </span>
  );
}
