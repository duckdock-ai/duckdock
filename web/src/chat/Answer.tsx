import { useState } from 'react';
import { Icon } from '@astryxdesign/core/Icon';
import { settledMarkdown } from '../../../server/src/chat/markdownStream.shared';
import type { DraftPart } from '../../../server/src/chat/turnParts.shared';
import type { ChatLine } from '../platform/api';
import { chatLineId } from '../platform/chatPlace';
import { useT } from '../platform/i18n';
import { AgentText } from './Feed';
import { Steps } from './Steps';
import { PlanList } from '../platform/PlanList';
import { ActionCard } from './ActionCard';
import { ProposalCard } from './ProposalCard';

export type AnswerPart = { kind: 'text' | 'thinking' | 'plan' | 'action' | 'proposal'; line: ChatLine } | { kind: 'steps'; id: number; lines: ChatLine[] };
const THINKING_PREVIEW_LINES = 3;

function Thinking({ text, live = false }: { text: string; live?: boolean }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const shown = open ? text : live ? text.trimEnd().split('\n').slice(-THINKING_PREVIEW_LINES).join('\n') : '';
  return (
    <div className={`thinking${live ? ' live' : ''}`}>
      <button type="button" className="thinking-head" aria-expanded={open} onClick={() => setOpen(!open)}>
        <span>{live ? t.chat.thinkingNow : t.chat.thought}</span>
        <span className={`steps-fold${open ? ' open' : ''}`} aria-hidden="true"><Icon icon="chevronDown" size="xsm" color="inherit" /></span>
      </button>
      {shown && <p className="thinking-text">{shown}</p>}
    </div>
  );
}

interface PartsShown { running: boolean; past: boolean; root: string }
function Part({ part, running, past, root }: PartsShown & { part: AnswerPart }) {
  if (part.kind === 'steps') return <Steps lines={part.lines} running={running} root={root} />;
  if (part.kind === 'plan') return <PlanList text={part.line.text} />;
  if (part.kind === 'action') return <ActionCard line={part.line} />;
  if (part.kind === 'proposal') return <ProposalCard line={part.line} />;
  if (part.kind === 'thinking') return <Thinking text={part.line.text} />;
  return <div id={chatLineId(part.line.id)} className="answer-text"><AgentText text={part.line.text} past={past} /></div>;
}

export function LivePart({ part }: { part: DraftPart }) {
  if (part.kind === 'thinking') return <Thinking text={part.text} live />;
  return <div className="answer-text"><AgentText text={settledMarkdown(part.text)} /></div>;
}

export function AnswerParts({ parts, ...shown }: PartsShown & { parts: AnswerPart[] }) {
  return parts.map((part) => <Part key={part.kind === 'steps' ? `steps:${part.id}` : `${part.kind}:${part.line.id}`} part={part} {...shown} />);
}
