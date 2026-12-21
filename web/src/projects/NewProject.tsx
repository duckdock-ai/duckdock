import { useEffect, useRef, useState, type DragEvent } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import type { RecentRepo } from '../../../server/src/projects/starters.shared';
import { MAX_CONTEXT_FILES } from '../../../server/src/projects/contextFiles.shared';
import { api, command, type ServiceConnection } from '../platform/api';
import { base64Of } from '../platform/fileData';
import { NavIcon, type IconName } from '../platform/icons';
import { useT } from '../platform/i18n';
import { keepPlan, startReading } from './firstSteps';
import { ArchivePick, chooseNatively, FolderPanel, GithubPanel, useFolderReach, type Archive, type HostsView } from './ContextPickers';
import { droppedOf, pickedOf, tooMany } from './dropped';
import { PARTS, type Part } from './parts';
import { PlanBody, type Plan } from './ProcessFile';
import { asksConsent, bytesOf, lastPart, nameOf, NO_CONTEXT, readyToCreate, sourceOf, type Context, type Picked } from './projectStart';

type Notify = (m: string) => void;
type Panel = 'folder' | 'github' | null;
type Phase = { at: 'form' } | { at: 'creating' } | { at: 'consent'; id: string; plan: Plan; busy: boolean };
interface ProcessFiles { main: string; files: Record<string, string> }
const RECENT_SHOWN = 3;
const GOAL_ROWS = 3;
const NAMES_SHOWN = 3;
const KB = 1024;

export interface NewProjectProps { connections: ServiceConnection[]; hosts: HostsView; notify: Notify; onCreated: (id: string) => void; onDone: (id: string) => void; onCancel?: () => void }

async function planOf(id: string): Promise<Plan | null> {
  const read = await command<ProcessFiles>('process_file.read', { project_id: id });
  if (read.files[read.main] === undefined) return null;
  return command<Plan>('process_file.import', { project_id: id, dry: true });
}

function useOpening({ onCreated, onDone, notify }: Pick<NewProjectProps, 'onCreated' | 'onDone' | 'notify'>) {
  const [phase, setPhase] = useState<Phase>({ at: 'form' });
  const bring = (id: string, plan: Plan) => command<Plan>('process_file.import', { project_id: id }).then(() => keepPlan(id, plan));
  const settle = async (id: string) => {
    onCreated(id);
    startReading(id).catch((e: Error) => notify(e.message));
    const plan = await planOf(id).catch(() => null);
    if (plan && plan.items.length && asksConsent(plan)) { setPhase({ at: 'consent', id, plan, busy: false }); return; }
    if (plan && plan.items.length) await bring(id, plan).catch((e: Error) => notify(e.message));
    onDone(id);
  };
  const open = (made: () => Promise<string>, failed: (m: string) => void) => {
    setPhase({ at: 'creating' });
    made().then(settle).catch((e: Error) => { failed(e.message); setPhase({ at: 'form' }); });
  };
  const agree = (yes: boolean) => {
    if (phase.at !== 'consent') return;
    if (!yes) { onDone(phase.id); return; }
    setPhase({ ...phase, busy: true });
    bring(phase.id, phase.plan).then(() => onDone(phase.id)).catch((e: Error) => { notify(e.message); setPhase({ ...phase, busy: false }); });
  };
  return { phase, open, agree };
}

function useMachine() {
  const [native, setNative] = useState(false);
  const [recent, setRecent] = useState<RecentRepo[]>([]);
  useEffect(() => {
    api<{ native: boolean }>('/fs').then((f) => setNative(f.native)).catch(() => setNative(false));
    command<{ repos: RecentRepo[] }>('source.recent', {}).then((got) => setRecent(got.repos.slice(0, RECENT_SHOWN))).catch(() => setRecent([]));
  }, []);
  return { native, recent };
}

function Consent({ plan, busy, onYes, onNo }: { plan: Plan; busy: boolean; onYes: () => void; onNo: () => void }) {
  const words = useT().firstRun.process;
  return (
    <div className="np-consent" role="alert">
      <Text weight="semibold">{words.consentTitle}</Text>
      <Text type="supporting" color="secondary">{words.consentLine}</Text>
      <PlanBody plan={plan} />
      <div className="row end">
        <Button variant="ghost" label={words.consentNo} isDisabled={busy} onClick={onNo} />
        <Button variant="primary" label={words.consentYes} isLoading={busy} isDisabled={busy || plan.refused !== null} onClick={onYes} />
      </div>
    </div>
  );
}

function sizeText(bytes: number): string {
  return bytes < KB * KB ? `${Math.max(1, Math.round(bytes / KB))} KB` : `${(bytes / KB / KB).toFixed(1)} MB`;
}

