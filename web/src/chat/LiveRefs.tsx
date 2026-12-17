import type { MarkdownInlinePlugin } from '@astryxdesign/core/Markdown';
import { createContext, useContext, useEffect, useMemo, useState, type ReactNode } from 'react';
import type { PullRefs, PullShown } from '../../../server/src/shapes/pulls.shared';
import { command, shownState, type Project, type Task } from '../platform/api';
import { useT } from '../platform/i18n';
import { PullStateIcon } from '../platform/PullRow';
import { showTask } from '../platform/route';
import { ServiceMark } from '../platform/ServiceIcon';
import { StatusMark } from '../platform/StatusMark';
import { PULLS_CHANGED } from '../projects/PullRequests';
import { liveRefOf, REF_PATTERN, type Known, type LiveRef } from '../../../server/src/hosting/liveRefs.shared';

interface Refs { projectId: string; known: Known; byId: Map<string, Task> }
const RefsContext = createContext<Refs | null>(null);
const NO_REFS: PullRefs = { pulls: [], repos: [] };
const HOSTS_WITH_MARK = new Set(['github', 'gitlab']);

export function LiveRefsProvider({ project, tasks, children }: { project: Pick<Project, 'id'> | undefined; tasks: Task[]; children: ReactNode }) {
  const projectId = project?.id ?? '';
  const [refs, setRefs] = useState<PullRefs>(NO_REFS);
  useEffect(() => {
    if (!projectId) return undefined;
    let alive = true;
    const load = () => { command<PullRefs>('pull.refs', { project_id: projectId }).then((got) => { if (alive) setRefs(got); }, () => undefined); };
    load();
    window.addEventListener(PULLS_CHANGED, load);
    return () => { alive = false; window.removeEventListener(PULLS_CHANGED, load); };
  }, [projectId]);
  const value = useMemo<Refs>(() => ({ projectId, known: { ...refs, tasks }, byId: new Map(tasks.map((task) => [task.id, task])) }), [projectId, refs, tasks]);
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

function RefChip({ found, text }: { found: LiveRef | null; text: string }) {
  if (!found) return <>{text}</>;
  if (found.kind === 'task') return <TaskRefChip id={found.id} />;
  return <HostRefChip found={found} />;
}

export function useRefPlugins(): MarkdownInlinePlugin[] | undefined {
  const refs = useContext(RefsContext);
  return useMemo(() => (refs ? [{
    pattern: REF_PATTERN,
    render: (match: RegExpMatchArray, key: string) => <RefChip key={key} found={liveRefOf(match, refs.known)} text={match[0]} />,
  }] : undefined), [refs]);
}
