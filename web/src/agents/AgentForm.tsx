import { INTERNET_OFF } from '../../../server/src/agents/internet.shared';
import { MAX_SUBAGENTS } from '../../../server/src/agents/subagents.shared';
import { useModelNames } from '../platform/useModels';
import { effortOf } from '../../../server/src/platform/effort.shared';
import { accountName, agentModelLabel, followedLead } from '../platform/ModelPick';
import { AgentModelFields, EngineRow, EnginesMissing } from './AgentEngine';
import { SaveBar, SettingDisclosure, SettingGroup, SettingLink, SettingRow, type LinkRow } from '../platform/SettingRows';
import { useEffect, useRef, useState, type ReactNode, type RefObject } from 'react';
import { Blob, BlobPicker, LeadRow, lookOf } from './Blob';
import { AgentScore } from './AgentScore';
import { KnowledgeEditor, type Mentions } from '../knowledge/KnowledgeEditor';
import type { EditorHandle } from '../knowledge/typedText';
import { parseSkills, useOfferedSkills } from '../platform/SkillPicker';
import { ask } from '../platform/confirm';
import { Button } from '@astryxdesign/core/Button';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { NumberInput } from '@astryxdesign/core/NumberInput';
import { Selector } from '@astryxdesign/core/Selector';
import { Switch } from '@astryxdesign/core/Switch';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import { api, ASKS_CHANGED, command, LOCAL_PLACE, type Agent, type State } from '../platform/api';
import { PERMISSION_TEMPLATES } from '../../../server/src/shapes/permissionTemplates.shared';
import { placeOptions } from '../projects/ProjectPlace';
import { useT, type Dict } from '../platform/i18n';
import { backMark, ChangeShown, DraftNote, doorMark, draftSavedBy, fieldMark, finishedValues, saveMark, showAllNow, useDraftFill, type Owned } from '../platform/drafts';
import { Crumbs, SettingsFrame, type Crumb } from '../platform/SettingsFrame';
import { More } from '../platform/More';
import { showSection } from '../platform/route';
import { tokensOf, tokensCount } from '../platform/PulseNote';

type Form = Omit<Agent, 'id'>;
const NEW_LOOK = 'new';
const blank: Form = { name: '', about: '', read_only: 0, role: 'coder', runtime: '', model: '', prompt: '', max_turns: 80, connection_id: null, place_id: null, browser: 0, internet: 'open', effort: '', skills: '[]', look: '', subagents: 0 };
const BLANK = 'blank';
const PRESET_BLOB = 28;
const HERO_BLOB = 36;
const TEXT_ROWS = 4;
const PRESETS = [
  { id: 'coder', role: 'coder', browser: 0, read_only: 0 },
  { id: 'reviewer', role: 'reviewer', browser: 0, read_only: 1 },
  { id: 'tester', role: 'tester', browser: 1, read_only: 1 },
  { id: 'writer', role: 'writer', browser: 0, read_only: 0 },
  { id: 'blank', role: 'coder', browser: 0, read_only: 0 },
] as const;

const PARTS = ['identity', 'rules', 'model', 'engine', 'helpers', 'spend', 'skills'] as const;
type Part = (typeof PARTS)[number];
const PART_OF: Partial<Record<keyof Form, Part>> = { look: 'identity', role: 'identity', prompt: 'rules', model: 'model', effort: 'model', connection_id: 'model', runtime: 'engine', place_id: 'engine', subagents: 'helpers', max_turns: 'spend', skills: 'skills' };
const partOfKey = (key: string): Part | undefined => Object.entries(PART_OF).find(([field]) => field === key)?.[1];
const partNamed = (name: string): Part | undefined => PARTS.find((one) => one === name);
const FILL_ORDER = ['name', 'look', 'role', 'about', 'prompt', 'model', 'effort', 'connection_id', 'runtime', 'place_id', 'subagents', 'max_turns', 'read_only', 'internet', 'browser', 'skills'] as const;
const TEXT_KEYS = ['name', 'about', 'role', 'runtime', 'model', 'prompt', 'look'] as const;
const SWITCH_KEYS = ['read_only', 'browser'] as const;
const NUMBER_KEYS = ['max_turns', 'subagents'] as const;
const FORM_KEYS = Object.keys(blank).filter((key): key is keyof Form => key in blank);

