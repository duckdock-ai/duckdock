import { useEffect, useState } from 'react';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Text } from '@astryxdesign/core/Text';
import { command, type State, type Trial, type TrialStep, type Outdated } from '../platform/api';
import { useT } from '../platform/i18n';
import { NavIcon, type IconName } from '../platform/icons';
import { Pick } from '../platform/Pick';
import { Resizer } from '../platform/Resizer';
import { outcomeText } from './Flow';
import type { FlowEditor } from './useFlowEditor';

const PANEL_WIDTH = 380;
const PANEL_MIN = 320;
const PANEL_MAX = 600;
const JSON_INDENT = 2;
const SOURCE_ICONS: Record<TrialStep['source'], IconName> = { ran: 'check', pinned: 'pin', off: 'power', held: 'stepHuman', waits: 'history', unpinned: 'pin', broke: 'close' };

export function useTrial(editor: FlowEditor, notify: (m: string) => void) {
  const [shown, setShown] = useState<{ flow: string | null; trial: Trial | null }>({ flow: null, trial: null });
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!editor.id) return;
    const flow = editor.id;
    command<Trial[]>('pipeline.trials', { id: flow, limit: 1 }).then((list) => setShown({ flow, trial: list[0] ?? null })).catch((e: Error) => notify(e.message));
  }, [editor.id, notify]);
  const run = (taskId: string) => {
    if (!editor.id) return;
    const flow = editor.id;
    const drawn = editor.graph();
    setBusy(true);
    command<Trial>('pipeline.trial', { id: flow, task_id: taskId, ...(editor.dirty ? { stages: drawn.stages, edges: drawn.edges } : {}) })
      .then((trial) => setShown({ flow, trial })).catch((e: Error) => notify(e.message)).finally(() => setBusy(false));
  };
  return { trial: shown.flow === editor.id ? shown.trial : null, busy, run };
}
export type TrialRun = ReturnType<typeof useTrial>;

const shownJson = (value: unknown) => (value === null || value === undefined ? '' : typeof value === 'string' ? value : JSON.stringify(value, null, JSON_INDENT));

function Column({ title, head, note, value }: { title: string; head: string; note?: string; value: unknown }) {
  const t = useT();
  const text = shownJson(value);
  return (
    <section className="trial-col">
      <Text type="label" color="secondary">{title}</Text>
      <Text type="supporting" color="secondary">{head}</Text>
      {note && <p className="trial-note">{note}</p>}
      {text ? <pre>{text}</pre> : !note && <Text type="supporting" color="secondary">{t.trial.nothing}</Text>}
    </section>
  );
}

function StepDetail({ trial, step, index, pinned, onPin }: { trial: Trial; step: TrialStep; index: number; pinned: boolean; onPin: () => void }) {
  const t = useT();
  const before = index > 0 ? trial.steps[index - 1] : undefined;
  const head = before && step.from ? t.trial.fromStep(before.name, outcomeText(t, step.on ?? '')) : t.trial.fromStart;
  const input = before ? before.output : { title: trial.task_title };
  return (
    <div className="trial-detail">
      <div className="trial-cols">
        <Column title={t.trial.input} head={head} note={before?.note} value={input} />
        <Column title={t.trial.output} head={step.outcome ? outcomeText(t, step.outcome) : t.trial.sources[step.source]} note={step.note} value={step.output} />
      </div>
      {step.outcome && step.source === 'ran' && <div className="row">{pinned ? <Badge variant="purple" label={t.trial.pinned} /> : <Button size="sm" variant="secondary" label={t.trial.pinThis} icon={<NavIcon name="pin" />} onClick={onPin} />}</div>}
    </div>
  );
}

