import { useContext, useEffect, useState, type ReactNode } from 'react';
import { Badge } from '@astryxdesign/core/Badge';
import { ProgressBar } from '@astryxdesign/core/ProgressBar';
import { Text } from '@astryxdesign/core/Text';
import { workOf, type ChangeKind, type EpicWork, type ProjectState, type StateChange, type StatePart, type StatePage as KnownPage } from '../../../server/src/notify/projectState.shared';
import { Blob, lookOf } from '../agents/Blob';
import { DiagramFull, type DiagramPage } from '../knowledge/Diagram';
import { api, elapsed, shownState, taskRoute, type Project, type State, type Task, type WaitKind } from '../platform/api';
import { useNow } from '../platform/clock';
import { useT, type Dict } from '../platform/i18n';
import { NavIcon, type IconName } from '../platform/icons';
import { MEMORY_CHANGED } from '../platform/memoryList';
import { agoText } from '../platform/PullRow';
import { showPage, showView } from '../platform/route';
import { StatusMark } from '../platform/StatusMark';
import { ProjectBadge, ProjectsContext } from '../platform/projectBadge';
import { TitledPart } from '../platform/TitledPart';
import { GoalCard } from '../chat/LeadGoal';
import { useAcross } from '../platform/across';
import { AcrossSwitch } from './AcrossSwitch';
import { useForMe, useWaitCounts, WaitCount } from './Mine';
import { MeContext } from '../settings/People.ee';

const TICK_MS = 30_000;
const SHOWN_PARTS: StatePart[] = ['knowledge', 'changes'];
const CHANGES_SHOWN = 8;
const WAIT_TONES: Record<WaitKind, 'purple' | 'orange' | 'red' | 'blue'> = { repeated: 'red', stopped: 'red', question: 'blue', held: 'orange', accept: 'purple', start: 'blue' };
const CHANGE_ICONS: Record<ChangeKind, IconName> = { done: 'board', decision: 'memory', diagram: 'pipelines' };

interface Acts { openTask: (id: string) => void; openDiagram: (id: string) => void; projectId: string }
interface Props { project: Project; tasks: Task[]; state: State; onOpenTask: (id: string) => void; notify: (m: string) => void }

function useProjectState(projectId: string, doneKey: string, notify: (m: string) => void): ProjectState | null {
  const [got, setGot] = useState<ProjectState | null>(null);
  useEffect(() => {
    let live = true;
    const load = () => { api<ProjectState>(`/projects/${projectId}/state?parts=${SHOWN_PARTS.join(',')}`).then((s) => { if (live) setGot(s); }).catch((e: Error) => notify(e.message)); };
    load();
    window.addEventListener(MEMORY_CHANGED, load);
    return () => { live = false; window.removeEventListener(MEMORY_CHANGED, load); };
  }, [projectId, doneKey, notify]);
  return got?.project_id === projectId ? got : null;
}

function useDiagramOpener(projectId: string, notify: (m: string) => void) {
  const [open, setOpen] = useState<DiagramPage | null>(null);
  const openDiagram = (id: string) => { api<DiagramPage[]>(`/projects/${projectId}/memory`).then((pages) => setOpen(pages.find((p) => p.id === id) ?? null)).catch((e: Error) => notify(e.message)); };
  const shown = open && <DiagramFull page={open} notify={notify} onClose={() => setOpen(null)} />;
  return { openDiagram, shown };
}

export function StatePage(props: Props) {
  const across = useAcross('state') && props.state.projects.length > 1;
  return across ? <AllProjectsState state={props.state} onOpenTask={props.onOpenTask} notify={props.notify} /> : <ProjectStatePage {...props} />;
}

const waitingFirst = <W extends { work: { waiting: unknown[]; stuck: unknown[] } }>(works: W[]): W[] => [...works.filter(({ work }) => work.waiting.length + work.stuck.length > 0), ...works.filter(({ work }) => !work.waiting.length && !work.stuck.length)];

