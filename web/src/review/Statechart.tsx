import { useEffect, useMemo, useState } from 'react';
import { Spinner } from '@astryxdesign/core/Spinner';
import { Text } from '@astryxdesign/core/Text';
import { STEP_JOIN, type ChartBug, type Statechart } from '../../../server/src/shapes/statechart.shared';
import { keyedSteps, type StepKey } from './stepKeys';
import { ExpandButton, FullScreen } from '../platform/FullScreen';
import { useT } from '../platform/i18n';
import { PanZoom } from '../platform/PanZoom';
import { BOX, FLOW, LABEL_PX, LINE_HEIGHT, layOut, SEPARATE_ARROWS, type Arrow, type Flow, type Box, type Laid, type Point } from './chartLayout';

const CORNER = 8;
const BOX_RADIUS = 9;
const FRAME_RADIUS = 14;
const MARK_RADIUS = 9;
const MARK_STEP = 22;
const MARK_INSET = 15;
const HEAD_BASELINE = 23;
const HEAD_INSET = 16;
const FRAME = 28;
const FRAME_HEAD = 40;
const HALF = 2;
const TEXT_SHIFT = 4;
const READABLE_PX = 11;
const LEAST_ZOOM = READABLE_PX / LABEL_PX;
const INLINE_ROOM = 64;
const INLINE_MOST = '70vh';

const between = (a: Point, b: Point, far: number): Point => {
  const length = Math.hypot(b.x - a.x, b.y - a.y) || 1;
  const t = Math.min(far, length / HALF) / length;
  return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t };
};

export function pathOf(points: Point[]): string {
  const [first, ...rest] = points;
  if (!first) return '';
  let d = `M${first.x} ${first.y}`;
  rest.forEach((point, i) => {
    const next = rest[i + 1];
    if (!next) { d += ` L${point.x} ${point.y}`; return; }
    const into = between(point, points[i] ?? point, CORNER);
    const out = between(point, next, CORNER);
    d += ` L${into.x} ${into.y} Q${point.x} ${point.y} ${out.x} ${out.y}`;
  });
  return d;
}

function useLayout(chart: Statechart, flow: Flow): Laid | null {
  const [laid, setLaid] = useState<{ of: Statechart; laid: Laid } | null>(null);
  useEffect(() => {
    let current = true;
    void layOut(chart, getComputedStyle(document.body).fontFamily, flow, new Map(), SEPARATE_ARROWS).then((made) => { if (current) setLaid({ of: chart, laid: made }); });
    return () => { current = false; };
  }, [chart, flow]);
  return laid?.of === chart ? laid.laid : null;
}

interface Picking { picked: string | null; onPick: (id: string) => void }
function BoxShape({ box, phase, hot, onPick }: { box: Box; phase: string; hot: boolean; onPick?: (id: string) => void }) {
  if (box.kind === BOX.start) return <circle className="sc-start" cx={box.x + box.width / HALF} cy={box.y + box.height / HALF} r={box.width / HALF} />;
  if (box.kind !== BOX.state) {
    return (
      <g className={`sc-${box.kind}`}>
        <rect x={box.x} y={box.y} width={box.width} height={box.height} rx={FRAME_RADIUS} />
        <text x={box.x + HEAD_INSET} y={box.y + HEAD_BASELINE}>{box.lines[0]}</text>
      </g>
    );
  }
  const marks = box.state?.marks ?? [];
  const top = box.y + (box.height - box.lines.length * LINE_HEIGHT) / HALF + LINE_HEIGHT - TEXT_SHIFT;
  const middle = box.x + (box.width - marks.length * MARK_STEP) / HALF;
  return (
    <g className={`sc-state ${phase}${marks.length ? ' broken' : ''}${hot ? ' hot' : ''}${onPick ? ' pick' : ''}`} onClick={onPick && (() => onPick(box.id))}>
      <rect x={box.x} y={box.y} width={box.width} height={box.height} rx={BOX_RADIUS} />
      {box.lines.map((line, i) => <text key={line} x={middle} y={top + i * LINE_HEIGHT} textAnchor="middle">{line}</text>)}
      {marks.map((n, i) => (
        <g key={n} className="sc-mark">
          <circle cx={box.x + box.width - MARK_INSET - i * MARK_STEP} cy={box.y + box.height / HALF} r={MARK_RADIUS} />
          <text x={box.x + box.width - MARK_INSET - i * MARK_STEP} y={box.y + box.height / HALF + TEXT_SHIFT} textAnchor="middle">{n}</text>
        </g>
      ))}
    </g>
  );
}

