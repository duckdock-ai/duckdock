import { pointMark } from '../platform/AgentPointer';
import { contextMark } from '../../../server/src/chat/contextItems.shared';
import { TaskWatchers } from '../settings/People.ee';
import { cameTo, followedLink, leftTasks, TaskTrail } from './TaskTrail';
import { PluginGuard, useSlot } from '../platform/slots';
import { BranchFact } from './BranchFact';
import { AddLine } from './AddLine';
import { TaskBriefLines } from './TaskBriefLines';
import { TaskSpend } from '../projects/Spend';
import { TaskOutcome } from './TaskOutcome';
import { Fragment, useEffect, useMemo, useRef, useState, type RefObject } from 'react';
import { FileScopeProvider } from '../platform/FileRef';
import { PictureScope } from '../platform/pictureScope';
import { scopeTasks, usePicturesOf } from '../chat/taskPictures';
import { Review } from '../projects/Review';
import { DecisionBar } from './DecisionBar';
import { TaskDecisions } from './TaskDecisions';
import { CallLinks, StartValues } from './StartValues';
import { TaskComments } from './TaskComments';
import { formOf } from '../flows/StartFormEditor';
import { fieldsOf, missingOf, SchemaForm, startingValues, type FieldValues } from '../platform/SchemaForm';
import { discussTask, TaskMenu, type Act } from './taskActions';
import { AutonomyField } from './AutonomyField';
import { AccessField } from './AccessField';
import { sendingAccept } from '../platform/held';
import { tokensText, tokensDetail, tokensOf } from '../platform/PulseNote';
import { TaskKnowledge } from './TaskKnowledge';
import { TaskDiagrams } from './TaskDiagrams';
import { NowBar } from './NowBar';
import { FirstBrief, firstBrief } from './TaskBrief';
import { GlanceMore, useGlance, useGlanceText } from './TaskGlance';
import { neighbour } from './shownTasks';
import { NavIcon } from '../platform/icons';
import { RunStrip, RunView } from './RunView';
import { useMergeState, useTaskFact } from './MergeNote';
import { heldBy, ReleaseTasks } from './Release';
import { usePageMentions } from './pageMentions';
import { EpicTaskLinks } from './TaskLinks';
import { useAcceptLabel } from './Acceptance';
import { PullRow } from '../platform/PullRow';
import { WatchFact } from './WatchLine';
import { ask } from '../platform/confirm';
import { PropField, schemaOf, valuesOf } from '../platform/props';
import { SkillPicker, parseSkills } from '../platform/SkillPicker';
import { PagePicker } from '../platform/PagePicker';
import { Button } from '@astryxdesign/core/Button';
import { StatusMark } from '../platform/StatusMark';
import { Markdown } from '@astryxdesign/core/Markdown';
import { MARKDOWN_PARTS } from '../platform/Formula';
import { TaskReport } from './TaskReport';
import { Account } from './Account';
import { TaskThread } from './TaskThread';
import { TaskMadePart } from './TaskMadePart';
import { inheritedSkills, WorkPlace } from './TaskContext';
import { DIFF_TAB, onTaskTab, takeAskedTab, THREAD_TAB } from '../platform/taskTab';
import { catchUpItem, CatchUpNote } from './CatchUp';
import { Kbd } from '@astryxdesign/core/Kbd';
import { DropdownMenu, type DropdownMenuOption } from '@astryxdesign/core/DropdownMenu';
import { Tab, TabList } from '@astryxdesign/core/TabList';
import { Text } from '@astryxdesign/core/Text';
import { shownStatusOf } from './StatusLine';
import { HeldBar, lacksModelTool, QuestionBar, StoppedBar } from './WaitBars';
import { ModelTool } from '../platform/ModelTool';
import { agentLine, api, BRIEF_FIELDS, type BriefField, tellTask, criteriaOf, isEpic, isStopped, reportOf, needsOf, epicProgress, onTaskEvent, routeBody, routeValue, taskRoute, type Project, type State, type Artifact, type Task, type TaskEvent } from '../platform/api';
import { useT, type Dict } from '../platform/i18n';
import { PickField, type Choice } from '../platform/PickList';
import { MiniRoute } from '../flows/MiniRoute';
import { Blob, lookOf } from '../agents/Blob';
import { showTask } from '../platform/route';
import { useWaitReason } from './waitReason';
import { KnowledgeEditor } from '../knowledge/KnowledgeEditor';
import { Resizer } from '../platform/Resizer';
import { copySourceOf, reasonOf } from './decision';
import { useTaskReplay, type TaskReplay } from './taskReplay';
import { briefKey } from './briefKeys';
import { fieldMark, ReplayNote, typedOf, typedText } from '../platform/drafts';

interface Props { task: Task; project: Project; state: State; arriving: boolean; onArrived: () => void; onOpen: (id: string) => void; onClose: () => void; notify: (m: string) => void }

