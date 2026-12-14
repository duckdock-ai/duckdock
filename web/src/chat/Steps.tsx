import { useState } from 'react';
import { ChatToolCalls, type ChatToolCallItem } from '@astryxdesign/core/Chat';
import { Icon } from '@astryxdesign/core/Icon';
import { Spinner } from '@astryxdesign/core/Spinner';
import { outcomeOf, type StepOutcome } from '../../../server/src/chat/turnParts.shared';
import { stepCallOf, stepCounts, stepTarget } from '../../../server/src/chat/steps.shared';
import type { ChatLine } from '../platform/api';
import { useT } from '../platform/i18n';

type Words = ReturnType<typeof useT>;
type StepState = NonNullable<ChatToolCallItem['status']>;
interface Step { line: ChatLine; name: string; target: string; outcome: StepOutcome | null; state: StepState }

const stateOf = (outcome: StepOutcome | null, running: boolean): StepState => (outcome ? (outcome.ok ? 'complete' : 'error') : running ? 'running' : 'error');
const inside = (target: string, root: string) => (root && target.startsWith(`${root}/`) ? target.slice(root.length + 1) : target === root ? '.' : target);
const stepsOf = (lines: ChatLine[], running: boolean, root: string): Step[] => lines.map((line) => {
  const call = stepCallOf(line.text);
  const outcome = outcomeOf(line.outcome);
  return { line, name: call.name, target: inside(stepTarget(call.input), root), outcome, state: stateOf(outcome, running) };
});
const MS_IN_SECOND = 1000;
export const stepTime = (ms: number, t: Words) => (ms < MS_IN_SECOND ? t.chat.stepMs(ms) : t.chat.stepSeconds((ms / MS_IN_SECOND).toFixed(1)));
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

function summaryOf(steps: Step[], t: Words): string {
  const counts = stepCounts(steps.map((step) => step.name));
  const said = [counts.read ? t.chat.stepReads(counts.read) : '', counts.search ? t.chat.stepSearches(counts.search) : '', counts.action ? t.chat.stepActions(counts.action) : ''].filter(Boolean).join(', ');
  return `${counts.action ? t.chat.stepsWorked : t.chat.stepsExplored}: ${said}`;
}

function GroupMark({ steps }: { steps: Step[] }) {
  if (steps.some((step) => step.state === 'running')) return <Spinner size="sm" shade="subtle" aria-hidden="true" />;
  const failed = steps.some((step) => step.state === 'error');
  return <span className={`steps-mark ${failed ? 'failed' : 'ok'}`}><Icon icon={failed ? 'error' : 'success'} size="xsm" color="inherit" /></span>;
}

export function Steps({ lines, running = false, root = '' }: { lines: ChatLine[]; running?: boolean; root?: string }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const steps = stepsOf(lines, running, root);
  const [only] = steps;
  if (steps.length === 1 && only) return <ChatToolCalls className="step-calls" calls={[callOf(only, t)]} />;
  const failed = steps.filter((step) => step.state === 'error').length;
  const ms = steps.reduce((sum, step) => sum + (step.outcome?.ms ?? 0), 0);
  const now = steps.find((step) => step.state === 'running');
  return (
    <div className="steps">
      <button type="button" className="steps-head" aria-expanded={open} onClick={() => setOpen(!open)}>
        <GroupMark steps={steps} />
        <b>{summaryOf(steps, t)}</b>
        {now && <code>{[now.name, now.target].filter(Boolean).join(' ')}</code>}
        {failed > 0 && <span className="steps-failed">{t.chat.stepsFailed(failed)}</span>}
        {!now && ms > 0 && <span className="steps-time">{stepTime(ms, t)}</span>}
        <span className={`steps-fold${open ? ' open' : ''}`} aria-hidden="true"><Icon icon="chevronDown" size="xsm" color="inherit" /></span>
      </button>
      {open && <div className="steps-list">{steps.map((step) => <ChatToolCalls key={step.line.id} className="step-calls" calls={[callOf(step, t)]} />)}</div>}
    </div>
  );
}
