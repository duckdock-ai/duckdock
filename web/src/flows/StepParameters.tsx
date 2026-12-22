import { useState, type ReactNode } from 'react';
import { DropdownMenu } from '@astryxdesign/core/DropdownMenu';
import { Selector } from '@astryxdesign/core/Selector';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import { byAgent } from '../../../server/src/shapes/performers.shared';
import { STEP } from '../../../server/src/shapes/steps.shared';
import { stepType, type Agent, type Project, type State } from '../platform/api';
import { useT, type Dict } from '../platform/i18n';
import { NavIcon } from '../platform/icons';
import { PluginSlot } from '../platform/slots';
import { ActionPick } from './ActionFields';
import { BranchPick } from './BranchPick';
import { CallFlowPick, ItemFieldPick } from './CallFlowPick';
import { CommandPick } from './CommandPick';
import { ConditionChecks } from './ConditionChecks';
import { ConnectionPick } from './ConnectionPick';
import { type StageData } from './Flow';
import { ModelTool } from '../platform/ModelTool';
import { AgentField, AgentSummary } from './StepAgent';
import { canLimit, StepReach } from './StepLimits';
import { reachOf } from './StepResources';
import { DecisionFormField } from './StartFormEditor';
import { SwitchCases } from './SwitchCases';
import { canTry, TryStep } from './TryStep';
import { ParamField } from './ParamField';
import { DeciderPick } from './DeciderPick';

const METHODS = ['GET', 'POST', 'PUT', 'PATCH', 'DELETE'] as const;
const BODY_ROWS = 4;
const MODEL = 'model';

type Performed = Pick<StageData, 'kind' | 'agent_id' | 'skills' | 'settings'>;
type Field = NonNullable<ReturnType<typeof stepType>>['settings'][number];
type Shared = { label: string; description: string | undefined; value: string; isRequired?: boolean };
interface FieldCtx { shared: Shared; data: Performed; set: (f: Partial<Performed>) => void; state: State; project?: Project | undefined; change: (v: string | null | undefined) => void; flowId: string }

const OWN_PICKS: Partial<Record<NonNullable<Field['pick']>, (ctx: FieldCtx) => ReactNode>> = {
  action: ({ shared, data, set, state }) => <ActionPick shared={shared} data={data} set={set} state={state} />,
  command: ({ shared, data, set, state, project }) => <CommandPick shared={shared} data={data} set={set} state={state} project={project} />,
  service: ({ shared, data, set, state }) => <ConnectionPick shared={shared} data={data} set={set} state={state} />,
  form: ({ shared, project, change }) => <DecisionFormField label={shared.label} about={shared.description} value={shared.value} projectId={project?.id ?? ''} onChange={change} />,
  pipeline: ({ shared, data, set, state, flowId }) => <CallFlowPick shared={shared} data={data} set={set} state={state} current={flowId} />,
  field: ({ shared, data, state, change }) => <ItemFieldPick shared={shared} data={data} state={state} onChange={change} />,
  decider: ({ shared, change }) => <DeciderPick shared={shared} onChange={change} />,
  checks: ({ shared, change }) => <ConditionChecks label={shared.label} hint={shared.description} value={shared.value} onChange={change} />,
  cases: ({ shared, change }) => <SwitchCases label={shared.label} hint={shared.description} value={shared.value} onChange={change} />,
};

function pickedInput(t: Dict, field: Field, ctx: FieldCtx): ReactNode {
  const { shared, change, project } = ctx;
  if (field.pick === 'branch' && project) return <BranchPick shared={shared} project={project} onChange={change} />;
  if (field.choices) return <Selector {...shared} value={shared.value || field.fallback} options={field.choices.map((value) => ({ value, label: t.steps.choices[field.id]?.[value] ?? value }))} onChange={change} />;
  return null;
}

const fieldWords = (t: Dict, field: Field) => t.steps.settings[field.id] ?? field.words;
const fieldLabel = (t: Dict, field: Field) => fieldWords(t, field)?.label ?? field.id;

interface FieldProps { field: Field; data: Performed; set: (f: Partial<Performed>) => void; state: State; project?: Project | undefined; flowId: string }

