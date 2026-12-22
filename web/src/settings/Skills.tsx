import { useBusy } from '../platform/useBusy';
import { base64Of } from '../platform/fileData';
import { useCallback, useEffect, useRef, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { Markdown } from '@astryxdesign/core/Markdown';
import { MARKDOWN_PARTS } from '../platform/Formula';
import { NumberInput } from '@astryxdesign/core/NumberInput';
import { Selector } from '@astryxdesign/core/Selector';
import { Switch } from '@astryxdesign/core/Switch';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import { api, type Project, type Skill, type SkillChange } from '../platform/api';
import { ask } from '../platform/confirm';
import { useT, type Dict } from '../platform/i18n';
import { ServiceIcon } from '../platform/ServiceIcon';
import { InstallDialog, unmetText } from './SkillInstall';
import { Badge } from '@astryxdesign/core/Badge';
import { SettingGroup, SettingLink, SettingRow } from '../platform/SettingRows';
import { SettingsFrame, type Crumb, type SearchEntry } from '../platform/SettingsFrame';

type Notify = (m: string) => void;
interface Card { skill: Skill; text: string; files: string[]; file: string | null }
const ENTRY = 'SKILL.md';
const SCOPES = ['dock', 'bundled', 'project', 'user', 'plugin'] as const;
const OUTSIDE_SCOPES: readonly string[] = ['user', 'plugin'];
const FILTERS = ['all', 'on', 'off'] as const;
type Filter = (typeof FILTERS)[number];
const DIALOG_WIDTH = 560;
const EDIT_ROWS = 22;
const INSTRUCTION_ROWS = 10;
const MAX_INTERVAL = 1000;
const COMMIT_SHOWN = 8;
const body = (text: string) => text.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '');
const query = (projectId: string | undefined, more = '') => `${projectId ? `?project=${projectId}` : '?'}${more}`;


function CreateDialog({ onClose, onMade, notify }: { onClose: () => void; onMade: (name: string) => void; notify: Notify }) {
  const t = useT();
  const [name, setName] = useState('');
  const [description, setDescription] = useState('');
  const [instructions, setInstructions] = useState('');
  const { busy, run } = useBusy(notify);
  const create = () => run(() => api<{ name: string }>('/skills', 'POST', { name, description, instructions }), (made) => onMade(made.name));
  return (
    <Dialog isOpen onOpenChange={(open) => !open && onClose()} purpose="form" width={DIALOG_WIDTH} maxHeight="88dvh" padding={4}>
      <DialogHeader title={t.skillsPage.create} subtitle={t.skillsPage.createHint} onOpenChange={onClose} />
      <div className="form-body">
        <TextInput label={t.skillsPage.name} description={t.skillsPage.nameHint} value={name} onChange={(v) => setName(v.toLowerCase().replace(/[^a-z0-9-]+/g, '-'))} placeholder="release-notes" />
        <TextInput label={t.skillsPage.description} description={t.skillsPage.descriptionHint} value={description} onChange={setDescription} />
        <TextArea label={t.skillsPage.instructions} description={t.skillsPage.instructionsHint} rows={INSTRUCTION_ROWS} value={instructions} onChange={setInstructions} />
        <div className="row end"><Button variant="ghost" label={t.common.cancel} onClick={onClose} /><Button variant="primary" label={t.skillsPage.create} isLoading={busy} isDisabled={busy || !name || !description.trim() || !instructions.trim()} onClick={create} /></div>
      </div>
    </Dialog>
  );
}