function AllProjectsState({ state, onOpenTask, notify }: Omit<Props, 'project' | 'tasks'>) {
  const t = useT();
  const works = state.projects.map((project) => ({ project, work: workOf(state.tasks, project.id) })).filter(({ work }) => work.total > 0 || work.epics.length > 0);
  const all = works.map(({ work }) => work);
  const sum = (count: (work: (typeof all)[number]) => number) => all.reduce((total, work) => total + count(work), 0);
  const done = sum((work) => work.done);
  const total = sum((work) => work.total);
  const acts: Acts = { openTask: onOpenTask, openDiagram: () => undefined, projectId: '' };
  const running = all.flatMap((work) => work.running);
  const me = useContext(MeContext);
  const [waits, onCount] = useWaitCounts();
  return (
    <main className="state-page">
      {state.projects.map((project) => <WaitCount key={project.id} tasks={state.tasks.filter((task) => task.project_id === project.id && !task.archived)} me={me} projectId={project.id} onCount={onCount} notify={notify} />)}
      <header className="state-top">
        <span className="state-title">
          <Text size="xl" weight="semibold">{t.across.stateTitle}</Text>
          <Text color="secondary">{t.across.stateSummary(works.length, done, total)}</Text>
        </span>
        <AcrossSwitch view="state" />
        {total > 0 && <span className="state-overall"><ProgressBar label={t.projectState.overall} isLabelHidden value={done} max={total} variant={done === total ? 'success' : 'accent'} /></span>}
      </header>
      {(state.goals ?? []).map((goal) => <GoalCard key={goal.id} goal={goal} notify={notify} />)}
      <Counts running={running.length} waits={waits} />
      <div className="state-column state-wide">
        {!works.length && <Text color="secondary">{t.projectState.noWork}</Text>}
        {waitingFirst(works).map(({ project, work }) => <WorkPart key={project.id} title={project.name} hint={t.projectState.summary(work.done, work.total)} epics={work.epics} loose={work.loose} state={state} acts={{ ...acts, projectId: project.id }} />)}
        {running.length > 0 && <AgentsNow running={running} state={state} slots={state.projects.reduce((slots, project) => slots + project.slots, 0)} acts={acts} />}
      </div>
    </main>
  );
}

function ProjectStatePage({ project, tasks, state, onOpenTask, notify }: Props) {
  const t = useT();
  const work = workOf(state.tasks, project.id);
  const doneKey = tasks.filter((task) => task.status === 'done').map((task) => task.id).join();
  const known = useProjectState(project.id, doneKey, notify);
  const { openDiagram, shown: diagram } = useDiagramOpener(project.id, notify);
  const acts: Acts = { openTask: onOpenTask, openDiagram, projectId: project.id };
  const { waits } = useForMe(tasks, useContext(MeContext), project.id, notify);
  const attention = [...work.stuck, ...work.waiting];
  return (
    <main className="state-page">
      <header className="state-top">
        <span className="state-title">
          <Text size="xl" weight="semibold">{t.projectState.title}</Text>
          <Text color="secondary">{project.name} · {t.projectState.summary(work.done, work.total)}</Text>
        </span>
        {state.projects.length > 1 && <AcrossSwitch view="state" />}
        {work.total > 0 && <span className="state-overall"><ProgressBar label={t.projectState.overall} isLabelHidden value={work.done} max={work.total} variant={work.done === work.total ? 'success' : 'accent'} /></span>}
      </header>
      {(state.goals ?? []).filter((goal) => goal.project_id === project.id).map((goal) => <GoalCard key={goal.id} goal={goal} notify={notify} />)}
      <Counts running={work.running.length} waits={waits} />
      <div className="state-grid">
        <div className="state-column">
          <WorkPart epics={work.epics} loose={work.loose} state={state} acts={acts} />
          {work.elsewhere.length > 0 && <Elsewhere epics={work.elsewhere} state={state} acts={acts} />}
          <Changes changes={known?.changes ?? null} acts={acts} />
        </div>
        <div className="state-column">
          {work.running.length > 0 && <AgentsNow running={work.running} state={state} slots={project.slots} acts={acts} />}
          {attention.length > 0 && <Attention rows={attention} acts={acts} />}
          <Exists knowledge={known?.knowledge ?? null} acts={acts} />
        </div>
      </div>
      {diagram}
    </main>
  );
}

