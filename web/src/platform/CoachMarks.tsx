import { useEffect, useLayoutEffect, useRef, useState, type RefObject } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Text } from '@astryxdesign/core/Text';
import { useT } from './i18n';

export interface CoachMark { id: string; target: string | null; title: string; body: string }
interface Box { top: number; left: number; width: number; height: number }
interface Placed { ring: Box | null; card: { top: number; left: number } }

const CARD_WIDTH = 300;
const CARD_HEIGHT = 168;
const GAP = 12;
const RING = 6;
const EDGE = 12;

const clamp = (value: number, low: number, high: number) => Math.max(low, Math.min(value, Math.max(low, high)));

function placeOf(root: HTMLElement, target: string | null): Placed {
  const frame = root.getBoundingClientRect();
  const found = target ? root.querySelector(target) : null;
  if (!found) return { ring: null, card: { top: Math.max(EDGE, frame.height - CARD_HEIGHT - EDGE), left: clamp(frame.width / 2 - CARD_WIDTH / 2, EDGE, frame.width - CARD_WIDTH - EDGE) } };
  const box = found.getBoundingClientRect();
  const ring = { top: box.top - frame.top - RING, left: box.left - frame.left - RING, width: box.width + RING * 2, height: box.height + RING * 2 };
  const below = ring.top + ring.height + GAP;
  const top = below + CARD_HEIGHT <= frame.height - EDGE ? below : ring.top - GAP - CARD_HEIGHT;
  return { ring, card: { top: clamp(top, EDGE, frame.height - CARD_HEIGHT - EDGE), left: clamp(ring.left + ring.width / 2 - CARD_WIDTH / 2, EDGE, frame.width - CARD_WIDTH - EDGE) } };
}

function usePlaced(within: RefObject<HTMLElement | null>, target: string | null, stamp: string): Placed | null {
  const [placed, setPlaced] = useState<Placed | null>(null);
  useLayoutEffect(() => {
    const root = within.current;
    if (!root) return undefined;
    const place = () => setPlaced(placeOf(root, target));
    place();
    const watch = new ResizeObserver(place);
    watch.observe(root);
    return () => watch.disconnect();
  }, [within, target, stamp]);
  return placed;
}

export function CoachMarks({ marks, within, stamp = '', onShow, onEnd }: { marks: CoachMark[]; within: RefObject<HTMLElement | null>; stamp?: string; onShow?: (mark: CoachMark) => void; onEnd: () => void }) {
  const t = useT();
  const [at, setAt] = useState(0);
  const mark = marks[at];
  const placed = usePlaced(within, mark?.target ?? null, stamp);
  const next = useRef<HTMLButtonElement>(null);
  const last = at === marks.length - 1;
  useEffect(() => { next.current?.focus({ preventScroll: true }); }, [at]);
  useEffect(() => { if (mark) onShow?.(mark); }, [mark, onShow]);
  if (!mark || !placed) return null;
  return (
    <div className="coach" onKeyDown={(e) => { if (e.key === 'Escape') onEnd(); }}>
      {placed.ring && <span className="coach-ring" aria-hidden="true" style={placed.ring} />}
      <section key={mark.id} className="coach-card" role="dialog" aria-label={mark.title} style={{ ...placed.card, width: CARD_WIDTH }}>
        <span className="coach-count">{t.coach.of(at + 1, marks.length)}</span>
        <Text weight="semibold">{mark.title}</Text>
        <Text type="supporting" color="secondary">{mark.body}</Text>
        <span className="coach-actions">
          {!last && <Button size="sm" variant="ghost" label={t.coach.skip} onClick={onEnd} />}
          <Button ref={next} size="sm" variant="primary" label={last ? t.coach.done : t.coach.next} onClick={() => (last ? onEnd() : setAt(at + 1))} />
        </span>
      </section>
    </div>
  );
}