function formValue(key: string, value: unknown): Partial<Form> {
  const text = TEXT_KEYS.find((one) => one === key);
  if (text) return typeof value === 'string' ? { [text]: value } : {};
  const flag = SWITCH_KEYS.find((one) => one === key);
  if (flag) return { [flag]: value ? 1 : 0 };
  const count = NUMBER_KEYS.find((one) => one === key);
  if (count) return typeof value === 'number' ? { [count]: value } : {};
  if (key === 'skills') return { skills: typeof value === 'string' ? value : JSON.stringify(Array.isArray(value) ? value : []) };
  if (key === 'internet') return { internet: value === INTERNET_OFF ? INTERNET_OFF : 'open' };
  if (key === 'effort' && typeof value === 'string') return { effort: value };
  return chosenId(key, value);
}

const placeName = (places: State['places'], id: string | null | undefined): string => (id ? places?.find((one) => one.id === id)?.name ?? '' : '');

function chosenId(key: string, value: unknown): Partial<Form> {
  const id = typeof value === 'string' && value ? value : null;
  if (key === 'connection_id') return { connection_id: id };
  if (key === 'place_id') return { place_id: id === LOCAL_PLACE ? null : id };
  return {};
}

export interface AgentPlace { work: LinkRow[]; badge: ReactNode }
interface Props {
  agent: Agent | null;
  draft?: Owned | null;
  mentions?: Mentions;
  state: Pick<State, 'runtimes' | 'connections' | 'service_connections' | 'tool_servers' | 'spend_today' | 'places' | 'lead_place'>;
  place?: AgentPlace;
  onSaved: (agent: Agent) => void; onDeleted?: () => void;
  onGiveTask?: () => void;
  notify: (m: string) => void;
  onAsk?: (text: string) => void;
  inDialog?: boolean;
  onClose?: () => void;
}

interface AgentTemplate { key: string; name: string; about: string }
function ShippedAgents({ onMade, notify }: { onMade: (agent: Agent) => void; notify: (m: string) => void }) {
  const t = useT();
  const [templates, setTemplates] = useState<AgentTemplate[]>([]);
  useEffect(() => { command<AgentTemplate[]>('agent.templates').then(setTemplates).catch((e: Error) => notify(e.message)); }, [notify]);
  const use = (key: string) => { command<Agent>('agent.from_template', { template: key }).then((made) => { notify(t.agents.saved); onMade(made); }).catch((e: Error) => notify(e.message)); };
  if (!templates.length) return null;
  return (
    <section className="agent-templates" aria-label={t.agents.shipped}>
      <Text type="label" color="secondary">{t.agents.shipped}</Text>
      <div className="start-grid">
        {templates.map((one) => (
          <button type="button" key={one.key} className="start-card" onClick={() => use(one.key)}>
            <Blob look={one.key} size={PRESET_BLOB} />
            <b>{one.name}</b>
            <small>{one.about}</small>
          </button>
        ))}
      </div>
    </section>
  );
}