function Chosen({ context, hosts, onSigner, onRemove }: { context: Exclude<Context, { kind: 'none' }>; hosts: HostsView; onSigner: (id: string | null) => void; onRemove: () => void }) {
  const t = useT();
  const words = t.project;
  const shown: Record<Context['kind'], { icon: IconName; title: string; line: string }> = {
    none: { icon: 'plus', title: '', line: '' },
    folder: { icon: 'folder', title: context.kind === 'folder' ? lastPart(context.path) : '', line: context.kind === 'folder' ? context.path : '' },
    repo: { icon: 'branch', title: context.kind === 'repo' ? context.repo.label : '', line: words.cloneLine },
    files: { icon: 'fileText', title: context.kind === 'files' ? words.filesCount(context.files.length) : '', line: context.kind === 'files' ? `${sizeText(bytesOf(context.files))} · ${context.files.slice(0, NAMES_SHOWN).map((one) => one.path).join(', ')}${context.files.length > NAMES_SHOWN ? '…' : ''}` : '' },
  };
  const { icon, title, line } = shown[context.kind];
  return (
    <div className="np-chosen">
      <div className="np-chosen-row">
        <span className="np-glyph"><NavIcon name={icon} /></span>
        <span className="np-chosen-text"><Text weight="semibold" maxLines={1}>{title}</Text><Text type="supporting" color="secondary" maxLines={1}>{line}</Text></span>
        <Button size="sm" variant="ghost" label={words.removeContext} icon={<NavIcon name="close" />} isIconOnly onClick={onRemove} />
      </div>
      {context.kind === 'folder' && hosts({ path: context.path }, onSigner)}
      {context.kind === 'repo' && !context.repo.connection && hosts({ url: context.repo.clone }, onSigner)}
      {context.kind === 'files' && <Text type="supporting" color="secondary">{words.filesLine}</Text>}
    </div>
  );
}

interface ZoneProps { native: boolean; recent: RecentRepo[]; panel: Panel; githubOn: boolean; onContext: (context: Context) => void; onPanel: (panel: Panel) => void; onArchive: (file: File | undefined) => void; onError: (m: string) => void }
function Zone({ native, recent, panel, githubOn, onContext, onPanel, onArchive, onError }: ZoneProps) {
  const t = useT();
  const words = t.project;
  const files = useRef<HTMLInputElement>(null);
  const archive = useRef<HTMLInputElement>(null);
  const [over, setOver] = useState(false);
  const takeFiles = (picked: Picked[]) => { if (tooMany(picked)) onError(words.tooManyFiles(MAX_CONTEXT_FILES)); else if (picked.length) onContext({ kind: 'files', files: picked }); };
  const dropped = (e: DragEvent<HTMLDivElement>) => {
    e.preventDefault();
    setOver(false);
    droppedOf(e.dataTransfer).then((got) => { if (got.kind === 'folder') onContext({ kind: 'folder', path: got.path }); if (got.kind === 'files') takeFiles(got.files); }).catch((err: Error) => onError(err.message));
  };
  const folder = () => { if (!native) { onPanel(panel === 'folder' ? null : 'folder'); return; } chooseNatively(undefined).then((path) => { if (path) onContext({ kind: 'folder', path }); }).catch((err: Error) => onError(err.message)); };
  return (
    <div className={`np-zone${over ? ' over' : ''}`} onDragOver={(e) => { e.preventDefault(); setOver(true); }} onDragLeave={() => setOver(false)} onDrop={dropped}>
      <Text type="supporting" color="secondary">{words.dropHere}</Text>
      <div className="np-actions">
        <Button size="sm" label={words.linkFolder} icon={<NavIcon name="folder" />} onClick={folder} />
        <Button size="sm" label={words.pickRepo} icon={<NavIcon name="branch" />} onClick={() => onPanel(panel === 'github' ? null : 'github')} />
        <Button size="sm" label={words.addFiles} icon={<NavIcon name="fileText" />} onClick={() => files.current?.click()} />
      </div>
      {recent.length > 0 && (
        <div className="np-recent">
          <Text type="supporting" color="secondary">{words.recent}</Text>
          {recent.map((repo) => <Button key={repo.path} size="sm" variant="ghost" label={repo.name} tooltip={repo.shown} onClick={() => onContext({ kind: 'folder', path: repo.path })} />)}
        </div>
      )}
      <div className="np-more">
        {!githubOn && <button type="button" className="link" onClick={() => onPanel('github')}>{words.connectGithub}</button>}
        <button type="button" className="link" onClick={() => archive.current?.click()}>{words.fromArchive}</button>
      </div>
      <input ref={files} type="file" multiple hidden onChange={(e) => { takeFiles(pickedOf(e.target.files)); e.target.value = ''; }} />
      <input ref={archive} type="file" accept=".json,application/json" hidden onChange={(e) => { onArchive(e.target.files?.[0]); e.target.value = ''; }} />
    </div>
  );
}

function FolderBrowser({ onUse, onError }: { onUse: (path: string) => void; onError: (m: string) => void }) {
  const reach = useFolderReach(onError);
  return <FolderPanel reach={reach} onUse={onUse} />;
}

async function filesBody(context: Context): Promise<{ files?: { path: string; data: string }[] }> {
  if (context.kind !== 'files') return {};
  return { files: await Promise.all(context.files.map(async (one) => ({ path: one.path, data: await base64Of(one.file) }))) };
}

