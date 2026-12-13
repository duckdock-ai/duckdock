import { useEffect, useRef, useState } from 'react';
import { Text } from '@astryxdesign/core/Text';

export interface Series { key: string; label: string; tone: string; values: number[] }

const START_WIDTH = 480;
const HEIGHT = 180;
const LEFT = 44;
const BOTTOM = 24;
const TOP = 10;
const GAP = 0.32;
const GRID_LINES = 3;
const BAR_GAP_PX = 3;
const MIN_BAR_PX = 2;
const MAX_BAR_PX = 28;
const DOUBLE = 2;
const FIVE = 5;
const TEN = 10;
const STEPS = [1, DOUBLE, FIVE, TEN];
const TICK_GAP = 8;
const TICK_DROP = 4;
const LABEL_LIFT = 6;
const BAR_RADIUS = 3;

function niceStep(raw: number, whole: boolean): number {
  if (raw <= 0) return 1;
  const power = TEN ** Math.floor(Math.log10(raw));
  const step = (STEPS.find((one) => one * power >= raw) ?? TEN) * power;
  return whole ? Math.max(1, step) : step;
}

function useWidth() {
  const ref = useRef<HTMLElement>(null);
  const [width, setWidth] = useState(START_WIDTH);
  useEffect(() => {
    const node = ref.current;
    if (!node) return undefined;
    const watcher = new ResizeObserver(([entry]) => { if (entry) setWidth(Math.max(START_WIDTH / DOUBLE, Math.round(entry.contentRect.width))); });
    watcher.observe(node);
    return () => watcher.disconnect();
  }, []);
  return { ref, width };
}

interface Props { series: Series[]; labels: string[]; format: (n: number) => string; title: string; whole?: boolean }

export function DayChart({ series, labels, format, title, whole = false }: Props) {
  const { ref, width } = useWidth();
  const max = Math.max(0, ...series.flatMap((s) => s.values));
  const step = niceStep(max / GRID_LINES, whole);
  const lines = Math.max(1, Math.ceil(max / step));
  const top = step * lines;
  const plotW = width - LEFT;
  const plotH = HEIGHT - BOTTOM - TOP;
  const slot = plotW / Math.max(1, labels.length);
  const barW = Math.min(MAX_BAR_PX, Math.max(MIN_BAR_PX, (slot * (1 - GAP) - BAR_GAP_PX * (series.length - 1)) / Math.max(1, series.length)));
  const groupW = barW * series.length + BAR_GAP_PX * (series.length - 1);
  const y = (n: number) => TOP + plotH - (n / top) * plotH;
  const grid = Array.from({ length: lines }, (_, i) => step * (i + 1));
  return (
    <figure className="day-chart" ref={ref}>
      <svg width={width} height={HEIGHT} viewBox={`0 0 ${width} ${HEIGHT}`} role="img" aria-label={title}>
        <line className="day-chart-axis" x1={LEFT} x2={width} y1={y(0)} y2={y(0)} />
        {grid.map((g) => (
          <g key={g}>
            <line className="day-chart-grid" x1={LEFT} x2={width} y1={y(g)} y2={y(g)} />
            <text className="day-chart-tick" x={LEFT - TICK_GAP} y={y(g) + TICK_DROP} textAnchor="end">{format(g)}</text>
          </g>
        ))}
        {labels.map((label, day) => (
          <g key={`${label}:${day}`}>
            {series.map((s, i) => {
              const value = s.values[day] ?? 0;
              const height = Math.max(value ? MIN_BAR_PX : 0, y(0) - y(value));
              return (
                <rect key={s.key} className={`day-chart-bar ${s.tone}`} x={LEFT + day * slot + (slot - groupW) / DOUBLE + i * (barW + BAR_GAP_PX)} y={y(0) - height} width={barW} height={height} rx={BAR_RADIUS}>
                  <title>{`${label} · ${s.label}: ${format(value)}`}</title>
                </rect>
              );
            })}
            <text className="day-chart-tick" x={LEFT + day * slot + slot / DOUBLE} y={HEIGHT - LABEL_LIFT} textAnchor="middle">{label}</text>
          </g>
        ))}
      </svg>
      {series.length > 1 && (
        <figcaption className="day-chart-legend">
          {series.map((s) => <span key={s.key}><span className={`day-chart-swatch ${s.tone}`} aria-hidden="true" /><Text type="supporting" color="secondary">{s.label}</Text></span>)}
        </figcaption>
      )}
    </figure>
  );
}
