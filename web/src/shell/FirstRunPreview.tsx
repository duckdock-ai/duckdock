import { useEffect, useState, type ReactNode } from 'react';
import { Badge } from '@astryxdesign/core/Badge';
import { CodeBlock } from '@astryxdesign/core/CodeBlock';
import { Text } from '@astryxdesign/core/Text';
import { api, type Connection, type Project, type State } from '../platform/api';
import { Duck } from '../platform/Duck';
import { NavIcon } from '../platform/icons';
import { useT } from '../platform/i18n';
import { ServiceIcon } from '../platform/ServiceIcon';
import { MiniRoute } from '../flows/MiniRoute';
import { nameOf, useOffered } from '../settings/Models';
import type { Hosts } from '../settings/HostOffer';
import type { Beat } from './firstRunBeats';
import { hasProcessFile, type ProcessFiles } from './FirstRunProject';
import { PipelinePreview, type Meet } from './FirstRunPipeline';

const CALM_DUCK = 96;
const FILE_HEIGHT = 260;
const SHOWN_DOCUMENTS = 12;
interface Document { path: string; format: string; state: string; reason: string }
interface Found { path: string; format: string; chunks: number; reason: string }

function useLoaded<T>(path: string | null, stamp = ''): T | null {
  const key = `${path ?? ''} ${stamp}`;
  const [loaded, setLoaded] = useState<{ key: string; value: T } | null>(null);
  useEffect(() => {
    if (!path) return undefined;
    let current = true;
    api<T>(path).then((value) => { if (current) setLoaded({ key, value }); }).catch(() => undefined);
    return () => { current = false; };
  }, [path, key]);
  return loaded && loaded.key === key ? loaded.value : null;
}

function Calm({ line }: { line: string }) {
  return (
    <div className="intro-calm">
      <span className="intro-calm-rings" aria-hidden="true"><span /><span /><span /></span>
      <Duck size={CALM_DUCK} className="intro-calm-duck" />
      <Text color="secondary">{line}</Text>
    </div>
  );
}

function Frame({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="intro-preview-frame">
      <span className="intro-overline">{title}</span>
      {children}
    </div>
  );
}

function Models({ connections }: { connections: Connection[] }) {
  const t = useT();
  const words = t.firstRun.onboard.preview;
  const [offered] = useOffered();
  if (!connections.length) return <Calm line={words.noModels} />;
  return (
    <ul className="intro-preview-rows">
      {connections.map((c) => {
        const spec = offered?.find((p) => p.id === c.provider);
        return (
          <li key={c.id}>
            <ServiceIcon icon={spec?.icon} name={spec ? nameOf(t, spec) : c.name} />
            <span className="intro-preview-text"><Text weight="semibold">{c.name}</Text><Text type="supporting" color="secondary">{c.models || (spec ? nameOf(t, spec) : c.runtime)}</Text></span>
            <Badge variant={c.ok ? 'green' : 'neutral'} label={c.ok ? words.replies : words.notChecked} />
          </li>
        );
      })}
    </ul>
  );
}

function ProjectShown({ project, read }: { project: Project; read: ProcessFiles | null }) {
  const words = useT().firstRun.onboard.preview;
  const hosts = useLoaded<Hosts>(project.repo_path ? `/sources/hosts?path=${encodeURIComponent(project.repo_path)}` : null);
  const file = read && hasProcessFile(read) ? read.files[read.main] ?? '' : '';
  return (
    <>
      <div className="intro-preview-project">
        <span className="intro-source-glyph"><NavIcon name="folder" /></span>
        <span className="intro-preview-text">
          <Text weight="semibold" size="lg">{project.name}</Text>
          {project.repo_path && <code className="intro-preview-path">{project.repo_path}</code>}
        </span>
      </div>
      <ul className="intro-preview-facts">
        {project.base_branch && <li><NavIcon name="branch" /><Text>{project.base_branch}</Text></li>}
        {(hosts?.remotes ?? []).map((one) => <li key={one.name}><NavIcon name="globe" /><Text>{one.host}</Text>{one.connection && <Badge variant="green" label={words.connected} />}</li>)}
      </ul>
      {file ? <CodeBlock code={file} language="yaml" title={read?.main} maxHeight={FILE_HEIGHT} width="100%" size="sm" /> : read && <Text type="supporting" color="secondary">{words.noProcessFile}</Text>}
    </>
  );
}