function Criteria({ task, onChange }: { task: Task; onChange: (criteria: { text: string; done: boolean }[]) => void }) {
  const t = useT();
  const list = criteriaOf(task);
  const said = reportOf(task).work?.criteria ?? [];
  const claim = (text: string) => said.find((c) => c.text.trim().toLowerCase() === text.trim().toLowerCase());
  return (
    <div className="criteria">
      {list.map((c, i) => (
        <label key={i} className={`criterion${c.done ? ' done' : ''}`}>
          <input type="checkbox" checked={c.done} onChange={() => onChange(list.map((x, at) => (at === i ? { ...x, done: !x.done } : x)))} />
          <span>{c.text}{claim(c.text) && <small className={`claim${claim(c.text)?.met ? ' met' : ' unmet'}`}>{t.task.claim(claim(c.text)?.met === true)}{claim(c.text)?.evidence ? ` — ${claim(c.text)?.evidence}` : ''}</small>}</span>
          <button type="button" className="need-remove" aria-label={t.task.criterionRemove} onClick={(e) => { e.preventDefault(); onChange(list.filter((_, at) => at !== i)); }}>×</button>
        </label>
      ))}
      {!list.length && <Text type="supporting" color="secondary">{t.task.criteriaNone}</Text>}
      <AddLine label={t.task.criterionAdd} hint={t.task.criterionHint} onAdd={(text) => onChange([...list, { text, done: false }])} />
    </div>
  );
}

function EpicTasks({ epic, state, onAdd }: { epic: Task; state: State; onAdd: (title: string) => void }) {
  const t = useT();
  const { tasks, done } = epicProgress(epic, state.tasks);
  return (
    <div className="criteria">
      {tasks.length > 0 && <Text type="supporting" color="secondary">{t.task.epicDone(done, tasks.length)}</Text>}
      <EpicTaskLinks epic={epic} tasks={tasks} projects={state.projects} />
      <AddLine label={t.task.epicAdd} hint={t.task.epicAddHint} onAdd={onAdd} />
    </div>
  );
}

function Needs({ task, state, onChange }: { task: Task; state: State; onChange: (needs: string[]) => void }) {
  const t = useT();
  const needs = needsOf(task);
  const others = state.tasks.filter((x) => x.id !== task.id && !x.archived);
  const after = others.filter((x) => needsOf(x).includes(task.id));
  const projectOf = (x: Task) => (x.project_id === task.project_id ? '' : state.projects.find((p) => p.id === x.project_id)?.name ?? '');
  const link = (x: Task) => <button type="button" className="link" onClick={() => showTask(x.project_id, x.id)}>{projectOf(x) && <span className="need-project">{projectOf(x)}</span>}{x.title}</button>;
  return (
    <div className="needs">
      {needs.map((id) => {
        const other = state.tasks.find((x) => x.id === id);
        return (
          <span key={id} className={`need${!other || other.status === 'done' ? ' met' : ''}${other && isStopped(other) ? ' stopped' : ''}`}>
            {other ? <><StatusMark status={other.status} label={t.status[other.status].title} />{link(other)}</> : <Text type="supporting" color="secondary">{t.task.needDone}</Text>}
            <button type="button" className="need-remove" aria-label={t.task.needRemove} onClick={() => onChange(needs.filter((x) => x !== id))}>×</button>
            {other && isStopped(other) && <span className="need-why"><Text type="supporting" color="secondary">{t.task.needStopped(reportOf(other).held?.text ?? '')}</Text></span>}
          </span>
        );
      })}
      <PickField
        adds label={t.task.needAdd} hint={t.task.needHint} placeholder={`+ ${t.task.needAdd}`} value=""
        options={others.filter((x) => !needs.includes(x.id) && x.status !== 'done' && !isEpic(x)).sort((a, b) => projectOf(a).localeCompare(projectOf(b))).map((x) => ({ value: x.id, label: x.title, hint: [...new Set([projectOf(x), t.status[x.status].title, taskRoute(x, state).stage?.name ?? ''])].filter(Boolean).join(' · '), mark: <StatusMark status={x.status} label={t.status[x.status].title} /> }))}
        onPick={(v) => onChange([...needs, v])}
      />
      {after.length > 0 && <span className="needs-after"><Text type="supporting" color="secondary">{t.task.neededBy}</Text>{after.map((x) => <Fragment key={x.id}>{link(x)}</Fragment>)}</span>}
    </div>
  );
}

const NO_EPIC = '-';
const HEAD_BLOB = 20;

function TaskAgent({ task, state }: Pick<Props, 'task' | 'state'>) {
  const agent = state.agents.find((one) => one.id === task.agent_id);
  if (!agent) return null;
  return <span className="task-agent" title={agentLine(agent, state.runtimes)}><Blob look={lookOf(agent)} size={HEAD_BLOB} busy={task.status === 'running'} />{agent.name}</span>;
}
const ROUTE_BLOB = 28;

const WIDE_KEY = 'duckdock.task.wide';
const RAIL_KEY = 'duckdock.task.props';
const ON = 'on';
const OFF = 'off';
const OVERVIEW = 'overview';
const DRAWER_WIDTH = 860;
const inDialog = (el: EventTarget | null) => el instanceof Element && el.closest('dialog, [role="dialog"]') !== null;
const typingIn = (el: EventTarget | null) => el instanceof HTMLElement && (el.isContentEditable || ['INPUT', 'TEXTAREA', 'SELECT'].includes(el.tagName));