function useArchive(onError: (m: string) => void, onName: (name: string) => void) {
  const t = useT();
  const [archive, setArchive] = useState<Archive | null>(null);
  const [take, setTake] = useState<Part[]>([...PARTS]);
  const pick = async (file: File | undefined) => {
    onError('');
    if (!file) return;
    try {
      const data = JSON.parse(await file.text()) as Archive;
      if (data.format !== 'duckdock-project') throw new Error('format');
      setArchive(data);
      onName(data.project.name);
    } catch { setArchive(null); onError(t.project.archiveBad); }
  };
  return { archive, take, setTake, pick, drop: () => setArchive(null) };
}

export function NewProjectForm({ connections, hosts, notify, onCreated, onDone, onCancel }: NewProjectProps) {
  const t = useT();
  const words = t.project;
  const [name, setName] = useState('');
  const [touched, setTouched] = useState(false);
  const [goal, setGoal] = useState('');
  const [context, setContext] = useState<Context>(NO_CONTEXT);
  const [panel, setPanel] = useState<Panel>(null);
  const [signer, setSigner] = useState<string | null>(null);
  const [error, setError] = useState('');
  const machine = useMachine();
  const opening = useOpening({ onCreated, onDone, notify });
  const named = (next: string) => { if (!touched) setName(next); };
  const archived = useArchive(setError, named);
  const choose = (next: Context) => { setError(''); setContext(next); setPanel(null); setSigner(null); named(nameOf(next)); };
  if (opening.phase.at === 'consent') { const { plan, busy } = opening.phase; return <Consent plan={plan} busy={busy} onYes={() => opening.agree(true)} onNo={() => opening.agree(false)} />; }
  const creating = opening.phase.at === 'creating';
  const create = () => {
    setError('');
    const base = { ...sourceOf(context, signer), name: name.trim() };
    const made = async () => {
      if (archived.archive) return (await api<{ project: { id: string } }>('/projects/import', 'POST', { ...base, ...(await filesBody(context)), archive: archived.archive, parts: archived.take })).project.id;
      return (await api<{ id: string }>('/projects', 'POST', { ...base, ...(await filesBody(context)), goal: goal.trim(), greet: true })).id;
    };
    opening.open(made, setError);
  };
  return (
    <div className="np-form">
      <TextInput label={words.nameLabel} value={name} onChange={(v) => { setName(v); setTouched(true); }} placeholder={words.namePlaceholder} hasAutoFocus />
      <TextArea label={words.goalLabel} isOptional value={goal} onChange={setGoal} rows={GOAL_ROWS} placeholder={words.goalPlaceholder} />
      <div className="np-context">
        <span className="np-label"><Text type="label">{words.contextLabel}</Text><Text type="supporting" color="secondary">{words.contextOptional}</Text></span>
        {context.kind === 'none'
          ? <Zone native={machine.native} recent={machine.recent} panel={panel} githubOn={connections.some((c) => c.service === 'github' && c.ok)} onContext={choose} onPanel={setPanel} onArchive={(file) => void archived.pick(file)} onError={setError} />
          : <Chosen context={context} hosts={hosts} onSigner={setSigner} onRemove={() => choose(NO_CONTEXT)} />}
        {context.kind === 'none' && panel === 'folder' && <FolderBrowser onUse={(path) => choose({ kind: 'folder', path })} onError={setError} />}
        {context.kind === 'none' && panel === 'github' && <GithubPanel connections={connections} hosts={hosts} onPick={(repo) => choose({ kind: 'repo', repo })} onError={setError} />}
        {archived.archive && <div className="row"><ArchivePick archive={archived.archive} take={archived.take} onTake={archived.setTake} /><span className="spacer" /><Button size="sm" variant="ghost" label={words.removeContext} icon={<NavIcon name="close" />} isIconOnly onClick={archived.drop} /></div>}
      </div>
      {error && <Text className="form-error" wordBreak="break-word">{error}</Text>}
      <div className="row end">
        {onCancel && <Button variant="ghost" label={t.common.cancel} isDisabled={creating} onClick={onCancel} />}
        <Button variant="primary" label={creating && context.kind === 'repo' ? words.cloning : archived.archive ? words.importCreate : words.create} isLoading={creating} isDisabled={!readyToCreate(name, context) || creating} onClick={create} />
      </div>
    </div>
  );
}

export function ProjectDialog({ connections, hosts, notify, onClose, onCreated, onDone }: Omit<NewProjectProps, 'onCancel'> & { onClose: () => void }) {
  const t = useT();
  return (
    <Dialog isOpen onOpenChange={(open) => !open && onClose()} purpose="form" width={600} maxHeight="88dvh" padding={4}>
      <DialogHeader title={t.project.title} subtitle={t.project.subtitle} onOpenChange={onClose} />
      <div className="form-body">
        <NewProjectForm connections={connections} hosts={hosts} notify={notify} onCreated={onCreated} onDone={(id) => { onDone(id); onClose(); }} onCancel={onClose} />
      </div>
    </Dialog>
  );
}
