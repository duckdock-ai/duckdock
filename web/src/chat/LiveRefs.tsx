import type { MarkdownInlinePlugin } from '@astryxdesign/core/Markdown';
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { PullRefs, PullShown } from '../../../server/src/shapes/pulls.shared';
import { command, shownState, type Project, type Task } from '../platform/api';
import { useT } from '../platform/i18n';
import { PullStateIcon } from '../platform/PullRow';
import { showPage, showTask } from '../platform/route';
import { showFile } from '../platform/FileRef';
import { NavIcon } from '../platform/icons';
import { madeAnything, useTaskOutputs } from './taskOutputs';
import { madeViewed } from './taskPictures';
import { PicturePreviews, PictureThumbs } from '../platform/PictureTiles';
import type { OutputPage, TaskOutputs } from '../../../server/src/chat/outputs.shared';
import { ServiceMark } from '../platform/ServiceIcon';
import { StatusMark } from '../platform/StatusMark';
import { PULLS_CHANGED } from '../projects/PullRequests';
import { liveRefOf, REF_PATTERN, type Known, type LiveRef } from '../../../server/src/hosting/liveRefs.shared';
import { useMemoryList } from '../platform/memoryList';

interface Refs { projectId: string; known: Known; byId: Map<string, Task>; notify: (m: string) => void }
const RefsContext = createContext<Refs | null>(null);
const NO_REFS: PullRefs = { pulls: [], repos: [] };
const HOSTS_WITH_MARK = new Set(['github', 'gitlab']);

export function LiveRefsProvider({ project, tasks, notify, children }: { project: Pick<Project, 'id'> | undefined; tasks: Task[]; notify: (m: string) => void; children: ReactNode }) {
  const projectId = project?.id ?? '';
  const [refs, setRefs] = useState<PullRefs>(NO_REFS);
  useEffect(() => {
    if (!projectId) return undefined;
    let alive = true;
    const load = () => { command<PullRefs>('pull.refs', { project_id: projectId }).then((got) => { if (alive) setRefs(got); }, (e: Error) => { if (alive) notify(e.message); }); };
    load();
    window.addEventListener(PULLS_CHANGED, load);
    return () => { alive = false; window.removeEventListener(PULLS_CHANGED, load); };
  }, [projectId, notify]);
  const pages = useMemoryList(projectId);
  const value = useMemo<Refs>(() => ({ projectId, known: { ...refs, tasks, pages: (pages ?? []).map(({ id, title, kind }) => ({ id, title, kind })) }, byId: new Map(tasks.map((task) => [task.id, task])), notify }), [projectId, refs, tasks, pages, notify]);
  return <RefsContext.Provider value={value}>{children}</RefsContext.Provider>;
}

export function useLivePulls(): PullShown[] {
  return useContext(RefsContext)?.known.pulls ?? NO_REFS.pulls;
}

function HostMark({ host }: { host: string }) {
  return HOSTS_WITH_MARK.has(host) ? <ServiceMark icon={host} name={host} /> : null;
}

export function CheckDot({ pull }: { pull: Pick<PullShown, 'checks'> }) {
  const t = useT();
  if (!pull.checks) return null;
  return <span className={`ref-checks ${pull.checks}`} role="img" aria-label={t.pulls.checks[pull.checks]} title={t.pulls.checks[pull.checks]} />;
}

export function PullRefChip({ pull, label }: { pull: PullShown; label?: string }) {
  return <HostRefChip found={{ kind: 'pull', label: label ?? `#${pull.number}`, url: pull.url, host: pull.host, pull }} />;
}

function HostRefChip({ found }: { found: Extract<LiveRef, { url: string }> }) {
  const t = useT();
  const { pull } = found;
  const said = [found.label, pull?.title, pull ? t.pulls.states[pull.state] : '', pull?.checks ? t.pulls.checks[pull.checks] : ''].filter(Boolean).join(' · ');
  return (
    <a className={`ref-chip ${found.kind}`} href={found.url} target="_blank" rel="noreferrer" title={said} aria-label={said}>
      <HostMark host={found.host} />
      <span className="ref-label">{found.label}</span>
      {pull && found.kind === 'pull' && <span className={`ref-state ${pull.state}`}><PullStateIcon pull={pull} />{t.pulls.states[pull.state]}</span>}
      {pull && <CheckDot pull={pull} />}
    </a>
  );
}

