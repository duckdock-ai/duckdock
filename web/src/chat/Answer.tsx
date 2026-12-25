import { useState } from 'react';
import { Icon } from '@astryxdesign/core/Icon';
import { settledMarkdown } from '../../../server/src/chat/markdownStream.shared';
import type { DraftPart } from '../../../server/src/chat/turnParts.shared';
import type { ChatLine } from '../platform/api';
import { chatLineId } from '../platform/chatPlace';
import { useT } from '../platform/i18n';
import { AgentText } from './Feed';
import { failedSteps, linePictures, runningStep, StepLines, workedMs, workedTime } from './Steps';
import { PictureThumbs } from '../platform/PictureTiles';
import { Spinner } from '@astryxdesign/core/Spinner';
import { keyOf, shownOf, type PartOf, type WorkGroup } from './worked';
import { PlanList } from '../platform/PlanList';
import { ActionCard } from './ActionCard';
import { ProposalCard } from './ProposalCard';
import { stepNowSaid } from './stepWords';

export type AnswerPart = PartOf<ChatLine>;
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
  if (part.kind === 'steps') return <StepLines lines={part.lines} running={running} root={root} />;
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

const linesOf = (parts: AnswerPart[]) => parts.flatMap((part) => (part.kind === 'steps' ? part.lines : [part.line]));
const toolLinesOf = (parts: AnswerPart[]) => parts.flatMap((part) => (part.kind === 'steps' ? part.lines : []));


function WorkedHead({ parts, going, live }: { parts: AnswerPart[]; going: boolean; live: boolean }) {
  const t = useT();
  const tools = toolLinesOf(parts);
  const failed = failedSteps(tools, live);
  const now = going ? runningStep(tools, true) : undefined;
  return (
    <>
      {going && <Spinner size="sm" shade="subtle" aria-hidden="true" />}
      <b>{going ? t.chat.workingNow : t.chat.worked(workedTime(workedMs(linesOf(parts)), t))}</b>
      {now && <span className="steps-now">{stepNowSaid(t, now)}</span>}
      {failed > 0 && <span className="steps-failed">{t.chat.stepsFailed(failed)}</span>}
    </>
  );
}

function Worked({ group, going, ...shown }: PartsShown & { group: WorkGroup<ChatLine>; going: boolean }) {
  const [open, setOpen] = useState(false);
  const pictures = linePictures(toolLinesOf(group.parts), shown.root);
  return (
    <>
      {group.parts.length > 0 && (
        <div className="steps worked">
          <div className="steps-head-row">
            <button type="button" className="steps-head" aria-expanded={open} onClick={() => setOpen(!open)}>
              <WorkedHead parts={group.parts} going={going} live={shown.running} />
              <span className={`steps-fold${open ? ' open' : ''}`} aria-hidden="true"><Icon icon="chevronRight" size="xsm" color="inherit" /></span>
            </button>
            {!open && <PictureThumbs files={pictures} />}
          </div>
          {open && <div className="steps-list">{group.parts.map((part) => <Part key={keyOf(part)} part={part} {...shown} />)}</div>}
        </div>
      )}
      {group.cards.map((part) => <Part key={keyOf(part)} part={part} {...shown} />)}
    </>
  );
}

export function AnswerParts({ parts, ...shown }: PartsShown & { parts: AnswerPart[] }) {
  const groups = shownOf(parts);
  return groups.map((one, i) => (one.kind === 'work'
    ? <Worked key={one.key} group={one} going={shown.running && i === groups.length - 1} {...shown} />
    : <Part key={keyOf(one.part)} part={one.part} {...shown} />));
}