function ArrowShape({ arrow, hot }: { arrow: Arrow; hot: boolean }) {
  const head = `url(#sc-head${hot ? '-hot' : ''})`;
  return (
    <g className={`sc-arrow${hot ? ' hot' : ''}`}>
      <path d={pathOf(arrow.points)} markerEnd={head} markerStart={arrow.both ? head : undefined} />
      {arrow.labels.map((label) => (
        <g key={`${label.x}:${label.y}`}>
          <rect x={label.x} y={label.y} width={label.width} height={label.height} rx={TEXT_SHIFT} />
          <text x={label.x + label.width / HALF} y={label.y + label.height - TEXT_SHIFT} textAnchor="middle">{label.text}</text>
        </g>
      ))}
    </g>
  );
}

function chartFrame(chart: Statechart, laid: Laid, plain: boolean) {
  const together = chart.regions.length > 1 && !plain;
  const pad = together ? FRAME : 0;
  const head = together ? FRAME_HEAD : 0;
  return { together, pad, head, width: laid.width + pad * HALF, height: laid.height + pad + head };
}

function startOf(chart: Statechart, laid: Laid, plain: boolean): Point {
  const { pad, head, width } = chartFrame(chart, laid, plain);
  const start = laid.boxes.find((box) => box.kind === BOX.start);
  return start ? { x: pad + start.x + start.width / HALF, y: head + start.y + start.height / HALF } : { x: width / HALF, y: 0 };
}

function Canvas({ chart, laid, shown, plain, picking }: { chart: Statechart; laid: Laid; shown: ChartBug | null; plain: boolean; picking?: Picking }) {
  const t = useT();
  const { together, pad, head, width, height } = chartFrame(chart, laid, plain);
  const hot = new Set(shown?.path ?? (picking?.picked ? [picking.picked] : []));
  const order = [BOX.region, BOX.parent, BOX.state, BOX.start];
  const boxes = [...laid.boxes].sort((a, b) => order.indexOf(a.kind) - order.indexOf(b.kind));
  return (
    <svg className={`statechart${shown ? ' tracing' : ''}`} viewBox={`0 0 ${width} ${height}`} style={{ maxWidth: width, aspectRatio: `${width} / ${height}` }} role="img" aria-label={chart.title}>
      <defs>
        <marker id="sc-head" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path className="sc-head" d="M0 0 10 5 0 10z" /></marker>
        <marker id="sc-head-hot" viewBox="0 0 10 10" refX="9" refY="5" markerWidth="7" markerHeight="7" orient="auto-start-reverse"><path className="sc-head hot" d="M0 0 10 5 0 10z" /></marker>
      </defs>
      {together && (
        <g className="sc-together">
          <rect x={1} y={1} width={width - HALF} height={height - HALF} rx={FRAME_RADIUS + TEXT_SHIFT} />
          <text x={pad} y={HEAD_BASELINE + TEXT_SHIFT}>{t.review.together}</text>
        </g>
      )}
      <g transform={`translate(${pad} ${head})`}>
        {boxes.filter((b) => b.kind !== BOX.state && b.kind !== BOX.start).map((box) => <BoxShape key={box.id} box={box} phase="" hot={false} />)}
        {laid.arrows.map((arrow) => <ArrowShape key={arrow.id} arrow={arrow} hot={hot.has(arrow.from) && hot.has(arrow.to)} />)}
        {boxes.filter((b) => b.kind === BOX.state || b.kind === BOX.start).map((box) => <BoxShape key={box.id} box={box} phase={chart.phases[box.state?.phase ?? ''] ?? ''} hot={hot.has(box.id)} onPick={box.kind === BOX.state ? picking?.onPick : undefined} />)}
      </g>
    </svg>
  );
}