interface Shape { wide: boolean; onWide: (on: boolean) => void; rail: boolean; onRail: (on: boolean) => void }
function useTaskKeys({ task, onOpen, onClose }: Pick<Props, 'task' | 'onOpen' | 'onClose'>) {
  const step = (by: 1 | -1) => { const next = neighbour(task.id, by); if (next) { leftTasks(); onOpen(next); } };
  useEffect(() => {
    const key = (e: KeyboardEvent) => {
      if (e.defaultPrevented || inDialog(e.target)) return;
      if (e.key === 'Escape' && !typingIn(e.target)) onClose();
      else if (e.altKey && e.key === 'ArrowUp') { e.preventDefault(); step(-1); }
      else if (e.altKey && e.key === 'ArrowDown') { e.preventDefault(); step(1); }
    };
    window.addEventListener('keydown', key);
    return () => window.removeEventListener('keydown', key);
  });
  return step;
}

const keyed = (keys: string) => <Kbd keys={keys} />;

function useViewItems({ task, wide, onWide, rail, onRail, onOpen, onClose, notify }: Pick<Props, 'task' | 'onOpen' | 'onClose' | 'notify'> & Shape): DropdownMenuOption[] {
  const t = useT();
  const step = useTaskKeys({ task, onOpen, onClose });
  return [
    { label: wide ? t.task.panelNarrow : t.task.panelWide, onClick: () => onWide(!wide) },
    { label: rail ? t.task.propsHide : t.task.propsShow, onClick: () => onRail(!rail) },
    { label: t.memory.copyLink, onClick: () => { void navigator.clipboard.writeText(window.location.href).then(() => notify(t.memory.linkCopied)); } },
    { label: t.task.panelPrev, endContent: keyed('alt+up'), onClick: () => step(-1) },
    { label: t.task.panelNext, endContent: keyed('alt+down'), onClick: () => step(1) },
  ];
}

function useTaskEvents(taskId: string) {
  const [loaded, setLoaded] = useState(false);
  const [failed, setFailed] = useState(false);
  const [events, setEvents] = useState<TaskEvent[]>([]);
  useEffect(() => {
    api<TaskEvent[]>(`/tasks/${taskId}/events`).then((list) => { setEvents(list); setLoaded(true); }).catch(() => setFailed(true));
    return onTaskEvent((e) => {
      if (e.task_id === taskId) setEvents((list) => (list.some((x) => x.id === e.id) ? list : [...list, e]));
    });
  }, [taskId]);
  return { events, loaded, failed };
}

function useShots(task: Task): Artifact[] {
  const [shots, setShots] = useState<Artifact[]>([]);
  useEffect(() => {
    api<Artifact[]>(`/tasks/${task.id}/artifacts`).then(setShots).catch(() => {});
  }, [task.id, task.status, task.heartbeat]);
  return shots;
}

function TaskTitle({ task, editable, typed, act }: { task: Task; editable: boolean; typed: string | undefined; act: Act }) {
  const t = useT();
  if (typed !== undefined) return <div className="task-title" {...fieldMark('title')}>{typed}</div>;
  return (
    <div
      {...fieldMark('title')} className="task-title" role="textbox" aria-label={t.common.name} aria-multiline="false" spellCheck={false}
      contentEditable={editable ? 'plaintext-only' : false} suppressContentEditableWarning
      onBlur={(e) => { const next = (e.currentTarget.textContent ?? '').replace(/\s+/g, ' ').trim(); if (!next) e.currentTarget.textContent = task.title; else if (next !== task.title) act(api(`/tasks/${task.id}`, 'PATCH', { title: next })); }}
      onKeyDown={(e) => { if (e.key === 'Enter') { e.preventDefault(); e.currentTarget.blur(); } }}
    >{task.title}</div>
  );
}

function routeChoices(state: State, project: Project, t: Dict): Choice[] {
  return [
    ...state.pipelines.map((p) => ({ value: `p:${p.id}`, label: p.name, icon: 'pipelines' as const, group: t.task.pickPipelines, hint: [t.pipelines.stageCount(p.stages.length), project.pipeline_id === p.id ? t.pipelines.defaultIn(project.name) : ''].filter(Boolean).join(' · '), body: <MiniRoute flow={p} agents={state.agents} /> })),
    ...state.agents.map((a) => ({ value: `a:${a.id}`, label: a.name, group: t.task.pickAgents, hint: agentLine(a, state.runtimes), mark: <Blob look={lookOf(a)} size={ROUTE_BLOB} /> })),
  ];
}