const moment = (t: Dict, at: number) => new Date(at).toLocaleString(t.time.locale, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

function SkillHistory({ name, version, onRolledBack, notify }: { name: string; version: string; onRolledBack: () => void; notify: Notify }) {
  const t = useT();
  const [changes, setChanges] = useState<SkillChange[] | null>(null);
  const load = useCallback(() => api<SkillChange[]>(`/skills/${encodeURIComponent(name)}/history`).then(setChanges).catch(() => setChanges([])), [name]);
  useEffect(() => { void load(); }, [load, version]);
  if (!changes) return null;
  const rollback = async (change: SkillChange) => {
    if (!(await ask(t.skillsPage.rollbackAsk(name), t.skillsPage.rollback))) return;
    api(`/skill-changes/${change.id}/rollback`, 'POST').then(() => { notify(t.skillsPage.rolledBack); onRolledBack(); }).catch((e: Error) => notify(e.message));
  };
  const latest = changes.find((change) => !change.undone && change.op !== 'rollback');
  return (
    <section className="skill-history" aria-label={t.skillsPage.history}>
      {!changes.length && <Text type="supporting" color="secondary">{t.skillsPage.historyNone}</Text>}
      <ol>
        {changes.map((change) => (
          <li key={change.id} className={change.undone ? 'undone' : ''}>
            <span className={`skill-op ${change.op}`}>{t.skillsPage.ops[change.op]}</span>
            <span className="skill-change">
              <Text type="supporting">{change.actor}{change.undone ? <small className="skill-origin"> · {t.skillsPage.undone}</small> : null}</Text>
              {change.file !== ENTRY && <Text type="supporting" color="secondary" wordBreak="break-word"><code>{change.file}</code></Text>}
              {change.why && <Text type="supporting" color="secondary">{change.why}</Text>}
            </span>
            <Text type="supporting" color="secondary" hasTabularNumbers>{moment(t, change.created)}</Text>
            {change.id === latest?.id && <Button variant="ghost" size="sm" label={t.skillsPage.rollback} onClick={() => void rollback(change)} />}
          </li>
        ))}
      </ol>
    </section>
  );
}

function SkillFacts({ skill }: { skill: Skill }) {
  const t = useT();
  const own = skill.scope === 'dock';
  const fact = (label: string, value: string) => <SettingRow key={label} label={label}><Text type="supporting" color="secondary" wordBreak="break-word">{value}</Text></SettingRow>;
  return (
    <SettingGroup title={t.skillsPage.aboutTitle}>
      {fact(t.skillsPage.from, skill.scope === 'plugin' ? `${t.skills.source.plugin} · ${skill.origin}` : t.skillsPage.scopes[skill.scope].title)}
      {fact(t.skillsPage.path, skill.path)}
      {skill.scope !== 'project' && fact(t.skillsPage.used, skill.lastLoaded ? t.skillsPage.usedTimes(skill.loaded, moment(t, skill.lastLoaded)) : t.skillsPage.usedNever)}
      {!own && fact(t.skillsPage.change, t.skillsPage.readOnly)}
      {skill.installed && fact(t.skillInstall.installedFrom, `${skill.installed.source} · ${t.skillInstall.installedAt(skill.installed.commit.slice(0, COMMIT_SHOWN), moment(t, skill.installed.at))}${skill.installed.edited ? ` · ${t.skillInstall.editedSince}` : ''}`)}
      {skill.unmet.length > 0 && fact(t.skillInstall.needsTitle, unmetText(t, skill.unmet))}
      {skill.shadowed.length > 0 && fact(t.skillsPage.shadowed, t.skillsPage.shadowedBy(skill.shadowed.join(', ')))}
      {(skill.archived || skill.stale) && <div className="set-free"><Text type="supporting">{skill.archived ? t.skillsPage.archivedHint : t.skillsPage.staleHint}</Text></div>}
    </SettingGroup>
  );
}

interface FilesProps { name: string; card: Card; projectId: string | undefined; onSaved: () => void; onRemove: () => void; notify: Notify }
function SkillFiles({ name, card, projectId, onSaved, onRemove, notify }: FilesProps) {
  const t = useT();
  const [file, setFile] = useState<string | null>(null);
  const [shown, setShown] = useState('');
  const [draft, setDraft] = useState<string | null>(null);
  const [adding, setAdding] = useState<string | null>(null);
  const own = card.skill.scope === 'dock';
  const at = `/skills/${encodeURIComponent(name)}`;
  useEffect(() => {
    if (!file) return;
    api<Card>(`${at}${query(projectId, `&file=${encodeURIComponent(file)}`)}`).then((c) => setShown(c.text)).catch((e: Error) => setShown(e.message));
  }, [file, at, projectId, card.files]);
  const fail = (e: Error) => notify(e.message);
  const save = () => (file ? api(`${at}/file`, 'PUT', { file, text: draft }).then(() => setShown(draft ?? '')) : api(at, 'PUT', { text: draft })).then(() => { setDraft(null); onSaved(); }).catch(fail);
  const add = () => { const path = (adding ?? '').trim(); api(`${at}/file`, 'PUT', { file: path, text: '' }).then(() => { setAdding(null); setFile(path); setShown(''); setDraft(''); onSaved(); }).catch(fail); };
  const removeFile = async () => {
    if (!file || !(await ask(t.skillsPage.fileDeleteAsk(file), t.common.delete))) return;
    api(`${at}/file?file=${encodeURIComponent(file)}`, 'DELETE').then(() => { setFile(null); setDraft(null); onSaved(); }).catch(fail);
  };
  const editing = draft !== null;
  return (
    <>
      <div className="skill-files" role="tablist" aria-label={t.skillsPage.files}>
        {[ENTRY, ...card.files].map((f) => {
          const active = (file ?? ENTRY) === f;
          return <button key={f} type="button" role="tab" aria-selected={active} className={active ? 'on' : ''} onClick={() => { setDraft(null); setFile(f === ENTRY ? null : f); }}>{f}</button>;
        })}
        {own && adding === null && <button type="button" className="skill-file-add" onClick={() => setAdding('')}>{t.skillsPage.fileAdd}</button>}
      </div>
      {adding !== null && (
        <div className="row skill-file-new">
          <TextInput label={t.skillsPage.filePath} description={t.skillsPage.filePathHint} value={adding} onChange={setAdding} placeholder="references/notes.md" />
          <Button variant="ghost" label={t.common.cancel} onClick={() => setAdding(null)} /><Button variant="primary" label={t.common.add} isDisabled={!adding.trim()} onClick={add} />
        </div>
      )}
      {editing && <TextArea label={file ?? ENTRY} isLabelHidden rows={EDIT_ROWS} value={draft} onChange={setDraft} />}
      {!editing && !file && <div className="skill-body"><Markdown density="compact" components={MARKDOWN_PARTS}>{body(card.text)}</Markdown></div>}
      {!editing && file && <pre className="skill-body skill-raw">{shown}</pre>}
      {own && (
        <div className="row end">
          {file ? <Button variant="ghost" label={t.skillsPage.fileDelete} onClick={() => void removeFile()} /> : <Button variant="ghost" label={t.common.delete} onClick={onRemove} />}
          <span className="spacer" />
          {editing ? <><Button variant="ghost" label={t.common.cancel} onClick={() => setDraft(null)} /><Button variant="primary" label={t.common.save} onClick={() => void save()} /></> : <Button label={file ? t.skillsPage.fileEdit : t.skillsPage.edit} onClick={() => setDraft(file ? shown : card.text)} />}
        </div>
      )}
    </>
  );
}

interface PageProps { name: string; project: Project | undefined; trail: Crumb[]; search: SearchEntry[]; onBack: () => void; notify: Notify }
export function SkillPage({ name, project, trail, search, onBack, notify }: PageProps) {
  const t = useT();
  const [card, setCard] = useState<Card | null>(null);
  const [missing, setMissing] = useState(false);
  const [saves, setSaves] = useState(0);
  const projectId = project?.id;
  const load = useCallback(() => api<Card>(`/skills/${encodeURIComponent(name)}${query(projectId)}`).then(setCard).catch(() => setMissing(true)), [name, projectId]);
  useEffect(() => { void load(); }, [load]);
  if (missing || !card) return <SettingsFrame trail={trail} title={name} search={search}><Text color="secondary">{missing ? t.skillsPage.notFound : t.common.loading}</Text></SettingsFrame>;
  const { skill } = card;
  const own = skill.scope === 'dock';
  const toggle = (enabled: boolean) => api(`/skills/${encodeURIComponent(name)}`, 'PATCH', { enabled }).then(() => { notify(enabled ? t.skillsPage.enabledNow : t.skillsPage.disabledNow); return load(); }).catch((e: Error) => notify(e.message));
  const pin = (pinned: boolean) => api(`/skills/${encodeURIComponent(name)}/pin`, 'POST', { pinned }).then(() => load()).catch((e: Error) => notify(e.message));
  const remove = async () => {
    if (!(await ask(t.skillsPage.deleteAsk(name), t.common.delete))) return;
    api(`/skills/${encodeURIComponent(name)}`, 'DELETE').then(onBack).catch((e: Error) => notify(e.message));
  };
  const changed = () => { setSaves((n) => n + 1); void load(); };
  return (
    <SettingsFrame trail={trail} title={skill.name} icon={<ServiceIcon name={skill.name} />} badge={<Badge variant={skill.enabled ? 'success' : 'neutral'} label={skill.enabled ? t.skillsPage.on : t.skillsPage.off} />} lead={skill.description} search={search} aside={<Switch label={skill.enabled ? t.skillsPage.on : t.skillsPage.off} isLabelHidden value={skill.enabled} onChange={(on) => void toggle(on)} />}>
      <SkillFacts skill={skill} />
      {own && <SettingGroup><SettingRow label={t.skillsPage.pin} hint={t.skillsPage.pinHint}><Switch label={t.skillsPage.pin} isLabelHidden value={skill.pinned} onChange={(on) => void pin(on)} /></SettingRow></SettingGroup>}
      <SettingGroup title={t.skillsPage.files}><div className="set-free set-stack skill-page"><SkillFiles name={name} card={card} projectId={projectId} onSaved={changed} onRemove={() => void remove()} notify={notify} /></div></SettingGroup>
      {own && <SettingGroup title={t.skillsPage.history}><div className="set-free"><SkillHistory name={name} version={`${saves}:${card.text}`} onRolledBack={changed} notify={notify} /></div></SettingGroup>}
    </SettingsFrame>
  );
}

const marksOf = (t: Dict, s: Skill) => [s.origin, s.learned ? t.skillsPage.learned : '', s.unmet.length ? t.skillInstall.needsTitle : '', s.pinned ? t.skillsPage.pinnedMark : '', s.archived ? t.skillsPage.archivedMark : '', s.stale ? t.skillsPage.staleMark : ''].filter(Boolean).join(' · ');

export function SkillsPanel({ project, onOpen, notify }: { project: Project | undefined; onOpen: (name: string) => void; notify: Notify }) {
  const t = useT();
  const [skills, setSkills] = useState<Skill[] | null>(null);
  const [creating, setCreating] = useState(false);
  const [installing, setInstalling] = useState(false);
  const [search, setSearch] = useState('');
  const [filter, setFilter] = useState<Filter>('all');
  const folder = useRef<HTMLInputElement>(null);
  const projectId = project?.id;
  const [learning, setLearning] = useState(true);
  const load = useCallback(() => api<Skill[]>(`/skills${query(projectId)}`).then(setSkills).catch(() => setSkills([])), [projectId]);
  useEffect(() => { void load(); }, [load]);
  const [calls, setCalls] = useState<number | null>(null);
  useEffect(() => { api<{ value: string }[]>('/config?key=learning').then((found) => setLearning(found[0]?.value !== 'off')).catch(() => {}); }, []);
  useEffect(() => { api<{ value: string }[]>('/config?key=learning_interval').then((found) => setCalls(Number(found[0]?.value ?? 0))).catch(() => {}); }, []);
  const pace = (next: number) => { setCalls(next); api('/config/learning_interval', 'PUT', { value: String(next) }).catch((e: Error) => notify(e.message)); };
  const learn = (on: boolean) => { setLearning(on); api('/config/learning', 'PUT', { value: on ? 'on' : 'off' }).catch((e: Error) => { setLearning(!on); notify(e.message); }); };
  useEffect(() => { folder.current?.setAttribute('webkitdirectory', ''); });
  if (!skills) return <Text color="secondary">{t.common.loading}</Text>;
  const toggle = (s: Skill) => api(`/skills/${encodeURIComponent(s.name)}`, 'PATCH', { enabled: !s.enabled }).then(load).catch((e: Error) => notify(e.message));
  const toggleSource = (scope: string, enabled: boolean) => api(`/skill-sources/${scope}`, 'PATCH', { enabled }).then(load).catch((e: Error) => notify(e.message));
  const upload = async (list: FileList | null) => {
    if (!list?.length) return;
    const files = await Promise.all([...list].filter((f) => !f.name.startsWith('.')).map(async (f) => ({ path: f.webkitRelativePath || f.name, base64: await base64Of(f) })));
    api<{ name: string }>('/skills/import', 'POST', { files }).then((made) => { void load(); onOpen(made.name); }).catch((e: Error) => notify(e.message));
  };
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  const fits = (s: Skill) => (filter === 'all' || (filter === 'on') === s.enabled) && words.every((w) => `${s.name} ${s.description} ${s.origin}`.toLowerCase().includes(w));
  const found = skills.filter(fits);
  const count: Record<Filter, number> = { all: skills.length, on: skills.filter((s) => s.enabled).length, off: skills.filter((s) => !s.enabled).length };
  return (
    <>
      <div className="set-lead"><Text color="secondary">{t.skillsPage.subtitle}</Text></div>
      <div className="row skill-bar">
        <input className="tree-search" type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t.skillsPage.search} aria-label={t.skillsPage.search} />
        <Selector label={t.skillsPage.state} isLabelHidden value={filter} onChange={(v) => setFilter(FILTERS.find((f) => f === v) ?? 'all')} options={FILTERS.map((f) => ({ value: f, label: `${t.skillsPage.filters[f]} · ${count[f]}` }))} />
        <Button label={t.skillInstall.open} onClick={() => setInstalling(true)} />
        <Button label={t.skillsPage.upload} onClick={() => folder.current?.click()} />
        <Button variant="primary" label={t.skillsPage.create} onClick={() => setCreating(true)} />
        <input ref={folder} type="file" multiple hidden onChange={(e) => { void upload(e.target.files); e.target.value = ''; }} />
      </div>
      <SettingGroup title={t.skillsPage.learningTitle}>
        <SettingRow label={t.skillsPage.learning} hint={t.skillsPage.learningHint}><Switch label={t.skillsPage.learning} isLabelHidden value={learning} onChange={() => learn(!learning)} /></SettingRow>
        {learning && calls !== null && <SettingRow label={t.skillsPage.interval} hint={t.skillsPage.intervalHint}><NumberInput label={t.skillsPage.interval} isLabelHidden value={calls} onChange={(next) => pace(next ?? 0)} min={0} max={MAX_INTERVAL} /></SettingRow>}
      </SettingGroup>
      {!skills.length && <div className="model-empty"><Text weight="semibold">{t.skillsPage.none}</Text><Text type="supporting" color="secondary">{t.skillsPage.noneHint}</Text></div>}
      {!!skills.length && !found.length && <Text type="supporting" color="secondary">{t.skillsPage.noMatch}</Text>}
      {SCOPES.map((scope) => {
        const items = found.filter((s) => s.scope === scope);
        if (!items.length) return null;
        const sourceOn = items.some((s) => s.sourceOn);
        return (
          <SettingGroup key={scope} title={`${t.skillsPage.scopes[scope].title} · ${items.length}`} hint={t.skillsPage.scopes[scope].hint} badge={OUTSIDE_SCOPES.includes(scope) ? <Switch label={t.skillsPage.sourceToggle(t.skillsPage.scopes[scope].title)} isLabelHidden value={sourceOn} onChange={() => void toggleSource(scope, !sourceOn)} /> : undefined}>
            {items.map((s) => <SettingLink key={s.path} label={s.name} hint={s.description || t.skillsPage.noDescription} value={marksOf(t, s)} dim={!s.enabled} icon={<ServiceIcon name={s.name} />} onOpen={() => onOpen(s.name)} aside={<Switch label={t.skillsPage.toggle(s.name)} isLabelHidden value={s.enabled} isDisabled={!s.sourceOn} onChange={() => void toggle(s)} />} />)}
          </SettingGroup>
        );
      })}
      {installing && <InstallDialog onClose={() => setInstalling(false)} onDone={(names) => { setInstalling(false); void load(); notify(t.skillInstall.done(names.join(', '))); }} notify={notify} />}
      {creating && <CreateDialog onClose={() => setCreating(false)} onMade={(name) => { setCreating(false); void load(); onOpen(name); }} notify={notify} />}
    </>
  );
}
