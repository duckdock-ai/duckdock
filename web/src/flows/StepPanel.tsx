import { useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Selector } from '@astryxdesign/core/Selector';
import { Switch } from '@astryxdesign/core/Switch';
import { Tab, TabList } from '@astryxdesign/core/TabList';
import { canTurnOff } from '../../../server/src/shapes/performers.shared';
import { MAX_STEP_NAME_CHARS, MAX_STEP_NOTE_CHARS } from '../../../server/src/shapes/pipeline.shared';
import { STEP_SECTIONS } from '../../../server/src/shapes/steps.shared';
import { describedAction, stepType, stepTypes, type Project, type State } from '../platform/api';
import { useT, type Dict } from '../platform/i18n';
import { NavIcon } from '../platform/icons';
import { schemaOf } from '../platform/props';
import { Resizer } from '../platform/Resizer';
import { fieldsOf } from '../platform/SchemaForm';
import { wordsIn } from '../../../server/src/services/services.shared';
import { serviceOf } from './ActionFields';
import { kindText, stepIcon, type StageData, type StageNode } from './Flow';
import { earlierThan, stageIn } from './flowGraph';
import { formOf } from './StartFormEditor';
import { SampleTaskProvider } from './ParamField';
import { StepParameters } from './StepParameters';
import { StepInput, StepOutput, ValuesTray } from './StepRoutes';
import { StepSettings } from './StepSettings';
import { StepPin } from './StepPin';
import { EarlierStepsProvider, TaskFieldsProvider, type EarlierStep } from './StepValues';
import type { FlowEditor } from './useFlowEditor';

const LINE_BREAKS = /\n/g;
const PANEL_WIDTH = 380;
const PANEL_MIN = 320;
const PANEL_MAX = 600;
const TABS = ['parameters', 'settings'] as const;
type TabId = (typeof TABS)[number];

interface Props { step: StageNode; editor: FlowEditor; state: State; project?: Project; onAgent: (which: string) => void; notify: (m: string) => void }
type SetStep = (f: Partial<StageData>) => void;

function earlierStep(t: Dict, data: StageData, state: State): EarlierStep {
  const action = describedAction(serviceOf(data, state), data.settings?.action);
  const asked = fieldsOf(formOf(data.settings?.output ?? ''), t.lang).map((field) => ({ path: `data.${field.id}`, label: field.title }));
  return { name: data.name, outputs: [...(action?.outputs ?? []).map((output) => ({ path: output.path, label: wordsIn(output.words, t.lang) })), ...asked] };
}

function TypePick({ data, set }: { data: StageData; set: SetStep }) {
  const t = useT();
  const options = STEP_SECTIONS.filter((section) => stepTypes().some((x) => x.section === section)).map((section) => ({
    type: 'section' as const, title: t.canvas.sections[section].label,
    options: stepTypes().filter((x) => x.section === section).map((x) => ({ value: x.id, label: kindText(t, x.id).label, description: kindText(t, x.id).hint, icon: <NavIcon name={stepIcon(x.id)} /> })),
  }));
  return <Selector size="sm" variant="ghost" label={t.flow.ndv.typeLabel} isLabelHidden hasSearch options={options} value={data.kind} onChange={(v) => v && set({ kind: v })} />;
}

function Head({ step, editor, set, expanded, onExpand }: Pick<Props, 'step' | 'editor'> & { set: SetStep; expanded: boolean; onExpand: () => void }) {
  const t = useT();
  const words = t.flow.ndv;
  const { data } = step;
  const policy = data.policy ?? {};
  const turnable = canTurnOff(stepType(data.kind));
  return (
    <header className="ndv-head">
      <span className={`ndv-icon by-${stepType(data.kind)?.performer ?? 'agent'}`}><NavIcon name={stepIcon(data.kind)} /></span>
      <span className="ndv-titles">
        <textarea className="ndv-name" rows={1} maxLength={MAX_STEP_NAME_CHARS} title={data.name} aria-label={t.common.name} placeholder={words.namePlaceholder} value={data.name} onChange={(e) => set({ name: e.target.value.replace(LINE_BREAKS, ' ') })} onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); } }} />
        <span className="ndv-sub"><TypePick data={data} set={set} /></span>
      </span>
      <span className="ndv-actions">
        {turnable && <Switch size="sm" label={policy.off ? words.off : words.on} labelPosition="start" value={policy.off !== true} onChange={(on) => set({ policy: { ...policy, off: on ? undefined : true } })} />}
        <button type="button" className="icon-btn" aria-label={expanded ? words.collapse : words.expand} title={expanded ? words.collapse : words.expand} onClick={onExpand}><NavIcon name={expanded ? 'collapse' : 'expand'} /></button>
        <button type="button" className="icon-btn" aria-label={t.common.close} title={t.common.close} onClick={() => editor.select(null)}><NavIcon name="close" /></button>
      </span>
      <span className="ndv-note-row">
        <input className="ndv-note" aria-label={t.steps.note} title={data.note} placeholder={words.notePlaceholder} maxLength={MAX_STEP_NOTE_CHARS} value={data.note ?? ''} onChange={(e) => set({ note: e.target.value || undefined, ...(e.target.value ? {} : { note_shown: undefined }) })} onBlur={(e) => { e.currentTarget.scrollLeft = 0; }} />
        {data.note && <Switch size="sm" label={words.noteOnCanvas} labelPosition="start" value={data.note_shown === true} onChange={(on) => set({ note_shown: on || undefined })} />}
      </span>
    </header>
  );
}