function WorkProps({ task, project, state, act }: Pick<Props, 'task' | 'project' | 'state'> & { act: Act }) {
  const t = useT();
  const inherited = inheritedSkills(task, state);
  return (
    <>
      <div className="prop" {...pointMark('field', contextMark('route'))}><dt>{t.task.propRoute}</dt>
      <dd>
        <PickField
          label={t.task.propRoute} hint={t.task.routeHint} placeholder={t.task.propRoute} disabled={task.status === 'running'} value={routeValue(task)}
          options={routeChoices(state, project, t)} onPick={(v) => act(api(`/tasks/${task.id}`, 'PATCH', routeBody(v)))}
        />
      </dd></div>
      <WorkPlace task={task} state={state} />
      <div className="prop"><dt>{t.task.propNeeds}</dt>
      <dd><Needs task={task} state={state} onChange={(needs) => act(api(`/tasks/${task.id}`, 'PATCH', { needs }))} /></dd></div>
      <div className="prop"><dt>{t.skills.title}</dt>
      <dd className="prop-stack"><SkillPicker label={t.skills.title} isLabelHidden hint={t.skills.taskHint} value={parseSkills(task.skills)} onChange={(names) => act(api(`/tasks/${task.id}`, 'PATCH', { skills: names }))} />{inherited.length > 0 && <Text type="supporting" color="secondary">{t.taskContext.inherited(inherited.join(', '))}</Text>}</dd></div>
      <div className="prop"><dt>{t.taskPages.title}</dt>
      <dd><PagePicker projectId={task.project_id} isLabelHidden value={parseSkills(task.pages)} onChange={(pages) => act(api(`/tasks/${task.id}`, 'PATCH', { pages }))} /></dd></div>
      <div className="prop"><dt>{t.task.propEpic}</dt>
      <dd>
        <PickField
          label={t.task.propEpic} hint={t.task.epicHint} placeholder={t.task.noEpic} value={task.parent_id ?? NO_EPIC}
          options={[{ value: NO_EPIC, label: t.task.noEpic }, ...state.tasks.filter((x) => isEpic(x)).sort((a, b) => Number(a.project_id !== task.project_id) - Number(b.project_id !== task.project_id)).map((x) => { const progress = epicProgress(x, state.tasks); const elsewhere = x.project_id === task.project_id ? '' : state.projects.find((p) => p.id === x.project_id)?.name ?? ''; return { value: x.id, label: x.title, hint: [elsewhere, t.task.epicDone(progress.done, progress.tasks.length)].filter(Boolean).join(' · '), mark: <StatusMark status={x.status} label={t.status[x.status].title} /> }; })]}
          onPick={(v) => act(api(`/tasks/${task.id}`, 'PATCH', { parent_id: v === NO_EPIC ? null : v }))}
        />
      </dd></div>
    </>
  );
}

function TaskProps({ task, project, state, act, notify }: Pick<Props, 'task' | 'project' | 'state' | 'notify'> & { act: Act }) {
  const t = useT();
  const inRelease = task.release_id ? state.tasks.find((x) => x.id === task.release_id) : undefined;
  return (
    <dl className="props" {...fieldMark('props')}>
      {!isEpic(task) && <WorkProps task={task} project={project} state={state} act={act} />}
      <AutonomyField task={task} state={state} act={act} />
      <AccessField task={task} act={act} notify={notify} />
      {schemaOf(project).map((p) => (
        <div className="prop" key={p.id}><dt>{p.name}</dt><dd><PropField prop={p} value={valuesOf(task)[p.id]} empty={t.task.noValue} onChange={(v) => act(api(`/tasks/${task.id}`, 'PATCH', { props: { [p.id]: v } }))} />{task.fields_damaged?.includes(p.id) && <Text type="supporting" color="secondary">{t.task.fieldDamaged}</Text>}</dd></div>
      ))}
      {(task.fields_off ?? []).map((field) => (
        <div className="prop prop-off" key={field.key}><dt>{field.key}</dt><dd><Text color="secondary">{field.value}</Text><Text type="supporting" color="secondary">{t.task.fieldOff(field.key.split('.')[0] ?? field.key)}</Text></dd></div>
      ))}
      {task.branch && <div className="prop"><dt>{t.task.propBranch}</dt><dd><BranchFact task={task} project={project} notify={notify} /></dd></div>}
      {(task.pulls ?? []).length > 0 && <div className="prop"><dt>{t.task.propPull}</dt><dd className="pull-rows">{(task.pulls ?? []).map((pull) => <PullRow key={pull.id} pull={pull} />)}</dd></div>}
      {task.watch && <div className="prop"><dt>{t.task.propWatch}</dt><dd><WatchFact task={task} watch={task.watch} act={act} /></dd></div>}
      {inRelease && <div className="prop"><dt>{t.release.prop}</dt><dd><button type="button" className="link" onClick={() => showTask(inRelease.project_id, inRelease.id)}>{inRelease.title}</button></dd></div>}
      <TaskOutcome task={task} />
      {(tokensOf(task) > 0 || task.loops > 0) && (
        <div className="prop"><dt>{t.task.propCost}</dt><dd className="prop-spent"><span title={tokensDetail(t, task)}><Text hasTabularNumbers>{[tokensText(t, task), task.loops > 0 ? t.common.reworks(task.loops) : ''].filter(Boolean).join(' · ')}</Text></span><TaskSpend task={task} /></dd></div>
      )}
    </dl>
  );
}

const typedBrief = (typed: Record<string, unknown> | null): Partial<Record<BriefField, string>> | null => {
  const given = BRIEF_FIELDS.flatMap((field) => { const value = typed?.[briefKey(field)]; return typeof value === 'string' ? [[field, value] as const] : []; });
  return given.length ? Object.fromEntries(given) : null;
};
const RESULT_FIRST: readonly Task['status'][] = ['review', 'done'];
const resultFirst = (task: Pick<Task, 'status'>) => RESULT_FIRST.includes(task.status);

