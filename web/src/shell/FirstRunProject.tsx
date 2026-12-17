import { useEffect, useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import { Spinner } from '@astryxdesign/core/Spinner';
import { Text } from '@astryxdesign/core/Text';
import type { RecentRepo } from '../../../server/src/projects/starters.shared';
import { api, command, type Project, type ServiceConnection } from '../platform/api';
import { agoText, useAgo } from '../platform/PullRow';
import { NavIcon, type IconName } from '../platform/icons';
import { useT } from '../platform/i18n';
import { hostsView } from '../settings/HostOffer';
import { ProjectForm, SOURCES, type Source } from '../projects/Modals';
import { PlanBody, type Plan } from '../projects/ProcessFile';
import { keepPlan, startReading } from '../chat/firstSteps';
import { asksConsent } from './firstRunScreens';

const SOURCE_ICON: Record<Source, IconName> = { folder: 'folder', github: 'branch', url: 'link', own: 'fileText' };
type Notify = (m: string) => void;
type Phase = { at: 'pick' } | { at: 'opening'; key: string } | { at: 'consent'; id: string; plan: Plan; busy: boolean };
interface ProcessFiles { main: string; files: Record<string, string> }
interface Props { project: Project | undefined; projects: Project[]; connections: ServiceConnection[]; onCreated: (id: string) => void; onDone: (projectId: string) => void; notify: Notify }

function useRecent(): RecentRepo[] | null {
  const [repos, setRepos] = useState<RecentRepo[] | null>(null);
  useEffect(() => { command<{ repos: RecentRepo[] }>('source.recent', {}).then((got) => setRepos(got.repos)).catch(() => setRepos([])); }, []);
  return repos;
}

async function planOf(id: string): Promise<Plan | null> {
  const read = await command<ProcessFiles>('process_file.read', { project_id: id });
  if (read.files[read.main] === undefined) return null;
  return command<Plan>('process_file.import', { project_id: id, dry: true });
}

function Row({ icon, name, line, busy, isDisabled, use, onPick }: { icon: IconName; name: string; line: string; busy: boolean; isDisabled: boolean; use?: string; onPick: () => void }) {
  return (
    <button type="button" className={`intro-provider${use ? ' featured' : ''}`} disabled={isDisabled} aria-busy={busy} onClick={onPick}>
      <span className="intro-source-glyph"><NavIcon name={icon} /></span>
      <span className="intro-provider-text">
        <span className="intro-provider-name">{name}</span>
        <span className="intro-provider-pitch">{line}</span>
      </span>
      {busy ? <Spinner size="sm" /> : use ? <span className="intro-use">{use}</span> : <NavIcon name="next" />}
    </button>
  );
}

function Consent({ plan, busy, onYes, onNo }: { plan: Plan; busy: boolean; onYes: () => void; onNo: () => void }) {
  const words = useT().firstRun.process;
  return (
    <div className="intro-card intro-plan" role="alert">
      <Text weight="semibold">{words.consentTitle}</Text>
      <Text type="supporting" color="secondary">{words.consentLine}</Text>
      <PlanBody plan={plan} />
      <div className="intro-actions">
        <Button variant="ghost" label={words.consentNo} isDisabled={busy} onClick={onNo} />
        <Button variant="primary" label={words.consentYes} isLoading={busy} isDisabled={busy || plan.refused !== null} onClick={onYes} />
      </div>
    </div>
  );
}

function OtherSource({ connections, onCreated, notify }: { connections: ServiceConnection[]; onCreated: (id: string) => void; notify: Notify }) {
  const t = useT();
  const [source, setSource] = useState<Source>('folder');
  return (
    <>
      <div className="intro-sources compact" role="radiogroup" aria-label={t.firstRun.sourcesAria}>
        {SOURCES.map((one) => (
          <button key={one} type="button" role="radio" aria-checked={source === one} className={`intro-source${source === one ? ' on' : ''}`} onClick={() => setSource(one)}>
            <span className="intro-source-glyph"><NavIcon name={SOURCE_ICON[one]} /></span>
            <span className="intro-source-name">{t.firstRun.sources[one].name}</span>
            <span className="intro-source-line">{t.firstRun.sources[one].line}</span>
          </button>
        ))}
      </div>
      <div className="intro-card form-body intro-project">
        <ProjectForm source={source} connections={connections} hosts={hostsView(connections, notify)} onCreated={onCreated} />
      </div>
    </>
  );
}

function useSettle({ onCreated, onDone, notify }: Pick<Props, 'onCreated' | 'onDone' | 'notify'>) {
  const [phase, setPhase] = useState<Phase>({ at: 'pick' });
  const bring = (id: string, plan: Plan) => command<Plan>('process_file.import', { project_id: id }).then(() => keepPlan(id, plan));
  const settle = async (id: string) => {
    onCreated(id);
    startReading(id).catch((e: Error) => notify(e.message));
    const plan = await planOf(id).catch(() => null);
    if (plan && plan.items.length && asksConsent(plan)) { setPhase({ at: 'consent', id, plan, busy: false }); return; }
    if (plan && plan.items.length) await bring(id, plan).catch((e: Error) => notify(e.message));
    onDone(id);
  };
  const open = (key: string, made: () => Promise<string>) => {
    setPhase({ at: 'opening', key });
    made().then(settle).catch((e: Error) => { notify(e.message); setPhase({ at: 'pick' }); });
  };
  const agree = (yes: boolean) => {
    if (phase.at !== 'consent') return;
    if (!yes) { onDone(phase.id); return; }
    setPhase({ ...phase, busy: true });
    bring(phase.id, phase.plan).then(() => onDone(phase.id)).catch((e: Error) => { notify(e.message); setPhase({ ...phase, busy: false }); });
  };
  return { phase, open, settle, agree };
}

export function ProjectScreen({ project, projects, connections, onCreated, onDone, notify }: Props) {
  const t = useT();
  const words = t.firstRun.project;
  const repos = useRecent();
  const now = useAgo();
  const [other, setOther] = useState(false);
  const { phase, open, settle, agree } = useSettle({ onCreated, onDone, notify });
  if (phase.at === 'consent') return <Consent plan={phase.plan} busy={phase.busy} onYes={() => agree(true)} onNo={() => agree(false)} />;
  const opening = phase.at === 'opening' ? phase.key : '';
  const known = (path: string) => projects.find((p) => p.repo_path === path);
  const pickRepo = (repo: RecentRepo) => { const had = known(repo.path); if (had) { onCreated(had.id); onDone(had.id); } else open(repo.path, () => api<{ id: string }>('/projects', 'POST', { repo_path: repo.path }).then((p) => p.id)); };
  const fresh = repos?.filter((repo) => repo.path !== project?.repo_path) ?? [];
  return (
    <>
      <div className="intro-card intro-rows" role="list" aria-label={words.aria}>
        {project && <Row icon="folder" name={project.name} line={words.current} busy={false} isDisabled={!!opening} use={words.open} onPick={() => onDone(project.id)} />}
        {fresh.length > 0 && <span className="intro-overline">{words.recent}</span>}
        {!repos && <span className="intro-wait"><Spinner size="sm" /><Text color="secondary">{words.looking}</Text></span>}
        {fresh.map((repo, i) => <Row key={repo.path} icon="branch" name={repo.name} line={`${repo.shown} · ${words.changed(agoText(repo.changed, now, t))}`} busy={opening === repo.path} isDisabled={!!opening} use={!project && i === 0 ? words.open : undefined} onPick={() => pickRepo(repo)} />)}
        {repos && !repos.length && !project && <Text type="supporting" color="secondary">{words.noRecent}</Text>}
        <span className="intro-rule" aria-hidden="true" />
        <Row icon="plus" name={words.empty.name} line={words.empty.line} busy={opening === 'own'} isDisabled={!!opening} onPick={() => open('own', () => api<{ id: string }>('/projects', 'POST', { own: true }).then((p) => p.id))} />
        <Row icon="folder" name={words.other.name} line={words.other.line} busy={false} isDisabled={!!opening} onPick={() => setOther(!other)} />
      </div>
      {other && <OtherSource connections={connections} onCreated={(id) => { setOther(false); void settle(id); }} notify={notify} />}
    </>
  );
}
