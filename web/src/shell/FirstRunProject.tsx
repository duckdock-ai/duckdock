import { type Project, type ServiceConnection } from '../platform/api';
import { NavIcon } from '../platform/icons';
import { useT } from '../platform/i18n';
import { hostsView } from '../settings/HostOffer';
import { NewProjectForm } from '../projects/NewProject';
import { IntroRow } from './IntroRow';

type Notify = (m: string) => void;
interface Props { project: Project | undefined; connections: ServiceConnection[]; onCreated: (id: string) => void; onDone: (projectId: string) => void; notify: Notify }

export function ProjectScreen({ project, connections, onCreated, onDone, notify }: Props) {
  const words = useT().firstRun.project;
  return (
    <>
      {project && (
        <div className="intro-card intro-rows" role="list">
          <IntroRow glyph={<span className="intro-source-glyph"><NavIcon name="chat" /></span>} name={words.current(project.name)} line={words.currentLine} state={{ busy: false, isDisabled: false, n: 0 }} onPick={() => onDone(project.id)} />
        </div>
      )}
      <div className="intro-card intro-project">
        <NewProjectForm connections={connections} hosts={hostsView(connections, notify)} notify={notify} onCreated={onCreated} onDone={onDone} />
      </div>
    </>
  );
}