function OverviewTop({ task, events, typed, notify }: { task: Task; events: TaskEvent[]; typed: Record<string, unknown> | null; notify: (m: string) => void }) {
  const first = resultFirst(task);
  return (
    <>
      <TaskBriefLines task={task} typed={typedBrief(typed)} notify={notify} />
      <CatchUpNote task={task} />
      {first && <Account task={task} notify={notify} />}
      <FirstBrief events={events} open={!first} />
      {!first && <Account task={task} notify={notify} />}
    </>
  );
}

function Overview({ task, state, events, editable, typed, act, notify }: Pick<Props, 'task' | 'state' | 'notify'> & { events: TaskEvent[]; editable: boolean; typed: string | undefined; act: Act }) {
  const t = useT();
  const brief = firstBrief(events);
  return (
    <div className="task-overview">
      {(!brief || editable || typed !== undefined) && <div {...fieldMark('description')}><TaskDescription task={task} editable={editable} typed={typed} notify={notify} /></div>}
      <StartValues task={task} state={state} />
      <CallLinks task={task} state={state} />
      {heldBy(task, state.tasks).length > 0 && <section><h3>{t.release.holds(heldBy(task, state.tasks).length)}</h3><ReleaseTasks release={task} tasks={state.tasks} /></section>}
      {isEpic(task) && <section><h3>{t.task.propTasks}</h3><EpicTasks epic={task} state={state} onAdd={(title) => act(api('/tasks', 'POST', { project_id: task.project_id, title, parent_id: task.id }))} /></section>}
      <section {...fieldMark('criteria')}><h3>{t.task.propCriteria}</h3><Criteria task={task} onChange={(criteria) => act(api(`/tasks/${task.id}`, 'PATCH', { criteria }))} /></section>
      <TaskDecisions task={task} />
    </div>
  );
}

function TaskDescription({ task, editable, typed, notify }: Pick<Props, 'task' | 'notify'> & { editable: boolean; typed: string | undefined }) {
  const t = useT();
  const [description, setDescription] = useState(task.description);
  const [writing, setWriting] = useState(false);
  const mentions = usePageMentions(task.project_id);
  if (typed !== undefined) return <div className="task-doc"><Markdown density="compact" components={MARKDOWN_PARTS}>{typed}</Markdown></div>;
  if (editable && !description.trim() && !writing) return <button type="button" className="line-add" onClick={() => setWriting(true)}><span aria-hidden="true">+</span>{t.task.describeAdd}</button>;
  if (editable) return <KnowledgeEditor compact flat focused={writing} mentions={mentions} notify={notify} value={description} onChange={(next) => { setDescription(next); api(`/tasks/${task.id}`, 'PATCH', { description: next }).catch((e) => notify(e.message)); }} />;
  return task.description ? <div className="task-doc"><Markdown density="compact" components={MARKDOWN_PARTS}>{task.description}</Markdown></div> : null;
}

function StartBar({ task, busy, act }: Pick<Props, 'task'> & { busy: boolean; act: Act }) {
  const t = useT();
  const queued = task.status === 'ready';
  const reason = useWaitReason(task);
  const waits = queued && !!(reason ?? task.activity);
  const move = (status: 'ready' | 'backlog') => act(api(`/tasks/${task.id}`, 'PATCH', { status }));
  return (
    <div className="review-bar start-bar">
      <div className="review-bar-text">
        <Text weight="medium">{waits ? t.task.waitsPrompt : queued ? t.task.queuedPrompt : t.task.startPrompt}</Text>
        <Text type="supporting" color="secondary">{waits ? reason ?? task.activity : queued ? t.task.queuedHow : t.task.startHow}</Text>
      </div>
      {queued
        ? <Button size="sm" label={t.task.quickUnqueue} isDisabled={busy} onClick={() => move('backlog')} />
        : <Button variant="primary" size="sm" label={t.task.quickStart} isDisabled={busy} onClick={() => move('ready')} />}
    </div>
  );
}

function ReviewBar({ task, state, busy, act, onReview, notify }: Pick<Props, 'task' | 'state' | 'notify'> & { busy: boolean; act: Act; onReview: () => void }) {
  const t = useT();
  const merge = useMergeState(task);
  const sending = sendingAccept(busy, task);
  const label = useAcceptLabel(task, sending, merge);
  const form = decisionFormOf(task, state);
  const [values, setValues] = useState<FieldValues | null>(null);
  const answers = values ?? startingValues(fieldsOf(form, t.lang));
  const missing = form ? missingOf(fieldsOf(form, t.lang), answers) : undefined;
  const approve = (reason?: string) => act(api(`/tasks/${task.id}/approve`, 'POST', { undoable: true, ...(form ? { values: answers } : {}), ...(reason ? reasonOf(task.gate, reason) : {}) }));
  return (
    <DecisionBar task={task} merge={merge} label={label} busy={sending} isBlocked={!!missing} onAccept={approve} onReview={onReview} onReturn={(text) => act(tellTask(task, text))} notify={notify}>
      {lacksModelTool(task) && <div className="decision-form"><ModelTool /></div>}
      {form && <div className="decision-form"><SchemaForm schema={form} values={answers} onChange={setValues} projectId={task.project_id} notify={() => undefined} />{missing && <Text type="supporting" color="secondary">{t.form.fillRequired(missing.title)}</Text>}</div>}
    </DecisionBar>
  );
}

