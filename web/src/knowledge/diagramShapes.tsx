import { PLAIN_SHAPE, SHAPES, type Shape } from '../../../server/src/knowledge/diagram.shared';
import { useT } from '../platform/i18n';

const OUTLINE: Record<Shape, string> = {
  box: 'M4 4H96V96H4Z',
  round: 'M30 4H70A26 46 0 0 1 70 96H30A26 46 0 0 1 30 4Z',
  ellipse: 'M50 2A48 48 0 1 1 50 98A48 48 0 1 1 50 2Z',
  diamond: 'M50 2L98 50L50 98L2 50Z',
  hexagon: 'M14 2H86L98 50L86 98H14L2 50Z',
  slant: 'M16 2H98L84 98H2Z',
  cylinder: 'M2 14C2 -2 98 -2 98 14V86C98 102 2 102 2 86ZM98 14C98 30 2 30 2 14',
  text: 'M22 16H78M50 16V86',
};
export const SIGNS = {
  select: 'M4 2.5l8.5 5-3.6 1.2L7.2 13Z',
  note: 'M3 3.5h10v7l-3 3H3ZM13 10.5h-3v3',
  text: 'M4 4.5h8M8 4.5v9.5',
  group: 'M2.5 6.5h11v8h-11ZM2.5 3.5h5',
  entry: 'M8 6a3 3 0 1 0 .01 0Z',
  undo: 'M6 4 2.5 7.5 6 11M3 7.5h6.5a4 4 0 0 1 0 8H7',
  redo: 'M10 4l3.5 3.5L10 11M13 7.5H6.5a4 4 0 0 0 0 8H9',
  full: 'M2.5 6V2.5H6M10 2.5h3.5V6M13.5 10v3.5H10M6 13.5H2.5V10',
  small: 'M6 2.5V6H2.5M13.5 6H10V2.5M10 13.5V10h3.5M2.5 10H6v3.5',
};
export const Sign = ({ d }: { d: string }) => <svg viewBox="0 0 16 18" width="16" height="18" aria-hidden="true"><path d={d} fill="none" stroke="currentColor" strokeWidth="1.5" strokeLinecap="round" strokeLinejoin="round" /></svg>;

const DRAWN_BY_STYLE: Shape[] = ['box', 'round', 'text'];

const TEXT_SHARE: Partial<Record<Shape, number>> = { diamond: 0.56, ellipse: 0.72, hexagon: 0.76, slant: 0.76 };
export const textShareOf = (shape: Shape | undefined): number => (shape ? TEXT_SHARE[shape] : undefined) ?? 1;

export const outlineOf = (shape: Shape | undefined): string | null => (shape && !DRAWN_BY_STYLE.includes(shape) ? OUTLINE[shape] : null);

export function ShapeBack({ shape }: { shape: Shape | undefined }) {
  const d = outlineOf(shape);
  return d ? <svg className="dg-shape" viewBox="0 0 100 100" preserveAspectRatio="none" aria-hidden="true"><path d={d} vectorEffect="non-scaling-stroke" /></svg> : null;
}

export const ShapeSign = ({ shape }: { shape: Shape }) => <svg className="dg-shape-sign" viewBox="0 0 100 100" preserveAspectRatio="none" width="20" height="15" aria-hidden="true"><path d={OUTLINE[shape]} vectorEffect="non-scaling-stroke" /></svg>;

export function ShapeRow({ value, onPick, without }: { value: Shape | undefined; onPick: (shape: Shape) => void; without?: Shape[] }) {
  const t = useT();
  return (
    <div className="dg-shapes" role="group" aria-label={t.diagram.shape}>
      {SHAPES.filter((shape) => !without?.includes(shape)).map((shape) => (
        <button key={shape} type="button" className={`dg-sign${(value ?? PLAIN_SHAPE) === shape ? ' on' : ''}`} title={t.diagram.shapes[shape]} aria-label={t.diagram.shapes[shape]} aria-pressed={(value ?? PLAIN_SHAPE) === shape} onClick={() => onPick(shape)}><ShapeSign shape={shape} /></button>
      ))}
    </div>
  );
}
