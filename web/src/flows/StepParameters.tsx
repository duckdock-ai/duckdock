import { useState, type ReactNode } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { DropdownMenu } from '@astryxdesign/core/DropdownMenu';
import { Selector } from '@astryxdesign/core/Selector';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import { byAgent, soloAgent } from '../../../server/src/shapes/performers.shared';
import { stepType, stepTypes, type Agent, type Project, type Stage, type State } from '../platform/api';
import { useT, type Dict } from '../platform/i18n';
import { NavIcon } from '../platform/icons';
import { PluginSlot } from '../platform/slots';
import { ActionPick } from './ActionFields';
import { BranchFlows } from './BranchFlows';
import { BranchPick } from './BranchPick';
import { CallFlowPick, ItemFieldPick } from './CallFlowPick';
import { CommandPick } from './CommandPick';
import { ConditionChecks } from './ConditionChecks';
import { ConnectionPick } from './ConnectionPick';
import { kindText, MAX_MEMBERS, stepIcon, type StageData } from './Flow';
import { STEP_ID_CHARS } from './flowGraph';
import { ModelTool } from './ModelTool';
import { AgentField, AgentSummary } from './StepAgent';
import { canLimit, StepReach } from './StepLimits';
import { reachOf } from './StepResources';
import { DecisionFormField } from './StartFormEditor';
import { SwitchCases } from './SwitchCases';
import { canTry, TryStep } from './TryStep';
import { ParamField } from './ParamField';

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
  pipelines: ({ shared, data, set, state, flowId }) => <BranchFlows label={shared.label} hint={shared.description} data={data} set={set} state={state} current={flowId} />,
  field: ({ shared, data, state, change }) => <ItemFieldPick shared={shared} data={data} state={state} onChange={change} />,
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

interface PerformProps { data: Performed; set: (f: Partial<Performed>) => void; state: State; project?: Project | undefined; flowId: string; onAgent: (which: string) => void }

function Member({ member, change, retype, remove, state, project, flowId, onAgent }: Omit<PerformProps, 'data' | 'set'> & { member: Stage; change: (f: Partial<Stage>) => void; retype: (kind: string) => void; remove: () => void }) {
  const t = useT();
  const kinds = stepTypes().filter((x) => x.together);
  return (
    <div className="step-member">
      <header>
        <NavIcon name={stepIcon(member.kind)} />
        <Text weight="medium" maxLines={1}>{member.name}</Text>
        <span className="spacer" />
        <button type="button" className="icon-btn" aria-label={t.steps.memberRemove(member.name)} title={t.steps.memberRemove(member.name)} onClick={remove}><NavIcon name="close" /></button>
      </header>
      <TextInput label={t.common.name} value={member.name} onChange={(v) => change({ name: v })} />
      <Selector label={t.pipelines.kind} description={kindText(t, member.kind).hint} options={kinds.map((x) => ({ value: x.id, label: kindText(t, x.id).full, icon: <NavIcon name={stepIcon(x.id)} /> }))} value={member.kind} onChange={(v) => v && retype(v)} />
      {soloAgent(stepType(member.kind)) && <AgentField agents={state.agents} value={member.agent_id} onChange={(id) => change({ agent_id: id })} onAgent={onAgent} />}
      <Fields data={member} set={change} state={state} project={project} flowId={flowId} />
    </div>
  );
}

function Members({ members, set, ...rest }: Omit<PerformProps, 'data' | 'set'> & { members: Stage[]; set: (members: Stage[]) => void }) {
  const t = useT();
  const first = stepTypes().find((x) => x.together)?.id;
  const free = (name: string, but?: string) => { for (let n = 1; ; n++) { const tried = n === 1 ? name : `${name} ${n}`; if (!members.some((x) => x.name === tried && x.id !== but)) return tried; } };
  const change = (id: string, f: Partial<Stage>) => set(members.map((x) => (x.id === id ? { ...x, ...f } : x)));
  const untouched = (member: Stage) => { const base = kindText(t, member.kind).name; return member.name === base || (member.name.startsWith(`${base} `) && /^\d+$/.test(member.name.slice(base.length + 1))); };
  const retype = (member: Stage, kind: string) => change(member.id, { kind, agent_id: byAgent(stepType(kind)) ? member.agent_id : '', settings: {}, ...(untouched(member) ? { name: free(kindText(t, kind).name, member.id) } : {}) });
  const add = () => first && set([...members, { id: crypto.randomUUID().slice(0, STEP_ID_CHARS), name: free(kindText(t, first).name), kind: first, agent_id: '' }]);
  return (
    <section className="step-members" aria-label={t.steps.members}>
      <Text type="supporting" color="secondary">{t.steps.membersHint}</Text>
      {members.map((member) => <Member key={member.id} {...rest} member={member} change={(f) => change(member.id, f)} retype={(kind) => retype(member, kind)} remove={() => set(members.filter((x) => x.id !== member.id))} />)}
      {members.length < MAX_MEMBERS && <span className="ndv-add-option"><Button size="sm" variant="secondary" label={t.steps.memberAdd} onClick={add} /></span>}
    </section>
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
      <AgentField agents={state.agents} value={data.agent_id} onChange={(id) => set({ agent_id: id })} onAgent={onAgent} />
      {agent && <AgentSummary agent={agent} onEdit={() => onAgent(agent.id)} />}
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
      {soloAgent(type) && <Section title={words.agentSection}><AgentPart data={data} set={set} state={state} onAgent={onAgent} /></Section>}
      {type?.group && <Section title={t.steps.members}><Members members={data.members ?? []} set={(members) => set({ members })} state={state} project={project} flowId={flowId} onAgent={onAgent} /></Section>}
      {hasFields && (
        <Section title={words.stepSection}>
          <div className="ndv-fields"><Fields data={data} set={set} state={state} project={project} flowId={flowId} /></div>
        </Section>
      )}
      {!hasFields && !type?.group && !soloAgent(type) && <Text type="supporting" color="secondary">{words.noParameters}</Text>}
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