export function TaskRefChip({ id }: { id: string }) {
  const t = useT();
  const refs = useContext(RefsContext);
  const task = refs?.byId.get(id);
  if (!task || !refs) return null;
  const state = shownState(task);
  return (
    <button type="button" className="ref-chip task" title={`${task.title} · ${t.status[state].title}`} onClick={() => showTask(refs.projectId, id)}>
      <StatusMark status={state} label={t.status[state].title} />
      <span className="ref-label">{task.title}</span>
    </button>
  );
}

const DIAGRAM = 'diagram';
const fileName = (path: string) => path.split('/').filter(Boolean).at(-1) ?? path;

export function PageRefChip({ page, projectId }: { page: OutputPage; projectId: string }) {
  return (
    <button type="button" className="ref-chip page" title={page.title} onClick={() => showPage(projectId, page.id)}>
      <NavIcon name={page.kind === DIAGRAM ? 'pipelines' : 'memory'} />
      <span className="ref-label">{page.title}</span>
    </button>
  );
}

export function FileRefChip({ path, copy }: { path: string; copy: string }) {
  return (
    <button type="button" className="ref-chip file" title={path} onClick={() => showFile(path, copy)}>
      <NavIcon name="file" />
      <span className="ref-label">{fileName(path)}</span>
    </button>
  );
}

type MadeTask = Pick<Task, 'id' | 'updated' | 'project_id' | 'worktree'>;
export function MadeChips({ made, task, previews = false }: { made: TaskOutputs; task: MadeTask; previews?: boolean }) {
  if (!madeAnything(made)) return null;
  const pictures = madeViewed(task, made);
  const files = made.files.filter((path) => !pictures.some((picture) => picture.path === path));
  const copy = task.worktree ? task.id : '';
  return (
    <>
      {previews ? <PicturePreviews files={pictures} /> : <PictureThumbs files={pictures} />}
      {(made.pages.length > 0 || files.length > 0) && (
        <span className="made-chips">
          {made.pages.map((page) => <PageRefChip key={page.id} page={page} projectId={task.project_id} />)}
          {files.map((path) => <FileRefChip key={path} path={path} copy={copy} />)}
        </span>
      )}
    </>
  );
}

const notNamedIn = (made: TaskOutputs, said: string): TaskOutputs => ({ pages: made.pages.filter((page) => !said.includes(page.id)), files: made.files.filter((path) => !said.includes(path)), pictures: made.pictures.filter((picture) => !said.includes(picture.path)) });

export function TaskMade({ task, said = '', notify }: { task: MadeTask; said?: string; notify: (m: string) => void }) {
  const made = useTaskOutputs([task], notify)(task.id);
  return <MadeChips made={notNamedIn(made, said)} task={task} />;
}

function TaskRefWithMade({ id, said }: { id: string; said: string }) {
  const refs = useContext(RefsContext);
  const task = refs?.byId.get(id);
  return <><TaskRefChip id={id} />{refs && task && <TaskMade task={task} said={said} notify={refs.notify} />}</>;
}

function RefChip({ found, text, said }: { found: LiveRef | null; text: string; said: string }) {
  const projectId = useContext(RefsContext)?.projectId ?? '';
  if (!found) return <>{text}</>;
  if (found.kind === 'task') return <TaskRefWithMade id={found.id} said={said} />;
  if (found.kind === 'page') return <PageRefChip page={found.page} projectId={projectId} />;
  return <HostRefChip found={found} />;
}

export function useRefPlugins(): MarkdownInlinePlugin[] | undefined {
  const refs = useContext(RefsContext);
  return useMemo(() => (refs ? [{
    pattern: REF_PATTERN,
    render: (match: RegExpMatchArray, key: string) => <RefChip key={key} found={liveRefOf(match, refs.known)} text={match[0]} said={match.input ?? ''} />,
  }] : undefined), [refs]);
}
