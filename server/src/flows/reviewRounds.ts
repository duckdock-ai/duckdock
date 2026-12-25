import { z } from 'zod';
import { evidenceOfTask } from '../db.js';
import { readJson } from '../platform/stored.js';
import { EVIDENCE_KIND, VERDICT_KINDS } from '../shapes/evidence.shared.js';
import { recordsEvidence } from './steps.js';
import type { Finding } from './runtools.js';

export const FINDING_STATES = ['open', 'fixed', 'declined'] as const;
export type FindingState = (typeof FINDING_STATES)[number];
export interface RoundFinding extends Finding { state: FindingState }
export interface EarlierAnswer { number: number; state: FindingState }

const SEVERITIES = ['blocker', 'major', 'minor'] as const;
const stored = z.object({ findings: z.array(z.object({ file: z.string(), line: z.number().nullable(), end_line: z.number().nullable().optional(), severity: z.enum(SEVERITIES).catch('major'), text: z.string(), decision: z.string().optional(), state: z.enum(FINDING_STATES).catch('open') })).catch([]) });

export const verdictKindOf = (kind: string): string | undefined => VERDICT_KINDS.find((one) => recordsEvidence(kind, one));

export function earlierFindings(taskId: string, step: string, kind: string = EVIDENCE_KIND.review): RoundFinding[] {
  const last = evidenceOfTask(taskId).find((row) => row.kind === kind && row.step === step);
  return last ? readJson(last.data, stored, { findings: [] }).findings : [];
}

export function nextRound(earlier: RoundFinding[], answers: EarlierAnswer[], fresh: Finding[], passed: boolean): RoundFinding[] {
  const said = new Map(answers.map((one) => [one.number, one.state]));
  const kept = earlier.map((one, i): RoundFinding => ({ ...one, state: said.get(i + 1) ?? (passed && one.state === 'open' ? 'fixed' : one.state) }));
  return [...kept, ...fresh.map((one): RoundFinding => ({ ...one, state: 'open' }))];
}

const linesOf = (one: Finding) => (one.line ? `:${one.line}${one.end_line && one.end_line > one.line ? `-${one.end_line}` : ''}` : '');
const placeOf = (one: Finding) => `${one.decision ? ` breaks [${one.decision}]` : ''}${one.file ? ` \`${one.file}${linesOf(one)}\`` : ''}`;

export function earlierBrief(findings: RoundFinding[]): string {
  if (!findings.length) return '';
  return [
    '## Findings of the earlier review rounds',
    'Each finding has a number and the state it was left in. Check the open ones against the change. In submit_review, give `earlier` as an object from the number of every finding you checked to its new state, like {"1": "fixed"}: fixed when the change now deals with it, declined when it no longer needs fixing (the author gave a reason you accept, or it was wrong), open when it still needs fixing. A fixed or declined finding is settled: do not raise it again as a new finding.',
    ...findings.map((one, i) => `${i + 1}. [${one.state}] ${one.severity}${placeOf(one)} — ${one.text}`),
  ].join('\n');
}