interface StartProps { onAsk?: (text: string) => void; onPick: (start: Partial<Form>) => void; onMade: (agent: Agent) => void; notify: (m: string) => void }
function AgentStart({ onAsk, onPick, onMade, notify }: StartProps) {
  const t = useT();
  const pick = (p: (typeof PRESETS)[number]) => { const text = t.agents.presets[p.id]; onPick({ name: p.id === BLANK ? '' : text.name, about: p.id === BLANK ? '' : text.about, read_only: p.read_only, role: p.role, browser: p.browser, prompt: text.rules, look: p.id === BLANK ? '' : p.id }); };
  return (
    <div className="start-page">
      <header><h2>{t.agents.newTitle}</h2><Text color="secondary">{t.agents.presetIntro}</Text></header>
      {onAsk && (
        <LeadRow name={t.agents.withLead.name} about={t.agents.withLead.about} onClick={() => onAsk(t.agents.withLead.text)} />
      )}
      <div className="start-grid">
        {PRESETS.filter((p) => p.id !== BLANK).map((p) => (
          <button type="button" key={p.id} className="start-card" onClick={() => pick(p)}>
            <Blob look={p.id} size={PRESET_BLOB} />
            <b>{t.agents.presets[p.id].name}</b>
            <small>{t.agents.presets[p.id].about}</small>
          </button>
        ))}
      </div>
      <ShippedAgents onMade={onMade} notify={notify} />
      {PRESETS.filter((p) => p.id === BLANK).map((p) => (
        <button type="button" key={p.id} className="start-row dashed" onClick={() => pick(p)}>
          <span className="grow"><b>{t.agents.presets[p.id].name}</b><small>{t.agents.presets[p.id].about}</small></span>
        </button>
      ))}
    </div>
  );
}

function NewerPrompt({ agent, prompt, onTaken, notify }: { agent: Agent | null; prompt: string; onTaken: (prompt: string) => void; notify: (m: string) => void }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const newer = agent?.newer_prompt;
  if (!agent || !newer) return null;
  const take = () => api(`/agents/${agent.id}/default-prompt`, 'POST').then(() => { onTaken(newer); notify(t.agents.newerTaken); }).catch((e: Error) => notify(e.message));
  return (
    <SettingGroup>
      <SettingRow label={t.agents.newerPrompt} hint={t.agents.newerPromptHint}>
        <Button size="sm" variant="ghost" label={open ? t.agents.hideDifference : t.agents.showDifference} onClick={() => setOpen((was) => !was)} />
        <Button size="sm" variant="secondary" label={t.agents.takeNewer} onClick={() => { void take(); }} />
      </SettingRow>
      {open && <ChangeShown change={{ field: 'prompt', before: prompt, after: newer }} />}
    </SettingGroup>
  );
}

const wordsIn = (text: string) => text.split(/\s+/).filter(Boolean).length;
const partTitle = (t: Dict, part: Part): string => t.agents.parts[part].title;

interface Shared { form: Form; set: <K extends keyof Form>(k: K, v: Form[K]) => void; setForm: (change: (f: Form) => Form) => void; agent: Agent | null; props: Props; typedPrompt: RefObject<EditorHandle | null> }

const ABOVE = 'above';
const READ_ONLY = 'read';
type Access = string;
const accessOf = (form: Form, preset: string): Access => (form.read_only ? READ_ONLY : preset || ABOVE);

function AccessRow({ value, onChange }: { value: Access; onChange: (next: Access) => void }) {
  const t = useT();
  const options = [{ value: ABOVE, label: t.agents.accessAsProject }, ...PERMISSION_TEMPLATES.map((preset) => ({ value: preset, label: t.permissions.templates[preset] ?? preset }))];
  return (
    <SettingRow label={t.agents.access} hint={t.task.accessHints[value] ?? t.agents.accessHint}>
      <div {...fieldMark('read_only')}><Selector label={t.agents.access} isLabelHidden value={value} onChange={(next) => next !== null && onChange(next)} options={options} /></div>
    </SettingRow>
  );
}