function KnowledgeShown({ project }: { project: Project }) {
  const words = useT().firstRun;
  const chosen = (project.knowledge_globs ?? '[]') !== '[]';
  const listed = useLoaded<{ documents: Document[] }>(chosen ? `/projects/${project.id}/knowledge/documents` : null, project.knowledge_globs);
  const offer = useLoaded<{ documents: { files: Found[] } }>(chosen ? null : `/projects/${project.id}/setup/knowledge`);
  const rows = chosen ? (listed?.documents ?? []).map((one) => ({ path: one.path, format: one.format, read: one.state === 'indexed', reason: one.reason })) : (offer?.documents.files ?? []).map((one) => ({ path: one.path, format: one.format, read: false, reason: one.reason }));
  const reasonOf = (reason: string) => Object.entries(words.knowledge.reasons).find(([key]) => key === reason)?.[1] ?? reason;
  if (!rows.length) return <Calm line={listed || offer ? words.onboard.preview.noDocuments : words.knowledge.looking} />;
  return (
    <>
      <Text type="supporting" color="secondary">{chosen ? words.onboard.preview.indexed(rows.filter((one) => one.read).length) : words.onboard.preview.willRead(rows.filter((one) => !one.reason).length)}</Text>
      <ul className="intro-preview-rows dense">
        {rows.slice(0, SHOWN_DOCUMENTS).map((one) => (
          <li key={one.path}>
            <NavIcon name="fileText" />
            <span className="intro-preview-text"><Text>{one.path}</Text></span>
            {one.reason ? <Text type="supporting" color="secondary">{reasonOf(one.reason)}</Text> : <Badge variant={one.read ? 'green' : 'neutral'} label={one.read ? words.onboard.preview.read : one.format.toUpperCase()} />}
          </li>
        ))}
      </ul>
      {rows.length > SHOWN_DOCUMENTS && <Text type="supporting" color="secondary">{words.onboard.preview.more(rows.length - SHOWN_DOCUMENTS)}</Text>}
    </>
  );
}

function Summary({ state, project }: { state: State; project: Project | undefined }) {
  const words = useT().firstRun.onboard.preview;
  const flow = state.pipelines.find((p) => p.id === project?.pipeline_id);
  return (
    <>
      <Models connections={state.connections} />
      {project && <div className="intro-preview-project"><span className="intro-source-glyph"><NavIcon name="folder" /></span><span className="intro-preview-text"><Text weight="semibold">{project.name}</Text><Text type="supporting" color="secondary">{flow ? flow.name : words.oneAgent}</Text></span></div>}
      {flow && <MiniRoute flow={flow} agents={state.agents} />}
    </>
  );
}

export function FirstRunPreview({ beat, state, project, read, meet }: { beat: Beat; state: State; project: Project | undefined; read: ProcessFiles | null; meet: Meet }) {
  const t = useT();
  const words = t.firstRun.onboard.preview;
  const body: Partial<Record<Beat, ReactNode>> = {
    model: <Models connections={state.connections} />,
    project: project ? <ProjectShown project={project} read={read} /> : <Calm line={words.noProject} />,
    knowledge: project ? <KnowledgeShown project={project} /> : <Calm line={words.noProject} />,
    pipeline: <PipelinePreview state={state} project={project} read={read} meet={meet} />,
    start: <Summary state={state} project={project} />,
  };
  return (
    <aside className={`intro-preview beat-${beat}`} aria-label={words.aria}>
      <Frame title={words.titles[beat]}>{body[beat]}</Frame>
    </aside>
  );
}
