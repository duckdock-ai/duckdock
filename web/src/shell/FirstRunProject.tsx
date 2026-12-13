import { useState } from 'react';
import { Button } from '@astryxdesign/core/Button';
import type { Project, ServiceConnection } from '../platform/api';
import { CodeHosts, hostsView } from '../settings/HostOffer';
import { NavIcon, type IconName } from '../platform/icons';
import { useT } from '../platform/i18n';
import { ProjectForm, SOURCES, type Source } from '../projects/Modals';

const SOURCE_ICON: Record<Source, IconName> = { folder: 'folder', github: 'branch', url: 'link', own: 'fileText' };

export function ProjectStep({ project, connections, onCreated, onNext, notify }: { project: Project | undefined; connections: ServiceConnection[]; onCreated: (id: string) => void; onNext: () => void; notify: (m: string) => void }) {
  const t = useT();
  const [source, setSource] = useState<Source>('folder');
  if (project) {
    return (
      <>
        <div className="intro-card intro-working">
          <span className="intro-chip ok"><NavIcon name="check" />{t.firstRun.hasProject(project.name)}</span>
          <div className="intro-actions"><Button variant="primary" label={t.firstRun.continue} onClick={onNext} /></div>
        </div>
        <CodeHosts connections={connections} notify={notify} />
      </>
    );
  }
  return (
    <>
      <CodeHosts connections={connections} notify={notify} />
      <div className="intro-sources" role="radiogroup" aria-label={t.firstRun.sourcesAria}>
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
