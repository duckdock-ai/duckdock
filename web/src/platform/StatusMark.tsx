import { useRef } from 'react';
import type { Status } from './api';
import { useMoves } from './moments';
import { SECOND_MS } from './units';

const ICON_SIZE = 16;
const ICON_CENTER = 8;
const RING_RADIUS = 5.5;
const STROKE_WIDTH = 1.6;
const SPARK_RAYS = 6;
const SPARK_TURN_DEG = 30;
const SPARK_STRONG_EVERY_DEG = 60;
const SPARK_DIM_OPACITY = 0.45;
const PUPIL_RADIUS = 1.8;
const SPARK_ANGLES = Array.from({ length: SPARK_RAYS }, (_, i) => i * SPARK_TURN_DEG);

export function StatusMark({ status, stalled = false, label }: { status: Status; stalled?: boolean; label: string }) {
  const kind = status === 'running' && stalled ? 'stalled' : status;
  return (
    <span className={`status-mark ${kind}`} role="img" aria-label={label} title={label}>
      <svg viewBox={`0 0 ${ICON_SIZE} ${ICON_SIZE}`} width={ICON_SIZE} height={ICON_SIZE} fill="none" stroke="currentColor" strokeWidth={STROKE_WIDTH} strokeLinecap="round" strokeLinejoin="round" aria-hidden="true">
        {kind === 'backlog' && <circle cx={ICON_CENTER} cy={ICON_CENTER} r={RING_RADIUS} strokeDasharray="2.2 2.6" />}
        {kind === 'ready' && <><circle cx={ICON_CENTER} cy={ICON_CENTER} r={RING_RADIUS} /><path d="M8 5v3.2l2 1.3" /></>}
        {kind === 'running' && <g className="spark">{SPARK_ANGLES.map((a) => <path key={a} d="M8 2.2v11.6" transform={`rotate(${a} ${ICON_CENTER} ${ICON_CENTER})`} opacity={a % SPARK_STRONG_EVERY_DEG ? SPARK_DIM_OPACITY : 1} />)}</g>}
        {kind === 'stalled' && <><path d="M8 2.5 14 13H2Z" /><path d="M8 6.5v3M8 11.3v.1" /></>}
        {kind === 'review' && <><path d="M1.5 8S4 3.5 8 3.5 14.5 8 14.5 8 12 12.5 8 12.5 1.5 8 1.5 8Z" /><Pupil /></>}
        {kind === 'blocked' && <><circle cx={ICON_CENTER} cy={ICON_CENTER} r={RING_RADIUS} /><path d="M4.2 11.8 11.8 4.2" /></>}
        {kind === 'done' && <><circle cx={ICON_CENTER} cy={ICON_CENTER} r={RING_RADIUS} /><path d="m5.4 8.2 1.8 1.8 3.4-3.8" /></>}
      </svg>
    </span>
  );
}

function Pupil() {
  const self = useRef<SVGCircleElement>(null);
  useMoves(self, false);
  return <circle ref={self} className="pupil" cx={ICON_CENTER} cy={ICON_CENTER} r={PUPIL_RADIUS} fill="currentColor" stroke="none" />;
}

const WORD_SECONDS = 7;
const HASH_MULTIPLIER = 31;
export function harbourWord(words: readonly string[], taskId: string, now: number) {
  let seed = 0;
  for (const ch of taskId) seed = (seed * HASH_MULTIPLIER + ch.charCodeAt(0)) >>> 0;
  return words[(seed + Math.floor(now / SECOND_MS / WORD_SECONDS)) % words.length];
}
