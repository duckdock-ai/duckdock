import type { ReactNode } from 'react';
import { Text } from '@astryxdesign/core/Text';
import { useT } from './i18n';
import { PERCENT } from './units';

export type Better = 'more' | 'less' | 'none';
export interface Change { now: number; before: number | null; better: Better }

export function changeOf({ now, before }: Change): number | null {
  if (before === null) return null;
  if (before === 0) return now === 0 ? 0 : null;
  return Math.round(((now - before) / before) * PERCENT);
}

function tone(change: Change, percent: number | null): 'up' | 'down' | 'flat' {
  if (!percent || change.better === 'none') return 'flat';
  return (percent > 0) === (change.better === 'more') ? 'up' : 'down';
}

export function Delta({ change, against }: { change: Change; against: string }) {
  const t = useT();
  const percent = changeOf(change);
  if (percent === null) return <Text type="supporting" color="secondary">{t.stat.nothingBefore}</Text>;
  const mark = percent > 0 ? '↑' : percent < 0 ? '↓' : '→';
  return (
    <span className={`stat-delta ${tone(change, percent)}`}>
      <span aria-hidden="true">{mark}</span>
      <Text type="supporting" hasTabularNumbers>{percent === 0 ? t.stat.same : `${Math.abs(percent)}%`}</Text>
      <Text type="supporting" color="secondary">{against}</Text>
    </span>
  );
}

export function StatTile({ label, value, sub, change, against, onClick }: { label: string; value: ReactNode; sub?: ReactNode; change?: Change; against?: string; onClick?: () => void }) {
  const body = (
    <>
      <Text type="supporting" color="secondary" weight="medium">{label}</Text>
      <span className="stat-value"><Text size="xl" weight="semibold" hasTabularNumbers>{value}</Text>{sub && <Text type="supporting" color="secondary">{sub}</Text>}</span>
      {change && against !== undefined && <Delta change={change} against={against} />}
    </>
  );
  return onClick ? <button type="button" className="stat-tile pressable" onClick={onClick}>{body}</button> : <section className="stat-tile">{body}</section>;
}