function decisionFormOf(task: Task, state: State): Record<string, unknown> | null {
  const stages = (task.version_id ? state.flows?.[task.version_id]?.stages : undefined) ?? state.pipelines.find((p) => p.id === task.pipeline_id)?.stages ?? [];
  return formOf(stages.find((s) => s.id === task.stage_id)?.settings?.form ?? '');
}


function DecidedBar({ task }: Pick<Props, 'task'>) {
  const t = useT();
  const decided = reportOf(task).decided;
  if (!decided) return null;
  const how = { returned: t.task.decidedReturnedHow, accepted: t.task.decidedAcceptedHow, closed: t.moves.closedHow }[decided.kind];
  return (
    <div className="review-bar decided-bar" role="status">
      <div className="review-bar-text">
        <Text weight="medium">{decided.text}</Text>
        <Text type="supporting" color="secondary">{how}</Text>
      </div>
    </div>
  );
}

interface Merged { merged: boolean; undone: boolean }
function AcceptedBar({ task, project, busy, act }: Pick<Props, 'task' | 'project'> & { busy: boolean; act: Act }) {
  const t = useT();
  const state = useTaskFact<Merged>(task, 'done', 'merged', busy);
  if (!state?.merged) return <DecidedBar task={task} />;
  const undo = async () => { if (await ask(t.task.undoConfirm(project.base_branch), t.task.undo)) act(api(`/tasks/${task.id}/undo`, 'POST')); };
  return (
    <div className="review-bar accepted-bar">
      <div className="review-bar-text">
        <Text weight="medium">{state.undone ? t.task.undoneTitle(project.base_branch) : reportOf(task).decided?.text ?? t.task.mergedTitle(project.base_branch)}</Text>
        <Text type="supporting" color="secondary">{state.undone ? t.task.undoneHow : t.task.mergedHow}</Text>
      </div>
      {!state.undone && <Button size="sm" label={t.task.undo} isDisabled={busy} onClick={() => { void undo(); }} />}
    </div>
  );
}

function WaitBar({ task, state, busy, act, onReview, notify }: Pick<Props, 'task' | 'state' | 'notify'> & { busy: boolean; act: Act; onReview: () => void }) {
  if (task.decides) return <ReviewBar task={task} state={state} busy={busy} act={act} onReview={onReview} notify={notify} />;
  const held = reportOf(task).held;
  if (held?.question && !held.asks?.length) return <QuestionBar task={task} busy={busy} act={act} />;
  return <HeldBar task={task} state={state} busy={busy} act={act} />;
}

function StateBar({ shown, task, project, state, events, busy, act, onReview, notify }: Pick<Props, 'task' | 'project' | 'state' | 'notify'> & { shown: boolean; events: TaskEvent[]; busy: boolean; act: Act; onReview: () => void }) {
  if (!shown) return null;
  if (task.status === 'review') return <WaitBar task={task} state={state} busy={busy} act={act} onReview={onReview} notify={notify} />;
  if (task.status === 'blocked') return <StoppedBar task={task} events={events} busy={busy} act={act} />;
  if (task.status === 'done') return <AcceptedBar task={task} project={project} busy={busy} act={act} />;
  const returned = reportOf(task).decided?.kind === 'returned';
  if (returned && (task.status === 'ready' || task.status === 'running')) return <DecidedBar task={task} />;
  if (task.status === 'running') return <NowBar task={task} state={state} />;
  if (task.kind !== 'epic' && (task.status === 'backlog' || task.status === 'ready')) return <StartBar task={task} busy={busy} act={act} />;
  return null;
}

const TASK_TAB_SLOT = 'task:tab';
const pluginTab = (plugin: string) => `plugin:${plugin}`;

function PluginTabBody({ tab, task, project }: Pick<Props, 'task' | 'project'> & { tab: string }) {
  const entry = useSlot(TASK_TAB_SLOT).find((one) => pluginTab(one.plugin) === tab);
  if (!entry) return null;
  const Shown = entry.component;
  return <PluginGuard plugin={entry.plugin}><Shown task={task} project={project} /></PluginGuard>;
}

const NARROW_TABS_PX = 720;
const FIRST_TABS = [OVERVIEW, THREAD_TAB, 'report', 'run'];
interface TabEntry { value: string; label: string; more: string }

function useNarrow(ref: RefObject<HTMLElement | null>, below: number): boolean {
  const [narrow, setNarrow] = useState(false);
  useEffect(() => {
    const el = ref.current;
    if (!el) return undefined;
    const watch = new ResizeObserver(([entry]) => { if (entry) setNarrow(entry.contentRect.width < below); });
    watch.observe(el);
    return () => watch.disconnect();
  }, [ref, below]);
  return narrow;
}