function StepRow({ step, outdated, open, onToggle }: { step: TrialStep; outdated: Outdated | undefined; open: boolean; onToggle: () => void }) {
  const t = useT();
  return (
    <button type="button" className={`trial-step src-${step.source}${outdated ? ' is-outdated' : ''}`} aria-expanded={open} onClick={onToggle}>
      <span className="trial-icon"><NavIcon name={outdated ? 'history' : SOURCE_ICONS[step.source]} /></span>
      <span className="trial-step-text">
        <b>{step.name}</b>
        <small>{[t.trial.sources[step.source], step.outcome ? outcomeText(t, step.outcome) : ''].filter(Boolean).join(' · ')}</small>
        {outdated && <small className="trial-outdated">{t.canvas.outdated[outdated]}</small>}
      </span>
      <NavIcon name={open ? 'up' : 'down'} />
    </button>
  );
}

interface Props { editor: FlowEditor; state: State; projectId: string | undefined; run: TrialRun; outdated: Record<string, Outdated>; picked: string | null; notify: (m: string) => void; onClose: () => void }
export function TrialPanel({ editor, state, projectId, run, outdated, picked, notify, onClose }: Props) {
  const t = useT();
  const tasks = state.tasks.filter((x) => !x.archived && x.project_id === projectId).sort((a, b) => b.updated - a.updated);
  const [taskId, setTaskId] = useState('');
  const [opened, setOpened] = useState<number | null>(null);
  const chosen = taskId || tasks[0]?.id || '';
  const { trial } = run;
  const pins = editor.saved?.pins ?? {};
  const pin = (step: TrialStep) => { if (editor.id && trial) command('pipeline.pin', { id: editor.id, step: step.step, from: trial.id }).catch((e: Error) => notify(e.message)); };
  const openIndex = opened ?? (picked && trial ? trial.steps.findLastIndex((s) => s.step === picked) : -1);
  const late = Object.keys(outdated).length;
  return (
    <aside className="step-panel trial-panel" aria-label={t.trial.title}>
      <Resizer name="palette" edge="start" initial={PANEL_WIDTH} min={PANEL_MIN} max={PANEL_MAX} />
      <header className="step-panel-head">
        <Text weight="semibold" maxLines={1}>{t.trial.title}</Text>
        <span className="spacer" />
        <button type="button" className="icon-btn" aria-label={t.common.close} title={t.common.close} onClick={onClose}><NavIcon name="close" /></button>
      </header>
      <div className="trial-body">
        <Text type="supporting" color="secondary">{t.trial.about}</Text>
        {tasks.length ? (
          <div className="try-step-row">
            <Pick label={t.trial.task} value={chosen} options={tasks.map((x) => ({ value: x.id, label: x.title }))} onChange={setTaskId} />
            <Button size="sm" variant="primary" label={trial ? t.trial.again : t.trial.run} icon={<NavIcon name="play" />} isLoading={run.busy} onClick={() => { setOpened(null); run.run(chosen); }} />
          </div>
        ) : <Text type="supporting">{t.trial.noTasks}</Text>}
        {editor.dirty && <Text type="supporting" color="secondary">{t.trial.unsaved}</Text>}
        {!trial && <Text type="supporting" color="secondary">{t.trial.none}</Text>}
        {trial && (
          <div className={`try-end ${trial.ended_by === 'done' ? 'ok' : 'bad'}`} role="status">
            <Text weight="semibold" color="inherit">{t.trial.ended[trial.ended_by]}</Text>
            {trial.why && <Text type="supporting" color="inherit">{trial.why}</Text>}
          </div>
        )}
        {late > 0 && <Text type="supporting" className="trial-outdated">{t.trial.outdatedCount(late)}</Text>}
        {trial && (
          <ol className="trial-steps">
            {trial.steps.map((step, i) => (
              <li key={`${i}:${step.step}`}>
                <StepRow step={step} outdated={i === trial.steps.findLastIndex((s) => s.step === step.step) ? outdated[step.step] : undefined} open={openIndex === i} onToggle={() => setOpened(openIndex === i ? -1 : i)} />
                {openIndex === i && <StepDetail trial={trial} step={step} index={i} pinned={pins[step.step]?.from === trial.id} onPin={() => pin(step)} />}
              </li>
            ))}
          </ol>
        )}
      </div>
    </aside>
  );
}