function useAgentHome({ form, set, agent, props }: Shared, open: (part: Part) => void) {
  const t = useT();
  const names = useModelNames(form.runtime);
  const { state } = props;
  const effort = effortOf(form.effort);
  const several = state.connections.filter((c) => !form.runtime || c.runtimes.includes(form.runtime)).length > 1;
  const chosen = parseSkills(form.skills);
  const skills = useOfferedSkills(chosen);
  const runtime = state.runtimes.find((r) => r.id === form.runtime);
  const spent = (state.spend_today ?? []).filter((one) => agent && one.agent_name === agent.name).reduce((sum, one) => sum + tokensOf(one), 0);
  const row = (part: Part, value: ReactNode, label = partTitle(t, part)): LinkRow => ({ label, hint: t.agents.parts[part].hint, value, point: doorMark(part), onOpen: () => open(part) });
  const link = (part: Part, value: ReactNode) => <SettingLink key={part} {...row(part, value)} />;
  const lead = followedLead(state.lead_place, form);
  const leadNames = useModelNames('', lead?.connection_id ?? null);
  const model = [agentModelLabel(t, state.lead_place, form, lead ? leadNames : names), effort ? t.chat.efforts[effort] : '', several ? lead?.connection ?? accountName(t, state.connections, form.connection_id) : ''].filter(Boolean).join(' · ');
  return {
    first: [
      <SettingRow key="name" label={t.agents.name} hint={t.agents.nameHint}><div {...fieldMark('name')}><TextInput label={t.agents.name} isLabelHidden value={form.name} onChange={(v) => set('name', v)} placeholder={t.agents.namePlaceholder} /></div></SettingRow>,
      <div key="about" className="set-free" {...fieldMark('about')}><TextArea label={t.agents.parts.when.title} description={t.agents.aboutDescription} value={form.about} rows={TEXT_ROWS} onChange={(v) => set('about', v)} placeholder={t.agents.aboutPlaceholder} /></div>,
      link('model', model),
    ],
    advanced: [
      link('identity', undefined),
      link('rules', agent?.newer_prompt ? t.agents.newerShort : form.prompt.trim() ? t.agents.rulesWords(wordsIn(form.prompt)) : t.agents.notSet),
      link('engine', [runtime ? (runtime.available ? runtime.label : t.agents.notInstalled(runtime.label)) : form.runtime || t.agents.followsModel, placeName(state.places, form.place_id)].filter(Boolean).join(' · ')),
      link('helpers', form.subagents ? t.agents.subagentsValue(form.subagents) : t.agents.off),
      link('spend', [t.agents.turnsValue(form.max_turns), spent ? t.agents.spentToday(tokensCount(t, spent)) : ''].filter(Boolean).join(' · ')),
      link('skills', chosen.length ? t.agents.skillsOn(chosen.length, skills.length) : t.agents.noneChosen),
      <SettingRow key="internet" label={t.agents.internet} hint={t.agents.internetDescription}><div {...fieldMark('internet')}><Switch label={t.agents.internet} isLabelHidden value={form.internet !== INTERNET_OFF} onChange={(on) => set('internet', on ? 'open' : INTERNET_OFF)} /></div></SettingRow>,
      <SettingRow key="browser" label={t.connections.browser} hint={t.connections.browserDescription}><div {...fieldMark('browser')}><Switch label={t.connections.browser} isLabelHidden value={!!form.browser} onChange={(on) => set('browser', on ? 1 : 0)} /></div></SettingRow>,
    ],
  };
}

function AgentHome({ shared, open, access, onAccess }: { shared: Shared; open: (part: Part) => void; access: Access; onAccess: (next: Access) => void }) {
  const t = useT();
  const rows = useAgentHome(shared, open);
  const work = shared.props.place?.work ?? [];
  return (
    <>
      <SettingGroup>{rows.first}<AccessRow value={access} onChange={onAccess} /></SettingGroup>
      <SettingDisclosure title={t.agents.advanced} hint={t.agents.advancedHint}>{rows.advanced}</SettingDisclosure>
      {work.length > 0 && <SettingGroup title={t.agents.groups.where}>{work.map((one) => <SettingLink key={one.label} {...one} />)}</SettingGroup>}
      {shared.agent && <AgentScore agentId={shared.agent.id} />}
    </>
  );
}