function useTabEntries({ task, tab, proposed, shots }: { task: Task; tab: string; proposed: number; shots: number }): TabEntry[] {
  const t = useT();
  const extra = useSlot(TASK_TAB_SLOT);
  const more = useGlanceText(useGlance(task));
  return [
    { value: OVERVIEW, label: t.task.tabOverview, more: '' },
    { value: THREAD_TAB, label: t.task.tabChat, more: '' },
    { value: 'report', label: t.report.tab, more: more('report') },
    { value: DIFF_TAB, label: t.task.tabDiff, more: more('diff') },
    { value: 'run', label: t.task.tabRun, more: more('run') },
    { value: 'diagrams', label: t.diagram.tab, more: more('diagrams') },
    ...(proposed > 0 || tab === 'knowledge' ? [{ value: 'knowledge', label: t.proposals.tab(proposed), more: '' }] : []),
    ...(shots > 0 ? [{ value: 'shots', label: t.task.tabShots(shots), more: '' }] : []),
    ...extra.map((entry) => ({ value: pluginTab(entry.plugin), label: entry.options.label ?? entry.plugin, more: '' })),
  ];
}

function TaskTabs({ task, tab, onTab, proposed, shots }: { task: Task; tab: string; onTab: (tab: string) => void; proposed: number; shots: number }) {
  const t = useT();
  const strip = useRef<HTMLDivElement>(null);
  const narrow = useNarrow(strip, NARROW_TABS_PX);
  const entries = useTabEntries({ task, tab, proposed, shots });
  const shown = narrow ? entries.filter((entry) => FIRST_TABS.includes(entry.value) || entry.value === tab) : entries;
  const folded = entries.filter((entry) => !shown.includes(entry));
  return (
    <div className="task-tab-strip" ref={strip}>
      <TabList value={tab} onChange={onTab} hasDivider>
        {shown.map((entry) => <Tab key={entry.value} value={entry.value} label={entry.label} endContent={narrow ? undefined : <GlanceMore text={entry.more} />} />)}
      </TabList>
      {folded.length > 0 && <DropdownMenu button={{ label: t.task.tabsMore, variant: 'ghost', size: 'sm' }} alignment="end" items={folded.map((entry) => ({ label: entry.label, ...(entry.more ? { description: entry.more } : {}), onClick: () => onTab(entry.value) }))} />}
    </div>
  );
}

function ShotsTab({ task, shots }: { task: Task; shots: Artifact[] }) {
  const t = useT();
  return (
    <div className="shots">
      {!shots.length && <Text color="secondary">{t.task.noShots}</Text>}
      {shots.map((s) => {
        const src = `/api/tasks/${task.id}/artifacts/${encodeURIComponent(s.name)}`;
        return (
          <a key={s.name} href={src} target="_blank" rel="noreferrer">
            <img src={src} alt={s.name} loading="lazy" />
            <Text type="supporting" color="secondary">{s.name} · {new Date(s.ts).toLocaleTimeString(t.time.locale, { hour: '2-digit', minute: '2-digit' })}</Text>
          </a>
        );
      })}
    </div>
  );
}

function DiffTab({ task, project, notify }: { task: Task; project: Project; notify: (m: string) => void }) {
  const t = useT();
  const source = useMemo(() => copySourceOf({ id: task.id, project_id: task.project_id, worktree: task.worktree }), [task.id, task.project_id, task.worktree]);
  if (!source) return <div className="diff"><Text color="secondary">{t.code.noCopy}</Text></div>;
  return <Review source={source} base={project.base_branch} stamp={`${task.updated}`} owner={task} notify={notify} />;
}

function TabBody({ task, project, tab, onTab, shots, proposed, notify }: Pick<Props, 'task' | 'project' | 'notify'> & { tab: string; onTab: (tab: string) => void; shots: Artifact[]; proposed: number }) {
  if (tab.startsWith('plugin:')) return <PluginTabBody tab={tab} task={task} project={project} />;
  if (tab === 'shots') return <ShotsTab task={task} shots={shots} />;
  if (tab === 'report') return <><TaskMadePart task={task} notify={notify} /><TaskReport taskId={task.id} projectId={project.id} stamp={`${task.updated}:${task.status}`} onDiff={() => onTab('diff')} onShots={() => onTab('shots')} notify={notify} /></>;
  if (tab === 'run') return <RunView task={task} notify={notify} />;
  if (tab === 'diagrams') return <TaskDiagrams taskId={task.id} projectId={project.id} stamp={`${task.updated}`} editable notify={notify} />;
  if (tab === 'knowledge') return <TaskKnowledge taskId={task.id} stamp={`${task.updated}:${proposed}`} projectId={project.id} notify={notify} />;
  return <DiffTab task={task} project={project} notify={notify} />;
}

const stepNamesOf = (task: Task, state: State) => state.pipelines.find((p) => p.id === task.pipeline_id)?.stages.map((stage) => stage.name);

function RunningActions({ task, busy, act, onStop, notify }: { task: Task; busy: boolean; act: Act; onStop: () => void; notify: (m: string) => void }) {
  const t = useT();
  return (
    <>
      <Button size="sm" variant="secondary" label={t.task.discuss} isDisabled={busy} onClick={() => act(discussTask(task, notify))} />
      <Button size="sm" label={t.task.stopAgent} isDisabled={busy} onClick={onStop} />
    </>
  );
}

