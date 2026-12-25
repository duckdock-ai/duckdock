import { Badge } from '@astryxdesign/core/Badge';
import { Text } from '@astryxdesign/core/Text';
import { useT, type Dict } from '../platform/i18n';
import { ModelTool } from '../platform/ModelTool';
import { StatechartView } from './Statechart';
import type { StoredChart } from './charts';

export function ChartVerdict({ chart }: { chart: StoredChart }) {
  const t = useT();
  const broken = chart.chart?.bugs.length ?? 0;
  if (chart.stale) return <Badge variant="warning" label={t.review.stale} />;
  if (chart.outcome === 'holds') return <Badge variant="success" label={t.review.holds} />;
  if (chart.outcome === 'broken') return <Badge variant="error" label={t.review.broken(broken)} />;
  if (chart.outcome === 'tool') return <Badge variant="warning" label={chart.lacks.map((lack) => t.review.lacks[lack]).join(' · ')} />;
  if (chart.outcome === 'unconfirmed') return <Badge variant="warning" label={t.review.outcomes.unconfirmed} />;
  return <Badge variant="error" label={t.review.outcomes[chart.outcome]} />;
}
const notDrawn = (t: Dict, chart: StoredChart): string => (chart.outcome === 'tool' || chart.outcome === 'unconfirmed' || chart.outcome === 'faulty' ? t.review.notDrawn[chart.outcome] : t.review.noChart);
const outputLabel = (t: Dict, chart: StoredChart): string => (chart.outcome === 'holds' || chart.outcome === 'broken' || chart.outcome === 'failed' ? t.review.output : t.review.whatToDo);

const sizeOf = (t: Dict, chart: StoredChart) => (chart.chart ? t.review.size(chart.chart.distinct, chart.chart.regions.reduce((n, r) => n + r.states.length, 0)) : chart.path);

export function ModelChart({ chart, onOpenTask }: { chart: StoredChart; onOpenTask?: (id: string) => void }) {
  const t = useT();
  const { task_id: taskId } = chart;
  return (
    <section className="model-chart">
      <header>
        <div className="model-chart-title"><Text type="large" weight="semibold">{chart.title}</Text><ChartVerdict chart={chart} /></div>
        <Text type="supporting" color="secondary">
          {sizeOf(t, chart)} · {t.review.checked(new Date(chart.checked).toLocaleString())}
          {taskId && onOpenTask && <> · <button type="button" className="link" onClick={() => onOpenTask(taskId)}>{t.review.fromTask}</button></>}
        </Text>
        {chart.stale && <Text type="supporting" color="secondary">{t.review.staleHint}</Text>}
      </header>
      {chart.chart ? <StatechartView chart={chart.chart} /> : <Text color="secondary">{notDrawn(t, chart)}</Text>}
      {chart.outcome === 'tool' && <ModelTool />}
      <details className="model-chart-output"><summary>{outputLabel(t, chart)}</summary><pre>{chart.output}</pre></details>
    </section>
  );
}