function Counts({ running, waits }: { running: number; waits: number }) {
  const t = useT();
  const words = t.projectState;
  if (!running && !waits) return null;
  const tile = (key: keyof typeof words.counts, value: number, open: () => void) => (
    <button type="button" className={`state-count ${key}`} title={words.countsHint[key]} onClick={open}>
      <span className="state-count-label"><span className="state-dot" aria-hidden="true" /><Text type="supporting" color="secondary">{words.counts[key]}</Text></span>
      <Text size="xl" weight="semibold" hasTabularNumbers>{value}</Text>
    </button>
  );
  return (
    <div className="state-counts">
      {waits > 0 && tile('waiting', waits, () => showView('mine'))}
      {running > 0 && tile('running', running, () => showView('live'))}
    </div>
  );
}

function WaitBadge({ task }: { task: Task }) {
  const t = useT();
  const kind = task.waiting?.kind;
  return kind ? <Badge variant={WAIT_TONES[kind]} label={t.mine.kinds[kind].title} /> : null;
}

function TaskRow({ task, state, acts }: { task: Task; state: State; acts: Acts }) {
  const t = useT();
  const { stage, agent } = taskRoute(task, state);
  const tail = task.waiting ? <WaitBadge task={task} /> : task.status === 'running' ? <Text type="supporting" color="secondary" maxLines={1}>{agent?.name ?? stage?.name ?? ''}</Text> : null;
  return (
    <li>
      <button type="button" className="state-row" onClick={() => acts.openTask(task.id)}>
        <StatusMark status={task.status} label={t.status[task.status].title} />
        <span className="state-row-text"><Text maxLines={1}>{task.title}</Text></span>
        <ProjectBadge id={task.project_id} home={acts.projectId} />
        {tail}
      </button>
    </li>
  );
}

function TaskList({ tasks, state, acts }: { tasks: Task[]; state: State; acts: Acts }) {
  const t = useT();
  const open = tasks.filter((task) => task.status !== 'done');
  const done = tasks.filter((task) => task.status === 'done');
  return (
    <>
      {open.length > 0 && <ul className="state-rows">{open.map((task) => <TaskRow key={task.id} task={task} state={state} acts={acts} />)}</ul>}
      {done.length > 0 && (
        <details className="state-done">
          <summary><Text type="supporting" color="secondary">{t.projectState.doneFold(done.length)}</Text></summary>
          <ul className="state-rows">{done.map((task) => <TaskRow key={task.id} task={task} state={state} acts={acts} />)}</ul>
        </details>
      )}
    </>
  );
}

function EpicBlock({ work, state, acts }: { work: EpicWork<Task>; state: State; acts: Acts }) {
  const t = useT();
  const { epic, done, total, tasks } = work;
  const status = shownState(epic);
  return (
    <section className="state-epic">
      <header>
        <button type="button" className="state-epic-name" onClick={() => acts.openTask(epic.id)}>
          <StatusMark status={status} label={t.status[status].title} />
          <Text weight="semibold" maxLines={2}>{epic.title}</Text>
        </button>
        <ProjectBadge id={epic.project_id} home={acts.projectId} />
        <Text type="supporting" color="secondary" hasTabularNumbers>{t.projectState.epicDone(done, total)}</Text>
      </header>
      <ProgressBar label={t.board.epicTasks(done, total)} isLabelHidden value={done} max={Math.max(total, 1)} variant={total > 0 && done === total ? 'success' : 'accent'} />
      {total ? <TaskList tasks={tasks} state={state} acts={acts} /> : <Text type="supporting" color="secondary">{t.projectState.epicEmpty}</Text>}
    </section>
  );
}