export function TaskPanel({ task, project, state, arriving, onArrived, onOpen, onClose, notify }: Props) {
  const [wide, setWide] = useState(localStorage.getItem(WIDE_KEY) === 'on');
  const widen = (on: boolean) => { localStorage.setItem(WIDE_KEY, on ? ON : OFF); setWide(on); };
  const [rail, setRail] = useState(localStorage.getItem(RAIL_KEY) !== OFF);
  const showRail = (on: boolean) => { localStorage.setItem(RAIL_KEY, on ? ON : OFF); setRail(on); };
  const t = useT();
  const running = task.status === 'running';
  const epic = isEpic(task);
  const [picked, setTab] = useState(() => takeAskedTab(task.id) ?? OVERVIEW);
  useEffect(() => onTaskTab(task.id, setTab), [task.id]);
  const replay = useTaskReplay(task.id, OVERVIEW);
  const tab = shownTab(epic, replay, picked);
  const typed = typedOf(replay);
  const proposed = (state.proposals ?? []).filter((p) => p.task_id === task.id).length;
  const [busy, setBusy] = useState(false);
  const editable = !task.session_id && !running;
  const feed = useTaskEvents(task.id);
  const shots = useShots(task);
  const act: Act = (p) => { setBusy(true); p.catch((e) => notify(e.message)).finally(() => setBusy(false)); };
  const stop = () => act(api(`/tasks/${task.id}/stop`, 'POST'));
  const [before] = useState(() => cameTo(task.id));
  const [leaving, setLeaving] = useState(false);
  const gone = () => { leftTasks(); onClose(); };
  const close = () => { if (leaving || window.matchMedia('(prefers-reduced-motion: reduce)').matches) gone(); else setLeaving(true); };
  const scope = useMemo(() => ({ projectId: task.project_id, copy: task.worktree ? task.id : '' }), [task.project_id, task.worktree, task.id]);
  const shownStatus = shownStatusOf(t, project, task);
  const viewItems = useViewItems({ task, wide, onWide: widen, rail, onRail: showRail, onOpen, onClose: close, notify });
  const catchUp = catchUpItem(task, t, { busy, act, onAsked: () => setTab(THREAD_TAB) });
  const pictures = usePicturesOf(scopeTasks(task, state.tasks), notify);

  return (
    <FileScopeProvider value={scope}>
    <PictureScope value={pictures}>
    <aside onPointerDownCapture={followedLink} onKeyDownCapture={followedLink} className={`panel task-drawer${wide ? ' wide' : ''}${rail ? '' : ' no-rail'}${arriving ? ' arriving' : ''}${leaving ? ' leaving' : ''}`} data-tab={tab} aria-label={t.task.aria} onAnimationEnd={(e) => { if (e.target !== e.currentTarget) return; if (leaving) gone(); else onArrived(); }}>
      <Resizer name="task" edge="start" initial={DRAWER_WIDTH} min={420} max={1600} />
      <div className="task-head">
        <div className="task-bar">
          <button type="button" className="icon-btn tip start" aria-label={t.task.panelClose} onClick={close}><NavIcon name="collapse" /></button>
          <span className="task-state"><StatusMark status={task.status} label={shownStatus} />{shownStatus}</span>
          <TaskAgent task={task} state={state} />
          <span className="spacer" />
          <TaskWatchers taskId={task.id} />
          {running && <RunningActions task={task} busy={busy} act={act} onStop={stop} notify={notify} />}
          <TaskMenu task={task} act={act} onGone={close} notify={notify} steps={stepNamesOf(task, state)} first={catchUp ? [catchUp] : []} view={viewItems} />
        </div>
        <TaskTrail before={before} tasks={state.tasks} onOpen={onOpen} />
        <ReplayNote replay={replay} saves notify={notify} />
        <TaskTitle task={task} editable={editable} typed={typedText(typed, 'title')} act={act} />
        <StateBar shown={!(tab === THREAD_TAB && task.waiting)} task={task} project={project} state={state} events={feed.events} busy={busy} act={act} onReview={() => setTab('diff')} notify={notify} />
        {!epic && <RunStrip task={task} state={state} onOpen={() => setTab('run')} />}
        {!epic && <div className="task-tabs" {...pointMark('field', contextMark('results'))}><TaskTabs task={task} tab={tab} onTab={setTab} proposed={proposed} shots={shots.length} /></div>}
      </div>
      <div className="task-body">
        <div className="task-col">
          {tab === OVERVIEW && <><OverviewTop task={task} events={feed.events} typed={typed} notify={notify} /><TaskMadePart task={task} notify={notify} /></>}
          {tab === OVERVIEW && <Overview task={task} state={state} events={feed.events} editable={editable} typed={typedText(typed, 'description')} act={act} notify={notify} />}
          {tab === OVERVIEW && !epic && <TaskComments task={task} events={feed.events} act={act} />}
          {tab === THREAD_TAB && <TaskThread task={task} project={project} feed={feed} typed={typedText(typed, 'text')} act={act} onStop={stop} notify={notify} />}
          {tab !== OVERVIEW && tab !== THREAD_TAB && <TabBody task={task} project={project} tab={tab} onTab={setTab} shots={shots} proposed={proposed} notify={notify} />}
        </div>
        {rail && <section className="task-rail" aria-label={t.task.props}><TaskProps task={task} project={project} state={state} act={act} notify={notify} /></section>}
      </div>
    </aside>
    </PictureScope>
    </FileScopeProvider>
  );
}

const shownTab = (epic: boolean, replay: TaskReplay | null, picked: string) => (epic ? OVERVIEW : replay?.tab ?? picked);