function PartBody({ part, shared }: { part: Part; shared: Shared }) {
  const t = useT();
  const { form, set, setForm, agent, props, typedPrompt } = shared;
  const { state } = props;
  const leads: Partial<Record<Part, string>> = { rules: t.agents.rulesDescription, model: t.agents.modelLead, skills: t.skills.agentHint };
  const lead = leads[part];
  const bodies: Record<Part, () => ReactNode> = {
    identity: () => (
      <SettingGroup>
        <SettingRow wide label={t.agents.blob}><div {...fieldMark('look')}><BlobPicker value={form.look} own={agent?.id ?? (form.name || NEW_LOOK)} onChange={(look) => set('look', look)} /></div></SettingRow>
        <SettingRow label={t.agents.role} hint={t.agents.roleDescription}><div {...fieldMark('role')}><TextInput label={t.agents.role} isLabelHidden value={form.role} onChange={(v) => set('role', v)} /></div></SettingRow>
      </SettingGroup>
    ),
    rules: () => (
      <>
        <NewerPrompt agent={agent} prompt={form.prompt} onTaken={(prompt) => set('prompt', prompt)} notify={props.notify} />
        <SettingGroup>
          <div className="set-free agent-rules" {...fieldMark('prompt')}><KnowledgeEditor compact flat mentions={props.mentions} notify={props.notify} value={form.prompt} onChange={(v) => set('prompt', v)} handle={typedPrompt} /></div>
        </SettingGroup>
        <Text type="supporting" color="secondary">{t.agents.rulesGiven}</Text>
      </>
    ),
    model: () => (
      <SettingGroup>
        <div className="agent-fields">
          <AgentModelFields form={form} setForm={setForm} connections={state.connections} lead={state.lead_place} notify={props.notify} />
        </div>
      </SettingGroup>
    ),
    engine: () => (
      <>
      <SettingGroup>
        <EngineRow form={form} setForm={setForm} connections={state.connections} runtimes={state.runtimes} />
        <SettingRow label={t.places.agentPlace} hint={t.places.agentPlaceHint}>
          <div {...fieldMark('place_id')}><Selector label={t.places.agentPlace} isLabelHidden value={form.place_id ?? LOCAL_PLACE} onChange={(v) => setForm((f) => ({ ...f, ...formValue('place_id', v) }))} options={placeOptions(state.places ?? [])} /></div>
        </SettingRow>
      </SettingGroup>
      <EnginesMissing runtimes={state.runtimes} notify={props.notify} />
      </>
    ),
    helpers: () => (
      <SettingGroup>
        <SettingRow label={t.agents.subagents} hint={form.subagents ? t.agents.subagentsOn : t.agents.subagentsOff}><div {...fieldMark('subagents')}><NumberInput label={t.agents.subagents} isLabelHidden value={form.subagents} onChange={(v) => set('subagents', v)} min={0} max={MAX_SUBAGENTS} isIntegerOnly hasNumberSteppers /></div></SettingRow>
      </SettingGroup>
    ),
    spend: () => (
      <SettingGroup>
        <SettingRow label={t.agents.maxTurns} hint={t.agents.maxTurnsDescription}><div {...fieldMark('max_turns')}><NumberInput label={t.agents.maxTurns} isLabelHidden value={form.max_turns} onChange={(v) => set('max_turns', v)} min={1} isIntegerOnly hasNumberSteppers /></div></SettingRow>
      </SettingGroup>
    ),
    skills: () => <SkillSwitches value={parseSkills(form.skills)} onChange={(names) => set('skills', JSON.stringify(names))} />,
  };
  return <>{lead && <div className="set-lead"><Text color="secondary">{lead}</Text></div>}{bodies[part]()}</>;
}

