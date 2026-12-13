import { useBusy } from '../platform/useBusy';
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

type Notify = (m: string) => void;
interface Card { skill: Skill; text: string; files: string[]; file: string | null }
const ENTRY = 'SKILL.md';
const SCOPES = ['dock', 'bundled', 'project', 'user', 'plugin'] as const;
const FILTERS = ['all', 'on', 'off'] as const;
type Filter = (typeof FILTERS)[number];
const DIALOG_WIDTH = 560;
const EDIT_ROWS = 22;
const INSTRUCTION_ROWS = 10;
const MAX_INTERVAL = 1000;
const COMMIT_SHOWN = 8;
const body = (text: string) => text.replace(/^---\r?\n[\s\S]*?\r?\n---\r?\n?/, '');
const query = (projectId: string | undefined, more = '') => `${projectId ? `?project=${projectId}` : '?'}${more}`;

const base64 = (file: File) => new Promise<string>((resolve, reject) => {
  const reader = new FileReader();
  reader.onload = () => resolve(String(reader.result).split(',')[1] ?? '');
  reader.onerror = () => reject(reader.error ?? new Error(file.name));
  reader.readAsDataURL(file);
});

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
      <Text type="label">{t.skillsPage.history}</Text>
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
  return (
    <>
      <div className="skill-facts">
        <Text type="supporting" color="secondary">{t.skillsPage.from}</Text><Text type="supporting">{skill.scope === 'plugin' ? `${t.skills.source.plugin} · ${skill.origin}` : t.skillsPage.scopes[skill.scope].title}</Text>
        <Text type="supporting" color="secondary">{t.skillsPage.path}</Text><Text type="supporting" wordBreak="break-word">{skill.path}</Text>
        {skill.scope !== 'project' && <><Text type="supporting" color="secondary">{t.skillsPage.used}</Text><Text type="supporting">{skill.lastLoaded ? t.skillsPage.usedTimes(skill.loaded, moment(t, skill.lastLoaded)) : t.skillsPage.usedNever}</Text></>}
        {!own && <><Text type="supporting" color="secondary">{t.skillsPage.change}</Text><Text type="supporting">{t.skillsPage.readOnly}</Text></>}
        {skill.installed && <><Text type="supporting" color="secondary">{t.skillInstall.installedFrom}</Text><Text type="supporting" wordBreak="break-word">{skill.installed.source} · {t.skillInstall.installedAt(skill.installed.commit.slice(0, COMMIT_SHOWN), moment(t, skill.installed.at))}{skill.installed.edited ? ` · ${t.skillInstall.editedSince}` : ''}</Text></>}
        {skill.unmet.length > 0 && <><small className="note-warning">{t.skillInstall.needsTitle}</small><small className="note-warning">{unmetText(t, skill.unmet)}</small></>}
      </div>
      {(skill.archived || skill.stale) && <div className="skill-note"><Text type="supporting">{skill.archived ? t.skillsPage.archivedHint : t.skillsPage.staleHint}</Text></div>}
    </>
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

function SkillDetail({ name, project, onBack, onChanged, notify }: { name: string; project: Project | undefined; onBack: () => void; onChanged: () => void; notify: Notify }) {
  const t = useT();
  const [card, setCard] = useState<Card | null>(null);
  const [missing, setMissing] = useState(false);
  const [saves, setSaves] = useState(0);
  const projectId = project?.id;
  const load = useCallback(() => api<Card>(`/skills/${encodeURIComponent(name)}${query(projectId)}`).then(setCard).catch(() => setMissing(true)), [name, projectId]);
  useEffect(() => { void load(); }, [load]);
  if (missing) return <div className="form-body"><Button variant="ghost" size="sm" label={t.settings.back} onClick={onBack} /><Text color="secondary">{t.skillsPage.notFound}</Text></div>;
  if (!card) return <div className="form-body"><Text color="secondary">{t.common.loading}</Text></div>;
  const { skill } = card;
  const own = skill.scope === 'dock';
  const toggle = (enabled: boolean) => api(`/skills/${encodeURIComponent(name)}`, 'PATCH', { enabled }).then(() => { notify(enabled ? t.skillsPage.enabledNow : t.skillsPage.disabledNow); onChanged(); return load(); }).catch((e: Error) => notify(e.message));
  const pin = (pinned: boolean) => api(`/skills/${encodeURIComponent(name)}/pin`, 'POST', { pinned }).then(() => { onChanged(); return load(); }).catch((e: Error) => notify(e.message));
  const remove = async () => {
    if (!(await ask(t.skillsPage.deleteAsk(name), t.common.delete))) return;
    api(`/skills/${encodeURIComponent(name)}`, 'DELETE').then(() => { onChanged(); onBack(); }).catch((e: Error) => notify(e.message));
  };
  return (
    <div className="form-body skill-page">
      <div className="row"><Button variant="ghost" size="sm" label={t.skillsPage.back} onClick={onBack} /></div>
      <div className="row skill-head">
        <ServiceIcon name={skill.name} />
        <span className="plugin-text"><Text type="label">{skill.name}</Text><Text type="supporting" color="secondary">{skill.description}</Text></span>
        <Switch label={skill.enabled ? t.skillsPage.on : t.skillsPage.off} value={skill.enabled} onChange={(on) => void toggle(on)} />
      </div>
      <SkillFacts skill={skill} />
      {own && (
        <div className="plugin fixed skill-pin">
          <span className="plugin-text"><Text weight="medium">{t.skillsPage.pin}</Text><Text type="supporting" color="secondary">{t.skillsPage.pinHint}</Text></span>
          <Switch label={t.skillsPage.pin} isLabelHidden value={skill.pinned} onChange={(on) => void pin(on)} />
        </div>
      )}
      <SkillFiles name={name} card={card} projectId={projectId} onSaved={() => { setSaves((n) => n + 1); onChanged(); void load(); }} onRemove={() => void remove()} notify={notify} />
      {own && <SkillHistory name={name} version={`${saves}:${card.text}`} onRolledBack={() => { setSaves((n) => n + 1); onChanged(); void load().then(() => undefined); }} notify={notify} />}
    </div>
  );
}

export function SkillsPanel({ project, notify }: { project: Project | undefined; notify: Notify }) {
  const t = useT();
  const [skills, setSkills] = useState<Skill[] | null>(null);
  const [opened, setOpened] = useState<string | null>(null);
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
  if (opened) return <SkillDetail name={opened} project={project} onBack={() => setOpened(null)} onChanged={() => void load()} notify={notify} />;
  if (!skills) return <div className="form-body"><Text color="secondary">{t.common.loading}</Text></div>;
  const toggle = (s: Skill) => api(`/skills/${encodeURIComponent(s.name)}`, 'PATCH', { enabled: !s.enabled }).then(load).catch((e: Error) => notify(e.message));
  const upload = async (list: FileList | null) => {
    if (!list?.length) return;
    const files = await Promise.all([...list].filter((f) => !f.name.startsWith('.')).map(async (f) => ({ path: f.webkitRelativePath || f.name, base64: await base64(f) })));
    api<{ name: string }>('/skills/import', 'POST', { files }).then((made) => { void load(); setOpened(made.name); }).catch((e: Error) => notify(e.message));
  };
  const words = search.toLowerCase().split(/\s+/).filter(Boolean);
  const fits = (s: Skill) => (filter === 'all' || (filter === 'on') === s.enabled) && words.every((w) => `${s.name} ${s.description} ${s.origin}`.toLowerCase().includes(w));
  const found = skills.filter(fits);
  const count: Record<Filter, number> = { all: skills.length, on: skills.filter((s) => s.enabled).length, off: skills.filter((s) => !s.enabled).length };
  return (
    <div className="form-body">
      <Text type="supporting" color="secondary">{t.skillsPage.subtitle}</Text>
      <div className="row skill-bar">
        <input className="tree-search" type="search" value={search} onChange={(e) => setSearch(e.target.value)} placeholder={t.skillsPage.search} aria-label={t.skillsPage.search} />
        <Selector label={t.skillsPage.state} isLabelHidden value={filter} onChange={(v) => setFilter(FILTERS.find((f) => f === v) ?? 'all')} options={FILTERS.map((f) => ({ value: f, label: `${t.skillsPage.filters[f]} · ${count[f]}` }))} />
        <Button label={t.skillInstall.open} onClick={() => setInstalling(true)} />
        <Button label={t.skillsPage.upload} onClick={() => folder.current?.click()} />
        <Button variant="primary" label={t.skillsPage.create} onClick={() => setCreating(true)} />
        <input ref={folder} type="file" multiple hidden onChange={(e) => { void upload(e.target.files); e.target.value = ''; }} />
      </div>
      <div className="plugin fixed skill-learning">
        <span className="plugin-text"><Text weight="medium">{t.skillsPage.learning}</Text><Text type="supporting" color="secondary">{t.skillsPage.learningHint}</Text></span>
        <Switch label={t.skillsPage.learning} isLabelHidden value={learning} onChange={() => learn(!learning)} />
      </div>
      {learning && calls !== null && <div className="skill-interval"><NumberInput label={t.skillsPage.interval} description={t.skillsPage.intervalHint} value={calls} onChange={(next) => pace(next ?? 0)} min={0} max={MAX_INTERVAL} /></div>}
      {!skills.length && <div className="model-empty"><Text weight="semibold">{t.skillsPage.none}</Text><Text type="supporting" color="secondary">{t.skillsPage.noneHint}</Text></div>}
      {!!skills.length && !found.length && <Text type="supporting" color="secondary">{t.skillsPage.noMatch}</Text>}
      {SCOPES.map((scope) => {
        const items = found.filter((s) => s.scope === scope);
        if (!items.length) return null;
        return (
          <section key={scope} aria-label={t.skillsPage.scopes[scope].title}>
            <div className="skill-group"><Text type="label">{t.skillsPage.scopes[scope].title} · {items.length}</Text><Text type="supporting" color="secondary">{t.skillsPage.scopes[scope].hint}</Text></div>
            <div className="plugin-list">
              {items.map((s) => (
                <div key={s.path} className={`plugin fixed skill-row${s.enabled ? '' : ' off'}`}>
                  <button type="button" className="model-row-name" onClick={() => setOpened(s.name)}>
                    <ServiceIcon name={s.name} />
                    <span className="plugin-text"><Text weight="medium">{s.name}{s.origin ? <small className="skill-origin"> · {s.origin}</small> : null}{s.learned ? <small className="skill-origin"> · {t.skillsPage.learned}</small> : null}{s.unmet.length ? <small className="skill-origin skill-unmet"> · {t.skillInstall.needsTitle}</small> : null}{s.pinned ? <small className="skill-origin"> · {t.skillsPage.pinnedMark}</small> : null}{s.archived ? <small className="skill-origin skill-warn"> · {t.skillsPage.archivedMark}</small> : null}{s.stale ? <small className="skill-origin skill-warn"> · {t.skillsPage.staleMark}</small> : null}</Text><Text type="supporting" color="secondary" maxLines={2}>{s.description || t.skillsPage.noDescription}</Text></span>
                  </button>
                  <Switch label={t.skillsPage.toggle(s.name)} isLabelHidden value={s.enabled} onChange={() => void toggle(s)} />
                </div>
              ))}
            </div>
          </section>
        );
      })}
      {installing && <InstallDialog onClose={() => setInstalling(false)} onDone={(names) => { setInstalling(false); void load(); notify(t.skillInstall.done(names.join(', '))); }} notify={notify} />}
      {creating && <CreateDialog onClose={() => setCreating(false)} onMade={(name) => { setCreating(false); void load(); setOpened(name); }} notify={notify} />}
    </div>
  );
}