function WorkPart({ epics, loose, state, acts, title, hint }: { epics: EpicWork<Task>[]; loose: Task[]; state: State; acts: Acts; title?: string; hint?: string }) {
  const t = useT();
  const words = t.projectState;
  return (
    <Part title={title ?? words.work} hint={hint ?? words.workHint}>
      {!epics.length && !loose.length && <Text color="secondary">{words.noWork}</Text>}
      {epics.map((one) => <EpicBlock key={one.epic.id} work={one} state={state} acts={acts} />)}
      {loose.length > 0 && (
        <section className="state-epic loose">
          <header><Text weight="semibold">{words.loose}</Text><Text type="supporting" color="secondary" hasTabularNumbers>{loose.length}</Text></header>
          <TaskList tasks={loose} state={state} acts={acts} />
        </section>
      )}
    </Part>
  );
}

function Elsewhere({ epics, state, acts }: { epics: EpicWork<Task>[]; state: State; acts: Acts }) {
  const t = useT();
  return (
    <Part title={t.projectState.elsewhere} hint={t.projectState.elsewhereHint}>
      {epics.map((one) => <EpicBlock key={one.epic.id} work={one} state={state} acts={acts} />)}
    </Part>
  );
}

function AgentsNow({ running, state, slots, acts }: { running: Task[]; state: State; slots: number; acts: Acts }) {
  const t = useT();
  const now = useNow(TICK_MS, running.length > 0);
  const words = t.projectState;
  return (
    <Part title={words.agents} hint={words.agentsHint(running.length, slots)}>
      <ul className="state-rows">
        {running.map((task) => {
          const { stage, agent } = taskRoute(task, state);
          return (
            <li key={task.id}>
              <button type="button" className="state-row state-agent" onClick={() => acts.openTask(task.id)}>
                {agent ? <Blob look={lookOf(agent)} size={22} busy saying={task.activity} /> : <StatusMark status="running" label={t.status.running.title} />}
                <span className="state-row-text">
                  <Text weight="medium" maxLines={1}>{agent?.name ?? words.dock}</Text>
                  <span className="state-agent-task"><Text type="supporting" maxLines={1}>{task.title}</Text><ProjectBadge id={task.project_id} home={acts.projectId} /></span>
                  <Text type="supporting" color="secondary" maxLines={1}>{[stage?.name, elapsed(task.run_started, now, t), task.activity].filter(Boolean).join(' · ')}</Text>
                </span>
              </button>
            </li>
          );
        })}
      </ul>
    </Part>
  );
}

function Attention({ rows, acts }: { rows: Task[]; acts: Acts }) {
  const t = useT();
  const projects = useContext(ProjectsContext);
  return (
    <Part title={t.projectState.attention}>
      <ul className="state-rows">
        {rows.map((task) => (
          <li key={task.id}>
            <button type="button" className="state-row" onClick={() => acts.openTask(task.id)}>
              <StatusMark status={task.status} label={t.status[task.status].title} />
              <span className="state-row-text"><Text maxLines={2}>{task.title}</Text>{task.project_id !== acts.projectId && <Text type="supporting" color="secondary" maxLines={1}>{projects.find((one) => one.id === task.project_id)?.name}</Text>}</span>
              <WaitBadge task={task} />
            </button>
          </li>
        ))}
      </ul>
    </Part>
  );
}

function PageRow({ page, tail, icon, onOpen }: { page: KnownPage; tail: ReactNode; icon: IconName; onOpen: () => void }) {
  return (
    <li>
      <button type="button" className="state-row" onClick={onOpen}>
        <span className="state-icon" aria-hidden="true"><NavIcon name={icon} /></span>
        <span className="state-row-text"><Text maxLines={2}>{page.title}</Text></span>
        {tail}
      </button>
    </li>
  );
}

