import { useEffect, useState } from 'react';
import { Banner } from '@astryxdesign/core/Banner';
import { SelectableCard } from '@astryxdesign/core/SelectableCard';
import { SelectableCardGroup } from '@astryxdesign/core/SelectableCardGroup';
import { Spinner } from '@astryxdesign/core/Spinner';
import { Text } from '@astryxdesign/core/Text';
import { command, type Project, type ServiceConnection } from '../platform/api';
import { hostsView } from '../settings/HostOffer';
import { NavIcon, type IconName } from '../platform/icons';
import { useT } from '../platform/i18n';
import { ProjectForm, SOURCES, type Source } from '../projects/Modals';
import { PlanBody, type Plan } from '../projects/ProcessFile';
import { StepNav, type StepMoves } from './FirstRunFrame';

const SOURCE_ICON: Record<Source, IconName> = { folder: 'folder', github: 'branch', url: 'link', own: 'fileText' };
const WAYS = ['scratch', 'file'] as const;
type Way = (typeof WAYS)[number];
type Notify = (m: string) => void;
export interface ProcessFiles { main: string; files: Record<string, string> }

export function useProcessFile(project: Project | undefined): ProcessFiles | null {
  const id = project?.id ?? '';
  const [read, setRead] = useState<{ id: string; files: ProcessFiles } | null>(null);
  useEffect(() => {
    if (!id) return undefined;
    let current = true;
    command<ProcessFiles>('process_file.read', { project_id: id }).then((files) => { if (current) setRead({ id, files }); }).catch(() => { if (current) setRead({ id, files: { main: '', files: {} } }); });
    return () => { current = false; };
  }, [id]);
  return read?.id === id ? read.files : null;
}

export const hasProcessFile = (read: ProcessFiles | null): boolean => !!read && read.files[read.main] !== undefined;

function usePlan(project: Project, wanted: boolean, notify: Notify) {
  const [plan, setPlan] = useState<Plan | null>(null);
  useEffect(() => {
    if (!wanted) return undefined;
    let current = true;
    command<Plan>('process_file.import', { project_id: project.id, dry: true }).then((got) => { if (current) setPlan(got); }).catch((e: Error) => notify(e.message));
    return () => { current = false; };
  }, [project.id, wanted, notify]);
  return wanted ? plan : null;
}

function WayCard({ way, isDisabled, note }: { way: Way; isDisabled: boolean; note: string }) {
  const words = useT().firstRun.onboard.ways[way];
  return (
    <SelectableCard value={way} label={words.name} isDisabled={isDisabled} padding={3}>
      <span className="intro-way">
        <span className="intro-source-glyph"><NavIcon name={way === 'file' ? 'fileText' : 'plus'} /></span>
        <span className="intro-place-text">
          <span className="intro-place-name">{words.name}</span>
          <span className="intro-place-line">{note || words.line}</span>
        </span>
      </span>
    </SelectableCard>
  );
}

function ProcessChoice({ read, way, onWay, plan, imported }: { read: ProcessFiles | null; way: Way; onWay: (way: Way) => void; plan: Plan | null; imported: boolean }) {
  const t = useT();
  const words = t.firstRun.onboard;
  const found = hasProcessFile(read);
  return (
    <>
      <SelectableCardGroup label={words.waysLabel} value={way} onChange={(next: string) => { const picked = WAYS.find((one) => one === next); if (picked) onWay(picked); }} orientation="vertical">
        <WayCard way="scratch" isDisabled={false} note="" />
        <WayCard way="file" isDisabled={!found} note={read && !found ? words.noFile(read.main) : found ? words.fileFound(read?.main ?? '') : ''} />
      </SelectableCardGroup>
      {way === 'file' && imported && <Banner status="success" title={words.imported} description={words.sourceOfTruth} />}
      {way === 'file' && !imported && !plan && <span className="intro-knowledge-wait"><Spinner size="sm" /><Text color="secondary">{words.planning}</Text></span>}
      {way === 'file' && !imported && plan && (
        <div className="intro-card intro-plan">
          {plan.items.length > 0 && <Text weight="semibold">{words.willCreate}</Text>}
          <PlanBody plan={plan} />
          <Text type="supporting" color="secondary">{words.sourceOfTruth}</Text>
        </div>
      )}
    </>
  );
}

function NewProject({ connections, onCreated, notify }: { connections: ServiceConnection[]; onCreated: (id: string) => void; notify: Notify }) {
  const t = useT();
  const [source, setSource] = useState<Source>('folder');
  return (
    <>
      <div className="intro-sources compact" role="radiogroup" aria-label={t.firstRun.sourcesAria}>
        {SOURCES.map((one, n) => (
          <button key={one} type="button" role="radio" aria-checked={source === one} className={`intro-source${source === one ? ' on' : ''}`} style={{ animationDelay: `calc(${n} * var(--intro-stagger))` }} onClick={() => setSource(one)}>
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

function ChosenProject({ project, read, nav, notify }: { project: Project; read: ProcessFiles | null; nav: StepMoves; notify: Notify }) {
  const t = useT();
  const found = hasProcessFile(read);
  const [chosen, setChosen] = useState<Way | null>(null);
  const [busy, setBusy] = useState(false);
  const [imported, setImported] = useState(false);
  const way: Way = chosen ?? (found ? 'file' : 'scratch');
  const plan = usePlan(project, way === 'file' && !imported, notify);
  const importing = way === 'file' && !imported && !!plan && plan.items.length > 0;
  const bring = () => {
    setBusy(true);
    command<Plan>('process_file.import', { project_id: project.id }).then(() => { setImported(true); nav.onNext(); }).catch((e: Error) => notify(e.message)).finally(() => setBusy(false));
  };
  const next = importing ? { label: t.firstRun.onboard.importAndNext, onClick: bring, isBusy: busy, isDisabled: !!plan.refused } : { label: t.firstRun.onboard.next, onClick: nav.onNext };
  return (
    <>
      <ProcessChoice read={read} way={way} onWay={setChosen} plan={plan} imported={imported} />
      <StepNav nav={{ onBack: nav.onBack, onLater: importing ? nav.onNext : null, next }} />
    </>
  );
}

export function ProjectStep({ project, read, connections, onCreated, nav, notify }: { project: Project | undefined; read: ProcessFiles | null; connections: ServiceConnection[]; onCreated: (id: string) => void; nav: StepMoves; notify: Notify }) {
  if (project) return <ChosenProject key={project.id} project={project} read={read} nav={nav} notify={notify} />;
  return (
    <>
      <NewProject connections={connections} onCreated={onCreated} notify={notify} />
      <StepNav nav={{ onBack: nav.onBack, onLater: nav.onNext, next: null }} />
    </>
  );
}
