import type { Stage } from '../db.js';
import { PASS } from '../shapes/pipeline.shared.js';
import { stepType } from './steps.js';
import { RESULT, type Ended, type Held } from '../shapes/stepResult.shared.js';

export const REWORK = 'changes';
const REMARK_CHARS = 4000;

export const MEMBER = { stopped: 'stopped', failed: 'failed' } as const;
export type MemberEnd = { kind: typeof MEMBER.stopped } | { kind: typeof MEMBER.failed; text: string } | Held | Ended;
export const memberStopped = (): MemberEnd => ({ kind: MEMBER.stopped });
export const memberFailed = (text: string): MemberEnd => ({ kind: MEMBER.failed, text });
export interface Arrived { stage: Stage; end: MemberEnd }
export const JOINED = { stopped: 'stopped', failed: 'failed', held: 'held', rework: 'rework', passed: 'passed' } as const;
export type Joined =
  | { kind: typeof JOINED.stopped }
  | { kind: typeof JOINED.failed; text: string }
  | { kind: typeof JOINED.held; text: string; question: boolean; hosts: string[]; denials: string[] }
  | { kind: typeof JOINED.rework; remarks: string }
  | { kind: typeof JOINED.passed };

const sendsBack = (stage: Stage, outcome: string) => outcome !== PASS && stepType(stage.kind)?.outcomes.find((o) => o.id === outcome)?.rework === true;
const named = (a: Arrived, text: string) => `${a.stage.name}: ${text}`;
const endsOf = <K extends MemberEnd['kind']>(arrived: Arrived[], kind: K) => arrived.flatMap((a) => (a.end.kind === kind ? [{ stage: a.stage, end: a.end as Extract<MemberEnd, { kind: K }> }] : []));

export function joinOf(arrived: Arrived[]): Joined {
  if (endsOf(arrived, MEMBER.stopped).length) return { kind: JOINED.stopped };
  const failed = endsOf(arrived, MEMBER.failed).map(({ stage, end }) => named({ stage, end }, end.text));
  if (failed.length) return { kind: JOINED.failed, text: failed.join('\n') };
  const held = endsOf(arrived, RESULT.holds);
  if (held.length) return { kind: JOINED.held, text: held.map(({ stage, end }) => named({ stage, end }, end.text)).join('\n\n'), question: held.some(({ end }) => end.question === true), hosts: [...new Set(held.flatMap(({ end }) => end.hosts ?? []))], denials: held.flatMap(({ end }) => end.denials ?? []) };
  const done = endsOf(arrived, RESULT.ends);
  const back = done.filter(({ stage, end }) => sendsBack(stage, end.outcome));
  if (!back.length && done.every(({ end }) => end.outcome === PASS)) return { kind: JOINED.passed };
  const remarks = back.map(({ stage, end }, i) => `${i + 1}. ${stage.name} — ${end.outcome}\n${(end.input ?? end.note ?? '').slice(0, REMARK_CHARS)}`).join('\n\n');
  return { kind: JOINED.rework, remarks };
}

type Recorded = { status: 'stopped' | 'failed' | 'held' | 'done'; outcome: string | null; note: string; output?: unknown };
export function recordOf(end: MemberEnd): Recorded {
  switch (end.kind) {
    case MEMBER.stopped: return { status: 'stopped', outcome: null, note: '' };
    case MEMBER.failed: return { status: 'failed', outcome: null, note: end.text };
    case RESULT.holds: return { status: 'held', outcome: null, note: end.text };
    case RESULT.ends: return { status: 'done', outcome: end.outcome, note: end.note ?? '', output: end.output };
    default: { const never: never = end; return never; }
  }
}

export function gate(limit: number) {
  let free = Math.max(1, limit);
  const waiting: (() => void)[] = [];
  return async <T>(work: () => Promise<T>): Promise<T> => {
    if (free > 0) free--; else await new Promise<void>((resolve) => { waiting.push(resolve); });
    try { return await work(); } finally {
      const next = waiting.shift();
      if (next) next(); else free++;
    }
  };
}