function Exists({ knowledge, acts }: { knowledge: ProjectState['knowledge'] | null; acts: Acts }) {
  const t = useT();
  const now = useNow(TICK_MS);
  const words = t.projectState;
  const ago = (at: number) => <Text type="supporting" color="secondary">{agoText(at, now, t)}</Text>;
  if (!knowledge) return <Part title={words.exists} hint={words.existsHint}><Text color="secondary">{t.common.loading}</Text></Part>;
  const { plan, areas, decisions, decisions_total: total, diagrams } = knowledge;
  const empty = !plan && !areas.length && !decisions.length && !diagrams.length;
  const page = (id: string) => () => showPage(acts.projectId, id);
  return (
    <Part title={words.exists} hint={words.existsHint}>
      {empty && <Text color="secondary">{words.knowledgeNone}</Text>}
      {plan && <ul className="state-rows"><PageRow page={plan} icon="memory" tail={ago(plan.updated)} onOpen={page(plan.id)} /></ul>}
      {areas.length > 0 && <Group title={words.areas}>{areas.map((area) => <PageRow key={area.id} page={area} icon="customize" tail={<Text type="supporting" color="secondary">{words.areaPages(area.pages)}</Text>} onOpen={page(area.id)} />)}</Group>}
      {decisions.length > 0 && (
        <Group title={words.decisions}>
          {decisions.map((d) => <PageRow key={d.id} page={d} icon="check" tail={ago(d.updated)} onOpen={page(d.id)} />)}
          {total > decisions.length && <li><button type="button" className="link state-more" onClick={() => showView('memory')}>{words.allDecisions(total)}</button></li>}
        </Group>
      )}
      {diagrams.length > 0 && (
        <div className="state-group">
          <Text type="supporting" weight="semibold" color="secondary">{words.diagrams}</Text>
          <div className="state-diagrams">
            {diagrams.map((d) => (
              <button key={d.id} type="button" className="state-diagram" aria-label={words.diagramOpen(d.title)} onClick={() => acts.openDiagram(d.id)}>
                <span className="state-diagram-mark" aria-hidden="true"><NavIcon name="pipelines" /></span>
                <Text weight="medium" maxLines={2}>{d.title}</Text>
                <Text type="supporting" color="secondary">{agoText(d.updated, now, t)}</Text>
                <span className="state-diagram-expand" aria-hidden="true"><NavIcon name="expand" /></span>
              </button>
            ))}
          </div>
        </div>
      )}
    </Part>
  );
}

const changeLabel = (t: Dict, change: StateChange) => (change.kind === 'diagram' && change.fresh ? t.projectState.diagramDrawn : t.projectState.changeKinds[change.kind]);

function Changes({ changes, acts }: { changes: StateChange[] | null; acts: Acts }) {
  const t = useT();
  const now = useNow(TICK_MS);
  const [all, setAll] = useState(false);
  const words = t.projectState;
  const shown = all ? changes : changes?.slice(0, CHANGES_SHOWN);
  const more = (changes?.length ?? 0) - (shown?.length ?? 0);
  const open = (change: StateChange) => (change.kind === 'done' ? acts.openTask(change.id) : change.kind === 'diagram' ? acts.openDiagram(change.id) : showPage(acts.projectId, change.id));
  return (
    <Part title={words.changed} hint={words.changedHint}>
      {changes === null && <Text color="secondary">{t.common.loading}</Text>}
      {changes?.length === 0 && <Text color="secondary">{words.changedNone}</Text>}
      <ol className="state-changes">
        {shown?.map((change) => (
          <li key={`${change.kind}:${change.id}`} className={`state-change-${change.kind}`}>
            <button type="button" className="state-row" onClick={() => open(change)}>
              <span className="state-icon" aria-hidden="true"><NavIcon name={CHANGE_ICONS[change.kind]} /></span>
              <span className="state-row-text">
                <Text type="supporting" color="secondary">{changeLabel(t, change)}</Text>
                <Text maxLines={2}>{change.title}</Text>
              </span>
              <Text type="supporting" color="secondary">{agoText(change.at, now, t)}</Text>
            </button>
          </li>
        ))}
      </ol>
      {more > 0 && <button type="button" className="link state-more" onClick={() => setAll(true)}>{words.changedMore(more)}</button>}
    </Part>
  );
}

function Group({ title, children }: { title: string; children: ReactNode }) {
  return (
    <div className="state-group">
      <Text type="supporting" weight="semibold" color="secondary">{title}</Text>
      <ul className="state-rows">{children}</ul>
    </div>
  );
}

function Part({ title, hint, children }: { title: string; hint?: string; children: ReactNode }) {
  return <TitledPart className="state-part" title={title} {...(hint ? { hint } : {})}>{children}</TitledPart>;
}