function FieldInput({ field, data, set, state, project, flowId }: FieldProps) {
  const t = useT();
  const words = fieldWords(t, field);
  const shared: Shared = { label: words?.label ?? field.id, description: words?.hint, value: data.settings?.[field.id] ?? '', ...(field.required ? { isRequired: true } : {}) };
  const change = (v: string | null | undefined) => set({ settings: { ...data.settings, [field.id]: v ?? '' } });
  const ctx: FieldCtx = { shared, data, set, state, project, change, flowId };
  const own = field.pick ? OWN_PICKS[field.pick] : undefined;
  if (own) return own(ctx);
  const picked = pickedInput(t, field, ctx);
  if (picked) return picked;
  if (field.pick === 'method') return <Selector {...shared} value={shared.value || undefined} placeholder={words?.example} options={METHODS.map((value) => ({ value, label: value }))} onChange={change} />;
  const typed = field.long ? <TextArea {...shared} rows={BODY_ROWS} placeholder={field.fallback ?? words?.example} onChange={change} /> : <TextInput {...shared} placeholder={field.fallback ?? words?.example} onChange={change} />;
  if (!field.values) return typed;
  const fixed = ({ value, onChange }: { value: string; onChange: (value: string) => void }) => (field.long
    ? <TextArea label={shared.label} isLabelHidden rows={BODY_ROWS} placeholder={words?.example} value={value} onChange={onChange} />
    : <TextInput label={shared.label} isLabelHidden placeholder={words?.example} value={value} onChange={onChange} />);
  return <ParamField label={shared.label} hint={shared.description} required={field.required} value={shared.value} onChange={change} long={field.long} placeholder={words?.example} fixed={fixed} />;
}

const optional = (field: Field, index: number) => index > 0 && !field.required && !field.pick && !field.choices;

function Fields({ data, set, state, project, flowId }: Omit<FieldProps, 'field'>) {
  const t = useT();
  const [added, setAdded] = useState<string[]>([]);
  const fields = stepType(data.kind)?.settings ?? [];
  const shown = fields.filter((field, i) => !optional(field, i) || !!data.settings?.[field.id] || added.includes(field.id));
  const left = fields.filter((field) => !shown.includes(field));
  const drop = (field: Field) => { setAdded(added.filter((id) => id !== field.id)); const rest = { ...data.settings }; delete rest[field.id]; set({ settings: rest }); };
  return (
    <>
      {shown.map((field) => (
        optional(field, fields.indexOf(field))
          ? (
            <div key={field.id} className="ndv-option">
              <FieldInput field={field} data={data} set={set} state={state} project={project} flowId={flowId} />
              <button type="button" className="icon-btn ndv-option-drop" aria-label={t.flow.ndv.removeOption(fieldLabel(t, field))} title={t.flow.ndv.removeOption(fieldLabel(t, field))} onClick={() => drop(field)}><NavIcon name="close" /></button>
            </div>
          )
          : <FieldInput key={field.id} field={field} data={data} set={set} state={state} project={project} flowId={flowId} />
      ))}
      {left.length > 0 && (
        <span className="ndv-add-option">
          <DropdownMenu button={{ label: t.flow.ndv.addOption, variant: 'secondary', size: 'sm', icon: <NavIcon name="plus" /> }} items={left.map((field) => ({ label: fieldLabel(t, field), description: fieldWords(t, field)?.hint, onClick: () => setAdded([...added, field.id]) }))} />
        </span>
      )}
    </>
  );
}

interface Props { data: StageData; set: (f: Partial<StageData>) => void; state: State; project?: Project | undefined; flowId: string; onAgent: (which: string) => void }

function Section({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return (
    <section className="ndv-section">
      <h3 className="ndv-section-title">{title}</h3>
      {hint && <Text type="supporting" color="secondary">{hint}</Text>}
      {children}
    </section>
  );
}

function AgentPart({ data, set, state, onAgent }: Pick<Props, 'data' | 'set' | 'state' | 'onAgent'>) {
  const agent: Agent | undefined = state.agents.find((a) => a.id === data.agent_id);
  return (
    <div className="ndv-fields">
      <AgentField agents={state.agents} runtimes={state.runtimes} value={data.agent_id} byTask={data.kind === STEP.work} onChange={(id) => set({ agent_id: id })} onAgent={onAgent} />
      {agent && <AgentSummary agent={agent} runtimes={state.runtimes} onEdit={() => onAgent(agent.id)} />}
    </div>
  );
}

export function StepParameters({ data, set, state, project, flowId, onAgent }: Props) {
  const t = useT();
  const type = stepType(data.kind);
  const agent = state.agents.find((a) => a.id === data.agent_id);
  const words = t.flow.ndv;
  const hasFields = (type?.settings.length ?? 0) > 0;
  return (
    <>
      {byAgent(type) && <Section title={words.agentSection}><AgentPart data={data} set={set} state={state} onAgent={onAgent} /></Section>}
      {hasFields && (
        <Section title={words.stepSection}>
          <div className="ndv-fields"><Fields data={data} set={set} state={state} project={project} flowId={flowId} /></div>
        </Section>
      )}
      {!hasFields && !byAgent(type) && <Text type="supporting" color="secondary">{words.noParameters}</Text>}
      <PluginSlot name={`step:${data.kind}`} props={{ step: data, set }} />
      {data.kind === MODEL && <ModelTool />}
      {canTry(data.kind) && <TryStep data={data} state={state} projectId={project?.id} />}
      {canLimit(data.kind) && agent && (
        <Section title={t.flow.reach.title} hint={words.reachHint}>
          <StepReach step={data} agent={agent} reach={reachOf(state, project)} set={set} />
        </Section>
      )}
    </>
  );
}