function SkillSwitches({ value, onChange }: { value: string[]; onChange: (names: string[]) => void }) {
  const t = useT();
  const skills = useOfferedSkills(value);
  return (
    <div {...fieldMark('skills')}>
      <SettingGroup>
        {skills.map((skill) => (
          <SettingRow key={skill.name} label={skill.name} hint={skill.description}>
            <Switch label={skill.name} isLabelHidden value={value.includes(skill.name)} onChange={(on) => onChange(on ? [...value, skill.name] : value.filter((name) => name !== skill.name))} />
          </SettingRow>
        ))}
        {!skills.length && <SettingLink label={t.agents.noSkills} hint={t.agents.noSkillsHint} onOpen={() => showSection('skills')} />}
      </SettingGroup>
    </div>
  );
}

function useAgentDraft(draft: Owned | null, setForm: (change: (f: Form) => Form) => void, setPart: (part: Part | null) => void, t: Dict) {
  useDraftFill(draft ? {
    fill: draft.fill, input: draft.item.input, order: FILL_ORDER,
    doors: { of: partOfKey, title: (door) => { const part = partNamed(door); return part ? partTitle(t, part) : door; }, open: (door) => setPart(partNamed(door) ?? null), close: () => setPart(null) },
  } : null, (key, value) => setForm((f) => ({ ...f, ...formValue(key, value) })));
}

interface FrameParts { trail: Crumb[]; title: string; icon?: ReactNode; badge?: ReactNode; actions?: ReactNode; onClose?: () => void; footer?: ReactNode; children: ReactNode }
function DialogFrame({ trail, title, actions, onClose, footer, children }: FrameParts) {
  return (
    <div className="agent-dialog">
      <header className="agent-dialog-head">
        <Crumbs trail={trail} />
        <DialogHeader title={title} onOpenChange={() => onClose?.()} />
        {actions && <div className="row end">{actions}</div>}
      </header>
      {children}
      {footer}
    </div>
  );
}

function useAgentPreset(agent: Agent | null, notify: (m: string) => void): string {
  const [preset, setPreset] = useState('');
  useEffect(() => {
    if (!agent) return undefined;
    const load = () => { command<{ agent: string }>('permission.presets', { agent_id: agent.id }).then((now) => setPreset(now.agent)).catch((e: Error) => notify(e.message)); };
    load();
    window.addEventListener(ASKS_CHANGED, load);
    return () => window.removeEventListener(ASKS_CHANGED, load);
  }, [agent, notify]);
  return preset;
}

