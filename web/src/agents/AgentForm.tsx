import { INTERNET_OFF } from '../../../server/src/agents/internet.shared';
import { useModelNames } from '../platform/useModels';
import { effortOf } from '../../../server/src/platform/effort.shared';
import { accountName, ModelPickDialog, ModelValue } from '../platform/ModelPick';
import { SettingGroup, SettingRow } from '../platform/SettingRows';
import { useState, type ReactNode } from 'react';
import { Blob, BlobPicker, LeadRow } from './Blob';
import { KnowledgeEditor, type Mentions } from '../knowledge/KnowledgeEditor';
import { SkillPicker, parseSkills } from '../platform/SkillPicker';
import { ask } from '../platform/confirm';
import { Button } from '@astryxdesign/core/Button';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { NumberInput } from '@astryxdesign/core/NumberInput';
import { Selector } from '@astryxdesign/core/Selector';
import { Switch } from '@astryxdesign/core/Switch';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { api, type Agent, type Connection, type Runtime } from '../platform/api';
import { useT } from '../platform/i18n';

type Form = Omit<Agent, 'id'>;
const NEW_LOOK = 'new';
function AgentLook({ look, agent, name, onChange }: { look: string; agent: Agent | null; name: string; onChange: (look: string) => void }) {
  const t = useT();
  return (
    <div className="agent-look">
      <Text type="label">{t.agents.blob}</Text>
      <BlobPicker value={look} own={agent?.id ?? (name || NEW_LOOK)} onChange={onChange} />
    </div>
  );
}
const blank: Form = { name: '', about: '', read_only: 0, role: 'coder', runtime: 'claude-code', model: '', prompt: '', max_turns: 80, connection_id: null, browser: 0, internet: 'open', effort: '', skills: '[]', look: '' };
const BLANK = 'blank';
const PRESET_BLOB = 28;
const PRESETS = [
  { id: 'coder', role: 'coder', browser: 0, read_only: 0 },
  { id: 'reviewer', role: 'reviewer', browser: 0, read_only: 1 },
  { id: 'tester', role: 'tester', browser: 1, read_only: 1 },
  { id: 'writer', role: 'writer', browser: 0, read_only: 0 },
  { id: 'blank', role: 'coder', browser: 0, read_only: 0 },
] as const;

interface Props {
  agent: Agent | null;
  mentions?: Mentions;
  runtimes: Runtime[]; connections: Connection[];
  onSaved: (agent: Agent) => void; onDeleted?: () => void;
  notify: (m: string) => void;
  page?: ReactNode;
  onAsk?: (text: string) => void;
}

function AgentStart({ onAsk, onPick }: { onAsk?: (text: string) => void; onPick: (start: Partial<Form>) => void }) {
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
      {PRESETS.filter((p) => p.id === BLANK).map((p) => (
        <button type="button" key={p.id} className="start-row dashed" onClick={() => pick(p)}>
          <span className="grow"><b>{t.agents.presets[p.id].name}</b><small>{t.agents.presets[p.id].about}</small></span>
        </button>
      ))}
    </div>
  );
}

