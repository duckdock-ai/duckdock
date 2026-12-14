import type { CSSProperties, ReactNode, Ref } from 'react';

export const DUCK_BODY = 'M60 104c-24 0-42-16-42-38 0-24 18-42 42-42 10 0 18 3 24 7l8 13c6 7 10 16 10 26 0 20-18 34-42 34Z';
export const DUCK_BILL = 'M84 31l18-3c3 0 4 3 2 5L92 44Z';
export const DUCK_TUFT = 'M50 24q-4-10 2-17M60 22q2-10 10-13';
export const DUCK_WING = 'M33 60c-3 15 6 27 24 30';
export const DUCK_FOOT_LEFT = 'M48 104v10h-9';
export const DUCK_FOOT_RIGHT = 'M70 104v10h9';
export const DUCK_EYE = { x: 67, y: 52, r: 6 };
const FRONT_BODY = 'M60 104c-25 0-42-16-42-39 0-25 18-41 42-41s42 16 42 41c0 23-17 39-42 39Z';
const FRONT_BILL = 'M50 60c0-3 20-3 20 0l-7 9c-2 3-4 3-6 0Z';
const FRONT_WINGS = 'M25 68c-3 11 1 20 8 24M95 68c3 11-1 20-8 24';
const FAR_EYE = { x: 82, y: 49, r: 4 };
const FRONT_EYES = { left: 'translate(-19 2)', right: 'translate(5 2)' };
const BILL_PIVOT = '86 37';
const STAND_POINT = '60 108';
const SQUASH = 0.6;
const FIGURE = { left: 8, width: 106, withFeet: 122, withoutFeet: 110 };
const MIRROR = `translate(${FIGURE.left * 2 + FIGURE.width} 0) scale(-1 1)`;
const VIEW = { withFeet: `${FIGURE.left} 0 ${FIGURE.width} ${FIGURE.withFeet}`, withoutFeet: `${FIGURE.left} 0 ${FIGURE.width} ${FIGURE.withoutFeet}` };
const RATIO = { withFeet: FIGURE.withFeet / FIGURE.width, withoutFeet: FIGURE.withoutFeet / FIGURE.width };
const MARK_TO_TEXT = 1.15;

export type DuckFace = 'side' | 'three' | 'front';
export interface DuckPose { face: DuckFace; mirror: boolean; tilt: number; stretch: number; billTurn: number }
const STANDING: DuckPose = { face: 'side', mirror: false, tilt: 0, stretch: 0, billTurn: 0 };

interface Props { size: number; feet?: boolean; tuft?: string; eye?: ReactNode; extra?: ReactNode; pose?: DuckPose; className?: string; style?: CSSProperties; label?: string; ref?: Ref<SVGSVGElement> }

function shapeOf(pose: DuckPose) {
  const front = pose.face === 'front';
  return {
    body: front ? FRONT_BODY : DUCK_BODY,
    bill: front ? FRONT_BILL : DUCK_BILL,
    billTurn: front ? '' : `rotate(${pose.billTurn} ${BILL_PIVOT})`,
    wing: front ? FRONT_WINGS : DUCK_WING,
    shape: `rotate(${pose.tilt} ${STAND_POINT}) translate(60 108) scale(${1 + pose.stretch} ${1 - pose.stretch * SQUASH}) translate(-60 -108)`,
  };
}

function Eyes({ pose, eye }: { pose: DuckPose; eye: ReactNode }) {
  const one = eye ?? <circle className="duck-eye" cx={DUCK_EYE.x} cy={DUCK_EYE.y} r={DUCK_EYE.r} />;
  if (pose.face === 'front') return <g className="duck-eyes"><g transform={FRONT_EYES.left}>{one}</g><g transform={FRONT_EYES.right}>{one}</g></g>;
  return <g className="duck-eyes">{one}{pose.face === 'three' && <circle className="duck-eye far" cx={FAR_EYE.x} cy={FAR_EYE.y} r={FAR_EYE.r} />}</g>;
}

export function Duck({ size, feet = true, tuft = DUCK_TUFT, eye, extra, pose = STANDING, className = '', style, label, ref }: Props) {
  const view = feet ? 'withFeet' : 'withoutFeet';
  const shape = shapeOf(pose);
  return (
    <svg ref={ref} className={`duck ${className}`} viewBox={VIEW[view]} width={size} height={Math.round(size * RATIO[view])} style={style} role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      <g transform={pose.mirror ? MIRROR : undefined}>
        <g transform={shape.shape}>
          <g className="duck-halo">
            <path d={shape.body} />
            <path className="halo-line" d={tuft} />
            <path d={shape.bill} transform={shape.billTurn || undefined} />
          </g>
        </g>
        {feet && (
          <g className="duck-feet">
            <g className="duck-foot left"><path className="foot-halo" d={DUCK_FOOT_LEFT} /><path className="foot-ink" d={DUCK_FOOT_LEFT} /></g>
            <g className="duck-foot right"><path className="foot-halo" d={DUCK_FOOT_RIGHT} /><path className="foot-ink" d={DUCK_FOOT_RIGHT} /></g>
          </g>
        )}
        <g transform={shape.shape}>
          <g className="duck-figure">
            <path className="duck-body" d={shape.body} />
            <path className="duck-line duck-tuft" d={tuft} />
            <g transform={shape.billTurn || undefined}><path className="duck-bill" d={shape.bill} /></g>
            <Eyes pose={pose} eye={eye} />
            <path className="duck-line duck-wing" d={shape.wing} />
            {extra}
          </g>
        </g>
      </g>
    </svg>
  );
}

export function Wordmark({ size }: { size: number }) {
  return (
    <span className="wordmark" style={{ fontSize: size }}>
      <Duck size={Math.round(size * MARK_TO_TEXT)} />
      <span>DuckDock</span>
    </span>
  );
}
