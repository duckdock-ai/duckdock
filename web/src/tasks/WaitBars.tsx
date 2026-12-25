import { useEffect, useRef, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Markdown } from '@astryxdesign/core/Markdown';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { api, MOVER, moveTaskTo, reportOf, taskRoute, type State, type Task, type TaskEvent } from '../platform/api';
import { MARKDOWN_PARTS } from '../platform/Formula';
import { useT } from '../platform/i18n';
import { moverName } from '../platform/Said';
import { showView } from '../platform/route';
import { lastMoveTo } from './StatusLine';
import { EvidenceLine } from './EvidenceLine';
import type { Act } from './taskActions';
import { ModelTool } from '../platform/ModelTool';

export const lacksModelTool = (task: Task) => (reportOf(task).model_tool?.lacks.length ?? 0) > 0;

const ANSWER_ROWS = 2;
const sentence = (text: string) => `${text.charAt(0).toUpperCase()}${text.slice(1).replace(/\.$/, '')}.`;

interface BarProps { task: Task; busy: boolean; act: Act }

function FoldedLine({ text }: { text: string }) {
  const t = useT();
  const line = useRef<HTMLSpanElement>(null);
  const [open, setOpen] = useState(false);
  const [cut, setCut] = useState(false);
  useEffect(() => {
    const el = line.current;
    if (!el) return undefined;
    const measure = () => setCut(el.scrollWidth > el.clientWidth);
    const watch = new ResizeObserver(measure);
    watch.observe(el);
    return () => watch.disconnect();
  }, [text]);
  return (
    <span className={`folded-line${open ? ' open' : ''}`}>
      <span className="folded-line-text" ref={line}><Text type="supporting" color="secondary">{text}</Text></span>
      {(cut || open) && <button type="button" className="link folded-line-more" aria-expanded={open} onClick={() => setOpen(!open)}>{open ? t.moves.less : t.moves.more}</button>}
    </span>
  );
}

export function QuestionBar({ task, busy, act }: BarProps) {
  const t = useT();
  const [text, setText] = useState('');
  const asked = reportOf(task).held?.text ?? '';
  const send = () => { const said = text.trim(); if (!said) return; act(api(`/tasks/${task.id}/message`, 'POST', { text: said })); setText(''); };
  return (
    <div className="review-bar-box">
      <div className="review-bar wait-bar" role="status">
        <div className="review-bar-text">
          <Text weight="medium">{t.moves.questionTitle}</Text>
          {asked ? <Markdown density="compact" components={MARKDOWN_PARTS}>{asked}</Markdown> : <Text type="supporting" color="secondary">{t.moves.questionHow}</Text>}
          {lacksModelTool(task) && <ModelTool />}
          <EvidenceLine task={task} />
        </div>
      </div>
      <div className="decision-form decision-return">
        <TextArea label={t.moves.answer} isLabelHidden rows={ANSWER_ROWS} value={text} onChange={setText} placeholder={t.moves.answerPlaceholder} />
        <div className="row end"><Button size="sm" variant="primary" label={t.moves.answer} isDisabled={busy || !text.trim()} onClick={send} /></div>
      </div>
    </div>
  );
}

export function HeldBar({ task, state, busy, act }: BarProps & { state: State }) {
  const t = useT();
  const held = reportOf(task).held;
  const asks = !!held?.asks?.length;
  const { agent } = taskRoute(task, state);
  const title = asks ? t.moves.accessTitle : held?.turns ? t.moves.turnsTitle : t.moves.heldTitle;
  return (
    <div className="review-bar wait-bar" role="status">
      <div className="review-bar-text">
        <Text weight="medium">{title}</Text>
        <Text type="supporting" color="secondary">{held?.text || t.task.answerHow}</Text>
        {lacksModelTool(task) && <ModelTool />}
        <EvidenceLine task={task} />
      </div>
      {!asks && (
        <div className="decision-actions">
          {held?.turns && agent ? <Button size="sm" variant="ghost" label={t.moves.raiseLimit} onClick={() => showView('agents', agent.id)} /> : null}
          <Button size="sm" variant="secondary" label={t.moves.toBacklog} isDisabled={busy} onClick={() => act(moveTaskTo(task, 'backlog'))} />
          <Button size="sm" variant="primary" label={t.moves.runAgain} isDisabled={busy} onClick={() => act(moveTaskTo(task, 'ready'))} />
        </div>
      )}
    </div>
  );
}

export function StoppedBar({ task, events, busy, act }: BarProps & { events: TaskEvent[] }) {
  const t = useT();
  const stop = lastMoveTo(events, 'blocked');
  const held = reportOf(task).held;
  const byDock = stop?.by === MOVER.dock;
  const unstarted = byDock && held?.unstarted === true;
  const why = (byDock ? held?.text ?? '' : '') || stop?.why || '';
  const how = unstarted ? t.moves.notStartedHow : t.moves.stoppedHow;
  const time = stop ? new Date(stop.event.ts).toLocaleTimeString(t.time.locale, { hour: '2-digit', minute: '2-digit' }) : '';
  const title = !stop ? t.moves.stoppedNow : unstarted ? t.moves.notStartedTitle(time) : t.moves.stoppedTitle(time, moverName(t, stop.by, stop.behalf));
  return (
    <div className="review-bar wait-bar stopped-bar" role="status">
      <div className="review-bar-text">
        <Text weight="medium">{title}</Text>
        <FoldedLine text={why ? `${sentence(why)} ${how}` : how} />
        {lacksModelTool(task) && <ModelTool />}
      </div>
      <div className="decision-actions">
        <Button size="sm" variant="secondary" label={t.moves.toBacklog} isDisabled={busy} onClick={() => act(moveTaskTo(task, 'backlog'))} />
        <Button size="sm" variant="primary" label={unstarted ? t.mine.startNow : t.task.continueWork} isDisabled={busy} onClick={() => act(moveTaskTo(task, 'ready'))} />
      </div>
    </div>
  );
}