export function AgentForm({ agent, runtimes, connections, onSaved, onDeleted, notify, page, mentions, onAsk }: Props) {
  const t = useT();
  const [form, setForm] = useState<Form>(agent ?? blank);
  const [started, setStarted] = useState(!!agent);
  const [typing, setTyping] = useState(false);
  const set = <K extends keyof Form>(k: K, v: Form[K]) => setForm((f) => ({ ...f, [k]: v }));
  const runtime = runtimes.find((r) => r.id === form.runtime);
  const names = useModelNames(form.runtime);
  const [picking, setPicking] = useState(false);
  const several = connections.filter((c) => c.runtimes.includes(form.runtime)).length > 1;
  const effort = effortOf(form.effort);
  const save = () =>
    (agent ? api(`/agents/${agent.id}`, 'PATCH', form).then(() => ({ ...agent, ...form })) : api<Agent>('/agents', 'POST', form))
      .then((saved) => { notify(t.agents.saved); onSaved(saved); }).catch((e) => notify(e.message));
  const remove = async () => { if (agent && await ask(t.agents.removeConfirm(agent.name), t.common.delete)) api(`/agents/${agent.id}`, 'DELETE').then(() => onDeleted?.()).catch((e) => notify(e.message)); };

  if (!started) return <AgentStart onAsk={onAsk} onPick={(start) => { setForm({ ...blank, ...start }); setStarted(true); }} />;
  return (
    <div className="form-body">
      {page !== undefined ? (
        <header className="agent-head">
          <input className="page-title" value={form.name} placeholder={t.agents.namePlaceholder} aria-label={t.agents.name} autoFocus={!agent} onChange={(e) => set('name', e.target.value)} />
          {page}
        </header>
      ) : <TextInput label={t.agents.name} value={form.name} onChange={(v) => set('name', v)} hasAutoFocus={!agent} placeholder={t.agents.namePlaceholder} />}
      <TextInput label={t.agents.about} description={t.agents.aboutDescription} value={form.about} onChange={(v) => set('about', v)} placeholder={t.agents.aboutPlaceholder} />
      <AgentLook look={form.look} agent={agent} name={form.name} onChange={(look) => set('look', look)} />
      <div className="agent-rules">
        <Text type="label">{t.agents.rules}</Text>
        <Text type="supporting" color="secondary">{t.agents.rulesDescription}</Text>
        <KnowledgeEditor compact flat={page !== undefined} mentions={mentions} value={form.prompt} onChange={(v) => set('prompt', v)} onDirty={setTyping} />
      </div>
      <Text type="supporting" color="secondary">{t.agents.rulesGiven}</Text>
      <SettingGroup>
        <SettingRow label={t.agents.model} hint={t.agents.modelHint}>
          <ModelValue model={[form.model ? names[form.model] ?? form.model : t.agents.modelDefault, effort ? t.chat.efforts[effort] : ''].filter(Boolean).join(' · ')} account={several ? accountName(t, connections, form.connection_id) : null} />
          <Button size="sm" variant="secondary" label={t.modelRoles.change} onClick={() => setPicking(true)} />
        </SettingRow>
      </SettingGroup>
      <SettingGroup title={t.agents.abilities}>
        <SettingRow label={t.agents.readOnly} hint={t.agents.readOnlyDescription}><Switch label={t.agents.readOnly} isLabelHidden value={!!form.read_only} onChange={(on) => set('read_only', on ? 1 : 0)} /></SettingRow>
        <SettingRow label={t.connections.browser} hint={t.connections.browserDescription}><Switch label={t.connections.browser} isLabelHidden value={!!form.browser} onChange={(on) => set('browser', on ? 1 : 0)} /></SettingRow>
        <SettingRow label={t.agents.internet} hint={t.agents.internetDescription}><Switch label={t.agents.internet} isLabelHidden value={form.internet !== INTERNET_OFF} onChange={(on) => set('internet', on ? 'open' : INTERNET_OFF)} /></SettingRow>
      </SettingGroup>
      <SkillPicker label={t.skills.title} hint={t.skills.agentHint} value={parseSkills(form.skills)} onChange={(names) => set('skills', JSON.stringify(names))} />
      <SettingGroup title={t.agents.advanced}>
        <SettingRow label={t.agents.role} hint={t.agents.roleDescription}><TextInput label={t.agents.role} isLabelHidden value={form.role} onChange={(v) => set('role', v)} /></SettingRow>
        <SettingRow label={t.agents.runtime} hint={runtime && !runtime.available ? t.agents.runtimeMissing : t.agents.runtimeAbout[form.runtime]}>
          <Selector label={t.agents.runtime} isLabelHidden value={form.runtime} onChange={(v) => v && setForm((f) => ({ ...f, runtime: v, connection_id: null, model: '', effort: '' }))} options={runtimes.map((r) => ({ value: r.id, label: r.available ? r.label : t.agents.notInstalled(r.label) }))} />
        </SettingRow>
        <SettingRow label={t.agents.maxTurns} hint={t.agents.maxTurnsDescription}><NumberInput label={t.agents.maxTurns} isLabelHidden value={form.max_turns} onChange={(v) => set('max_turns', v)} min={1} isIntegerOnly /></SettingRow>
      </SettingGroup>
      {picking && (
        <ModelPickDialog
          title={t.agents.model} subtitle={form.name} runtime={form.runtime} connections={connections} emptyModel={t.agents.modelDefault} withEffort
          value={{ account: form.connection_id ?? '', model: form.model, effort: form.effort }}
          onClose={() => setPicking(false)} onSave={(picked) => { setForm((f) => ({ ...f, connection_id: picked.account || null, model: picked.model, effort: picked.effort })); setPicking(false); }}
        />
      )}
      <div className="row end">
        {agent && onDeleted && <Button variant="ghost" label={t.common.delete} onClick={remove} />}
        <Button variant="primary" label={t.common.save} isDisabled={!form.name.trim() || typing} onClick={save} />
      </div>
    </div>
  );
}

export function AgentDialog({ onClose, ...props }: Props & { onClose: () => void }) {
  const t = useT();
  return (
    <Dialog isOpen onOpenChange={(open) => !open && onClose()} purpose="form" width={720} maxHeight="90dvh" padding={4}>
      <DialogHeader title={props.agent ? props.agent.name : t.agents.newTitle} subtitle={t.agents.dialogSubtitle} onOpenChange={onClose} />
      <AgentForm {...props} onSaved={(a) => { props.onSaved(a); onClose(); }} onDeleted={props.onDeleted ? () => { props.onDeleted?.(); onClose(); } : undefined} />
    </Dialog>
  );
}