export function AgentForm(props: Props) {
  const { agent, draft = null, onSaved, onDeleted, notify, onAsk, place, onGiveTask, inDialog, onClose } = props;
  const t = useT();
  const [form, setFormValue] = useState<Form>(agent ?? blank);
  const [started, setStarted] = useState(!!agent || !!draft);
  const [part, setPart] = useState<Part | null>(null);
  const typedPrompt = useRef<EditorHandle>(null);
  const setForm = setFormValue;
  useAgentDraft(draft, setForm, setPart, t);
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setFormValue((f) => ({ ...f, [k]: v }));
  const preset = useAgentPreset(agent, notify);
  const [access, setAccess] = useState<Access | null>(null);
  const shownAccess = access ?? accessOf(form, preset);
  const dirty = !agent || FORM_KEYS.some((key) => form[key] !== agent[key]) || shownAccess !== accessOf(agent, preset);
  const save = () => {
    const rest = draft ? Object.entries(finishedValues(draft.fill, draft.item.input)).reduce<Partial<Form>>((all, [key, value]) => ({ ...all, ...formValue(key, value) }), {}) : {};
    const sent = { ...form, prompt: typedPrompt.current?.flush() ?? form.prompt, ...rest, read_only: shownAccess === READ_ONLY ? 1 : 0 };
    const wanted = shownAccess === READ_ONLY || shownAccess === ABOVE ? '' : shownAccess;
    if (draft) showAllNow();
    return (agent ? api(`/agents/${agent.id}`, 'PATCH', sent).then(() => ({ ...agent, ...sent })) : api<Agent>('/agents', 'POST', sent))
      .then((saved) => (wanted === preset ? saved : command('permission.template_apply', { agent_id: saved.id, template: wanted }).then(() => saved)))
      .then((saved) => { setAccess(null); notify(t.agents.saved); onSaved(saved); if (draft) draftSavedBy(draft.draft, saved.id).catch((e: Error) => notify(e.message)); }).catch((e: Error) => notify(e.message));
  };
  const remove = async () => { if (agent && await ask(t.agents.removeConfirm(agent.name), t.common.delete)) api(`/agents/${agent.id}`, 'DELETE').then(() => onDeleted?.()).catch((e: Error) => notify(e.message)); };

  if (!started) return <AgentStart onAsk={onAsk} notify={notify} onMade={onSaved} onPick={(start) => { setFormValue({ ...blank, ...start }); setStarted(true); }} />;
  const shared: Shared = { form, set, setForm, agent, props, typedPrompt };
  const name = form.name.trim() || t.agents.newTitle;
  const home = () => setPart(null);
  const trail: Crumb[] = [{ label: t.agents.title }, ...(part ? [{ label: name, open: home, point: backMark() }, { label: partTitle(t, part) }] : [{ label: name }])];
  const canSave = !!form.name.trim();
  const actions = <AgentActions agent={agent} canSave={canSave} onSave={save} onGiveTask={onGiveTask} onRemove={onDeleted ? remove : undefined} />;
  const Frame = inDialog ? DialogFrame : PageFrame;
  return (
    <Frame trail={trail} onClose={onClose} {...(part ? { title: partTitle(t, part) } : { title: name, icon: <Blob look={lookOf({ id: agent?.id ?? NEW_LOOK, look: form.look, role: form.role })} size={HERO_BLOB} />, badge: place?.badge, actions })} footer={agent && <SaveBar dirty={dirty} canSave={canSave} label={t.settings.unsaved} saveLabel={t.common.save} point={saveMark()} onSave={() => { void save(); }} />}>
      {draft && <DraftNote draft={draft.draft} notify={notify} />}
      {part ? <PartBody part={part} shared={shared} /> : <AgentHome shared={shared} open={setPart} access={shownAccess} onAccess={setAccess} />}
    </Frame>
  );
}

function AgentActions({ agent, canSave, onSave, onGiveTask, onRemove }: { agent: Agent | null; canSave: boolean; onSave: () => Promise<void>; onGiveTask?: () => void; onRemove?: () => Promise<void> }) {
  const t = useT();
  if (!agent) return <span {...saveMark()}><Button variant="primary" size="sm" label={t.agents.create} isDisabled={!canSave} onClick={() => { void onSave(); }} /></span>;
  return (
    <span className="agent-actions">
      {onGiveTask && <Button variant="primary" size="sm" label={t.agents.giveTask} onClick={onGiveTask} />}
      {onRemove && <More label={t.agents.moreActions} alignment="end" items={[{ label: t.common.delete, onClick: () => { void onRemove(); } }]} />}
    </span>
  );
}

function PageFrame({ trail, title, icon, badge, actions, footer, children }: FrameParts) {
  return <SettingsFrame trail={trail} title={title} icon={icon} badge={badge} aside={actions} footer={footer}>{children}</SettingsFrame>;
}

export function AgentDialog({ onClose, ...props }: Omit<Props, 'inDialog'> & { onClose: () => void }) {
  return (
    <Dialog isOpen onOpenChange={(open) => !open && onClose()} purpose="form" width={720} maxHeight="90dvh" padding={4}>
      <AgentForm {...props} inDialog onClose={onClose} onSaved={(a) => { props.onSaved(a); onClose(); }} onDeleted={props.onDeleted ? () => { props.onDeleted?.(); onClose(); } : undefined} />
    </Dialog>
  );
}