export function StepPanel(props: Props) {
  const t = useT();
  const { step, editor, state, project, onAgent, notify } = props;
  const [tab, setTab] = useState<TabId>('parameters');
  const [expanded, setExpanded] = useState(false);
  const set: SetStep = (f) => editor.patch(step.id, f);
  const earlier = earlierThan(editor.edges, step.id).flatMap((id) => { const before = stageIn(editor.nodes, id); return before ? [earlierStep(t, before.data, state)] : []; });
  const taskFields = { inputs: fieldsOf(editor.saved?.inputs ?? null, t.lang).map((field) => ({ id: field.id, label: field.title })), props: schemaOf(project).map((prop) => ({ id: prop.id, label: prop.name })), evidence: (state.evidence_kinds ?? []).filter((kind) => !kind.off).map((kind) => ({ id: kind.key, label: t.task.evidenceKinds[kind.key] ?? (kind.name || kind.key) })) };
  const words = t.flow.ndv;
  const sample = state.tasks.filter((x) => x.project_id === project?.id && !x.archived).sort((a, b) => b.updated - a.updated)[0];
  return (
    <EarlierStepsProvider value={earlier}>
    <TaskFieldsProvider value={taskFields}>
    <SampleTaskProvider value={sample}>
    {expanded && <button type="button" className="ndv-backdrop" aria-label={words.collapse} onClick={() => setExpanded(false)} />}
    <aside className={`step-panel ndv${expanded ? ' expanded' : ''}${step.data.policy?.off ? ' is-off' : ''}`} aria-label={step.data.name}>
      {!expanded && <Resizer name="palette" edge="start" initial={PANEL_WIDTH} min={PANEL_MIN} max={PANEL_MAX} />}
      <Head step={step} editor={editor} set={set} expanded={expanded} onExpand={() => setExpanded(!expanded)} />
      <div className="ndv-cols">
        {expanded && <div className="ndv-side"><StepInput step={step} editor={editor} full /></div>}
        <div className="ndv-main">
          <TabList role="tablist" value={tab} onChange={(v) => setTab(TABS.find((x) => x === v) ?? 'parameters')} hasDivider size="sm">
            <Tab value="parameters" label={words.parameters} />
            <Tab value="settings" label={words.settings} />
          </TabList>
          <div className="ndv-body" key={tab}>
            {tab === 'parameters'
              ? (
                <>
                  <StepParameters data={step.data} set={set} state={state} project={project} flowId={editor.id ?? ''} onAgent={onAgent} />
                  {!expanded && <StepInput step={step} editor={editor} full={false} />}
                  {!expanded && <StepOutput step={step} editor={editor} />}
                  {!expanded && <StepPin step={step} editor={editor} notify={notify} />}
                </>
              )
              : <StepSettings data={step.data} project={project} set={set} />}
          </div>
          {!expanded && tab === 'parameters' && <ValuesTray />}
        </div>
        {expanded && <div className="ndv-side"><StepOutput step={step} editor={editor} /><StepPin step={step} editor={editor} notify={notify} /></div>}
      </div>
      <footer className="step-panel-foot">
        <Button variant="ghost" size="sm" label={t.pipelines.menuDuplicate} onClick={() => editor.duplicate(step)} />
        <span className="spacer" />
        <Button variant="ghost" size="sm" label={t.pipelines.deleteStage} onClick={() => editor.remove(step.id)} />
      </footer>
    </aside>
    </SampleTaskProvider>
    </TaskFieldsProvider>
    </EarlierStepsProvider>
  );
}
