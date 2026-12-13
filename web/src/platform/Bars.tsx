import { Text } from '@astryxdesign/core/Text';
import { useT, type Dict } from './i18n';
import { PERCENT } from './units';

export interface BarRow { key: string; label: string; value: number; before: number; title?: string }

const share = (n: number, top: number) => `${(n / top) * PERCENT}%`;

export function HBars({ rows, format, label }: { rows: BarRow[]; format: (n: number) => string; label: string }) {
  const t = useT();
  const top = Math.max(1, ...rows.map((r) => Math.max(r.value, r.before)));
  return (
    <ul className="hbars" aria-label={label}>
      {rows.map((r) => (
        <li key={r.key} title={r.title ?? t.stat.barTitle(r.label, format(r.value), format(r.before))}>
          <Text maxLines={1}>{r.label}</Text>
          <span className="hbar">
            <span className="hbar-fill" style={{ inlineSize: share(r.value, top) }} />
            {r.before > 0 && <span className="hbar-was" style={{ insetInlineStart: share(r.before, top) }} />}
          </span>
          <Text type="supporting" hasTabularNumbers>{format(r.value)}</Text>
        </li>
      ))}
    </ul>
  );
}

export const runKindName = (t: Dict, kind: string): string => Object.entries(t.spend.kinds).find(([key]) => key === kind)?.[1] ?? kind;