function StepKeys({ keys }: { keys: StepKey[] }) {
  const t = useT();
  if (!keys.length) return null;
  return (
    <div className="sc-keys" aria-label={t.review.stepKeys}>
      <Text type="label" color="secondary">{t.review.stepKeys}</Text>
      <dl>{keys.map((one) => <div key={one.key}><dt>{one.key}</dt><dd><Text type="supporting">{one.text}</Text></dd></div>)}</dl>
    </div>
  );
}

function Legend({ chart, keys, shown, onShow }: { chart: Statechart; keys: StepKey[]; shown: ChartBug | null; onShow: (bug: ChartBug | null) => void }) {
  const t = useT();
  const names = useMemo(() => new Map(chart.regions.flatMap((r) => r.states.map((s): [string, string] => [s.id, s.path.at(-1) ?? '']))), [chart]);
  const phases = Object.entries(chart.phases);
  return (
    <div className="sc-legend">
      <StepKeys keys={keys} />
      {phases.length > 0 && <div className="sc-phases">{phases.map(([name, colour]) => <span key={name} className={`sc-phase ${colour}`}>{name}</span>)}</div>}
      {chart.bugs.length > 0 && (
        <ol className="sc-bugs">
          {chart.bugs.map((bug) => (
            <li key={bug.n}>
              <button type="button" className={shown?.n === bug.n ? 'on' : ''} aria-pressed={shown?.n === bug.n} onClick={() => onShow(shown?.n === bug.n ? null : bug)}>
                <span className="sc-bug-n">{bug.n}</span>
                <span className="sc-bug-text">
                  <Text weight="semibold">{bug.sentence}</Text>
                  <Text type="supporting" color="secondary">{bug.path.map((id) => names.get(id) ?? '').filter(Boolean).join(' → ')}</Text>
                </span>
              </button>
            </li>
          ))}
        </ol>
      )}
      {!chart.whole && <Text type="supporting" color="secondary">{t.review.onlyPaths}</Text>}
    </div>
  );
}

export function StatechartView({ chart: given, plain = false, picking }: { chart: Statechart; plain?: boolean; picking?: Picking }) {
  const t = useT();
  const { chart, keys } = useMemo(() => { const keyed = keyedSteps(given.regions, STEP_JOIN); return { chart: { ...given, regions: keyed.regions }, keys: keyed.keys }; }, [given]);
  const laid = useLayout(chart, plain ? FLOW.right : FLOW.down);
  const [shown, setShown] = useState<ChartBug | null>(null);
  const [full, setFull] = useState(false);
  const drawn = laid ? <Canvas chart={chart} laid={laid} shown={shown} plain={plain} picking={picking} /> : null;
  const frame = useMemo(() => (laid ? chartFrame(chart, laid, plain) : null), [chart, laid, plain]);
  const start = useMemo(() => (laid ? startOf(chart, laid, plain) : null), [chart, laid, plain]);
  return (
    <div className="sc">
      {drawn && frame && start
        ? <PanZoom size={frame} label={chart.title} least={LEAST_ZOOM} focus={start} wheel="pinch" height={`min(${frame.height + INLINE_ROOM}px, ${INLINE_MOST})`}>{drawn}</PanZoom>
        : <div className="sc-canvas"><div className="sc-loading" role="status"><Spinner size="sm" /><Text color="secondary">{t.review.drawing}</Text></div></div>}
      {drawn && <span className="sc-expand"><ExpandButton full={false} onFull={setFull} /></span>}
      <Legend chart={chart} keys={keys} shown={shown} onShow={setShown} />
      {laid && (
        <FullScreen isOpen={full} onClose={() => setFull(false)} label={chart.title}>
          <div className="sc full">
            <span className="sc-expand"><ExpandButton full onFull={setFull} /></span>
            {frame && start && <PanZoom size={frame} label={chart.title} least={LEAST_ZOOM} focus={start}>{drawn}</PanZoom>}
            <Legend chart={chart} keys={keys} shown={shown} onShow={setShown} />
          </div>
        </FullScreen>
      )}
    </div>
  );
}
