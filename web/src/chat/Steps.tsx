import { ChatToolCalls, type ChatToolCallItem } from '@astryxdesign/core/Chat';
import { Icon } from '@astryxdesign/core/Icon';
import { Spinner } from '@astryxdesign/core/Spinner';
import { outcomeOf, type StepOutcome } from '../../../server/src/chat/turnParts.shared';
import { stepCallOf, stepTarget } from '../../../server/src/chat/steps.shared';
import type { ChatLine } from '../platform/api';
import { useT } from '../platform/i18n';
import { viewLabels } from '../platform/viewLabels';
import { TaskRefChip } from './LiveRefs';
import { stepSaid, type StepSaid } from '../../../server/src/chat/stepSaid.shared';
import { PictureThumbs } from '../platform/PictureTiles';
import type { ViewedFile } from '../platform/viewers';

type Words = ReturnType<typeof useT>;
type StepState = NonNullable<ChatToolCallItem['status']>;
export interface Step { line: ChatLine; name: string; target: string; outcome: StepOutcome | null; state: StepState }

const stateOf = (outcome: StepOutcome | null, running: boolean): StepState => (outcome ? (outcome.ok ? 'complete' : 'error') : running ? 'running' : 'error');
const inside = (target: string, root: string) => (root && target.startsWith(`${root}/`) ? target.slice(root.length + 1) : target === root ? '.' : target);
const stepsOf = (lines: ChatLine[], running: boolean, root: string): Step[] => lines.map((line) => {
  const call = stepCallOf(line.text);
  const outcome = outcomeOf(line.outcome);
  return { line, name: call.name, target: inside(stepTarget(call.input), root), outcome, state: stateOf(outcome, running) };
});
const MS_IN_SECOND = 1000;
const stepTime = (ms: number, t: Words) => (ms < MS_IN_SECOND ? t.chat.stepMs(ms) : t.chat.stepSeconds((ms / MS_IN_SECOND).toFixed(1)));
const firstLine = (text: string) => text.split('\n').find((one) => one.trim()) ?? '';

function Output({ outcome }: { outcome: StepOutcome }) {
  const t = useT();
  return (
    <pre className="step-output">
      {outcome.output || t.chat.stepEmpty}
      {outcome.cut > 0 && <span className="step-output-cut">{`\n${t.chat.stepCut(outcome.cut)}`}</span>}
    </pre>
  );
}

function callOf(step: Step, t: Words): ChatToolCallItem {
  const { outcome } = step;
  const failed = step.state === 'error';
  return {
    key: String(step.line.id),
    name: step.name,
    status: step.state,
    ...(step.target ? { target: step.target } : {}),
    ...(outcome ? { duration: stepTime(outcome.ms, t), resultDetail: <Output outcome={outcome} /> } : {}),
    ...(failed ? { errorMessage: outcome ? firstLine(outcome.output) || t.chat.stepFailed : t.chat.stepNoResult } : {}),
  };
}

const SECONDS_IN_MINUTE = 60;
export function workedTime(ms: number, t: Words): string {
  const seconds = Math.max(1, Math.round(ms / MS_IN_SECOND));
  return seconds < SECONDS_IN_MINUTE ? t.chat.workedSeconds(seconds) : t.chat.workedMinutes(Math.floor(seconds / SECONDS_IN_MINUTE), seconds % SECONDS_IN_MINUTE);
}

const endOf = (line: ChatLine) => line.ts + (outcomeOf(line.outcome)?.ms ?? 0);
export function workedMs(lines: ChatLine[]): number {
  if (!lines.length) return 0;
  return Math.max(...lines.map(endOf)) - Math.min(...lines.map((line) => line.ts));
}
export const failedSteps = (lines: ChatLine[], running: boolean) => stepsOf(lines, running, '').filter((step) => step.state === 'error').length;
export const runningStep = (lines: ChatLine[], running: boolean) => stepsOf(lines, running, '').find((step) => step.state === 'running');

export function StepSaidLine({ said }: { said: StepSaid }) {
  const t = useT();
  const labels: Record<string, string> = viewLabels(t);
  const view = labels[said.view] ?? said.view;
  return (
    <span className="step-said">
      <span>{t.chat.stepSaid[said.kind](view)}</span>
      {said.task ? <TaskRefChip id={said.task} /> : said.title && <q>{said.title}</q>}
    </span>
  );
}

export const stepPictures = (steps: Step[]): ViewedFile[] => steps.flatMap((step) => (step.outcome?.images ?? []).map((src) => ({ src, path: step.target || step.name })));
export const linePictures = (lines: ChatLine[], root = ''): ViewedFile[] => stepPictures(stepsOf(lines, false, root));

export function StepLine({ step }: { step: Step }) {
  const t = useT();
  const said = step.state === 'error' ? null : stepSaid(step.line.text, step.outcome?.output ?? null);
  const pictures = stepPictures([step]);
  if (!said && pictures.length) return <div className="step-row"><ChatToolCalls className="step-calls" calls={[callOf(step, t)]} /><PictureThumbs files={pictures} /></div>;
  if (!said) return <ChatToolCalls className="step-calls" calls={[callOf(step, t)]} />;
  return (
    <div className="step-said-row">
      <span className={`steps-mark ${step.state === 'running' ? '' : 'ok'}`}>{step.state === 'running' ? <Spinner size="sm" shade="subtle" aria-hidden="true" /> : <Icon icon="success" size="xsm" color="inherit" />}</span>
      <StepSaidLine said={said} />
    </div>
  );
}

export function StepLines({ lines, running = false, root = '' }: { lines: ChatLine[]; running?: boolean; root?: string }) {
  return stepsOf(lines, running, root).map((step) => <StepLine key={step.line.id} step={step} />);
}
