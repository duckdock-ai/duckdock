import { TaskWatchers } from '../settings/People.ee';
import { ShineText } from '../platform/ShineText';
import { cameTo, followedLink, leftTasks, TaskTrail } from './TaskTrail';
import { PluginGuard, useSlot } from '../platform/slots';
import { BranchFact } from './BranchFact';
import { AddLine } from './AddLine';
import { TaskSpend } from '../projects/Spend';
import { TaskOutcome } from './TaskOutcome';
import { Fragment, useEffect, useMemo, useState } from 'react';
import { FileScopeProvider } from '../platform/FileRef';
import { Review } from '../projects/Review';
import { DecisionBar } from './DecisionBar';
import { TaskDecisions } from './TaskDecisions';
import { CallLinks, StartValues } from './StartValues';
import { TaskComments } from './TaskComments';
import { formOf } from '../flows/StartFormEditor';
import { fieldsOf, missingOf, SchemaForm, startingValues, type FieldValues } from '../platform/SchemaForm';
import { TaskMenu, type Act } from './taskActions';
import { AutonomyField } from './AutonomyField';
import { sendingAccept } from '../platform/held';
import { moverName, Said } from '../platform/Said';
import { PlanList } from '../platform/PlanList';
import { PLAN_EVENT } from '../../../server/src/agents/plan.shared';
import { PulseNote, tokensText, tokensDetail, tokensOf, tokensCount, tookText } from '../platform/PulseNote';
import { detailOf, SUBAGENT_EVENT } from '../platform/callDetail';
import { TaskKnowledge } from './TaskKnowledge';
import { TaskDiagrams } from './TaskDiagrams';
import { TaskGlance } from './TaskGlance';
import { NowBar } from './NowBar';
import { FirstBrief, firstBrief, TaskBrief } from './TaskBrief';
import { BRIEF_EVENT } from '../../../server/src/flows/stepBrief.shared';
import { neighbour } from './shownTasks';
import { NavIcon } from '../platform/icons';
import { RunStrip, RunView } from './RunView';
import { useMergeState, useTaskFact } from './MergeNote';
import { heldBy, ReleaseTasks } from './Release';
import { usePageMentions } from './pageMentions';
import { TaskLinks } from './TaskLinks';
import { useAcceptLabel } from './Acceptance';
import { PullRow } from '../platform/PullRow';
import { WatchFact } from './WatchLine';
import { ask } from '../platform/confirm';
import { PropField, schemaOf, valuesOf } from '../platform/props';
import { SkillPicker, parseSkills } from '../platform/SkillPicker';
import { PagePicker } from '../platform/PagePicker';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { StatusMark } from '../platform/StatusMark';
import { ChatComposer, ChatLayout, ChatMessageList, ChatSystemMessage } from '@astryxdesign/core/Chat';
import { Markdown } from '@astryxdesign/core/Markdown';
import { MARKDOWN_PARTS } from '../platform/Formula';
import { TaskReport } from './TaskReport';
import { AskList, usePermissions } from '../platform/AskCard';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import { Tab, TabList } from '@astryxdesign/core/TabList';
import { Text } from '@astryxdesign/core/Text';
import { useFeedWindow } from '../platform/useFeedWindow';
import { shownStatusOf, StatusLine } from './StatusLine';
import { HeldBar, QuestionBar, StoppedBar } from './WaitBars';
import { agentLine, api, tellTask, statusesOf, STATUS_EVENT, type ProjectStatus, criteriaOf, isEpic, isStopped, reportOf, needsOf, epicProgress, onTaskEvent, routeBody, routeValue, taskRoute, type Project, type State, type Artifact, type Task, type TaskEvent } from '../platform/api';
import { useT, type Dict } from '../platform/i18n';
import { PickField, type Choice } from '../platform/PickList';
import { MiniRoute } from '../flows/MiniRoute';
import { Blob, lookOf } from '../agents/Blob';
import { showTask } from '../platform/route';
import { KnowledgeEditor } from '../knowledge/KnowledgeEditor';
import { Resizer } from '../platform/Resizer';
import { copySourceOf, reasonOf } from './decision';
import { useTaskReplay, type TaskReplay } from './taskReplay';
import { fieldMark, ReplayNote, typedOf, typedText } from '../platform/drafts';

interface Props { task: Task; project: Project; state: State; arriving: boolean; onArrived: () => void; onOpen: (id: string) => void; onClose: () => void; notify: (m: string) => void }

function TaskAsks({ task, notify }: { task: Task; notify: (m: string) => void }) {
  const list = usePermissions(task.project_id);
  return <AskList asks={(list?.open ?? []).filter((ask) => ask.task_id === task.id)} notify={notify} />;
}
function accessAsked(task: Task) {
  const held = reportOf(task).held;
  return task.status === 'review' && held?.asks?.length ? held : null;
}
export function Account({ task, notify }: { task: Task; notify: (m: string) => void }) {
  const t = useT();
  const { work, review } = reportOf(task);
  const waits = accessAsked(task);
  if (!work && !review && !waits) return null;
  return (
    <section className="account" aria-label={t.task.account}>
      {waits && <div className="account-part"><Text type="label">{t.task.accountHeld}</Text><Markdown density="compact" components={MARKDOWN_PARTS}>{waits.text}</Markdown><TaskAsks task={task} notify={notify} /></div>}
      {work && (
        <div className="account-part account-latest">
          <Text type="label">{t.task.accountWork(work.by)}</Text>
          <Markdown components={MARKDOWN_PARTS}>{work.summary}</Markdown>
          {work.unfinished && <div className="account-left"><Text type="supporting" color="secondary">{t.task.accountUnfinished}</Text><Markdown density="compact" components={MARKDOWN_PARTS}>{work.unfinished}</Markdown></div>}
          {work.checks.length > 0 && <ul className="account-list">{work.checks.map((c, i) => <li key={i} className={c.passed ? 'ok' : 'bad'}><span aria-hidden="true">{c.passed ? '✓' : '✗'}</span><code>{c.command}</code></li>)}</ul>}
        </div>
      )}
      {review && <div className="account-part"><Text type="label">{t.task.accountReview(review.by, review.verdict === 'pass', review.findings)}</Text><Markdown density="compact" components={MARKDOWN_PARTS}>{review.summary}</Markdown></div>}
      {(task.loops > 0 || tokensOf(task) > 0) && <Text type="supporting" color="secondary" hasTabularNumbers>{t.task.accountSpent(task.loops, tokensCount(t, tokensOf(task)))}</Text>}
    </section>
  );
}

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
      <TaskLinks tasks={tasks} />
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
function PanelControls({ task, wide, onWide, rail, onRail, onOpen, onClose, notify }: Pick<Props, 'task' | 'onOpen' | 'onClose' | 'notify'> & Shape) {
  const t = useT();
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
  return (
    <>
      <button type="button" className="icon-btn tip start" aria-label={t.task.panelClose} onClick={onClose}><NavIcon name="collapse" /></button>
      <button type="button" className="icon-btn tip start" aria-pressed={wide} aria-label={wide ? t.task.panelNarrow : t.task.panelWide} onClick={() => onWide(!wide)}><NavIcon name="expand" /></button>
      <span className="task-bar-rule" />
      <button type="button" className="icon-btn tip start" aria-label={t.task.panelPrev} onClick={() => step(-1)}><NavIcon name="up" /></button>
      <button type="button" className="icon-btn tip start" aria-label={t.task.panelNext} onClick={() => step(1)}><NavIcon name="down" /></button>
      <span className="spacer" />
      <button type="button" className="icon-btn tip" aria-pressed={rail} aria-label={rail ? t.task.propsHide : t.task.propsShow} onClick={() => onRail(!rail)}><NavIcon name="rail" /></button>
      <button type="button" className="icon-btn tip" aria-label={t.memory.copyLink} onClick={() => { void navigator.clipboard.writeText(window.location.href).then(() => notify(t.memory.linkCopied)); }}><NavIcon name="link" /></button>
    </>
  );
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
  return (
    <>
      <div className="prop"><dt>{t.task.propRoute}</dt>
      <dd>
        <PickField
          label={t.task.propRoute} hint={t.task.routeHint} placeholder={t.task.propRoute} disabled={task.status === 'running'} value={routeValue(task)}
          options={routeChoices(state, project, t)} onPick={(v) => act(api(`/tasks/${task.id}`, 'PATCH', routeBody(v)))}
        />
      </dd></div>
      <div className="prop"><dt>{t.task.propNeeds}</dt>
      <dd><Needs task={task} state={state} onChange={(needs) => act(api(`/tasks/${task.id}`, 'PATCH', { needs }))} /></dd></div>
      <div className="prop"><dt>{t.skills.title}</dt>
      <dd><SkillPicker label={t.skills.title} isLabelHidden hint={t.skills.taskHint} value={parseSkills(task.skills)} onChange={(names) => act(api(`/tasks/${task.id}`, 'PATCH', { skills: names }))} /></dd></div>
      <div className="prop"><dt>{t.taskPages.title}</dt>
      <dd><PagePicker projectId={task.project_id} isLabelHidden value={parseSkills(task.pages)} onChange={(pages) => act(api(`/tasks/${task.id}`, 'PATCH', { pages }))} /></dd></div>
      <div className="prop"><dt>{t.task.propEpic}</dt>
      <dd>
        <PickField
          label={t.task.propEpic} hint={t.task.epicHint} placeholder={t.task.noEpic} value={task.parent_id ?? NO_EPIC}
          options={[{ value: NO_EPIC, label: t.task.noEpic }, ...state.tasks.filter((x) => x.project_id === task.project_id && isEpic(x)).map((x) => { const progress = epicProgress(x, state.tasks); return { value: x.id, label: x.title, hint: t.task.epicDone(progress.done, progress.tasks.length), mark: <StatusMark status={x.status} label={t.status[x.status].title} /> }; })]}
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
      {schemaOf(project).map((p) => (
        <div className="prop" key={p.id}><dt>{p.name}</dt><dd><PropField prop={p} value={valuesOf(task)[p.id]} empty={t.table.empty} onChange={(v) => act(api(`/tasks/${task.id}`, 'PATCH', { props: { [p.id]: v } }))} />{task.fields_damaged?.includes(p.id) && <Text type="supporting" color="secondary">{t.task.fieldDamaged}</Text>}</dd></div>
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
  const [description, setDescription] = useState(task.description);
  const mentions = usePageMentions(task.project_id);
  if (typed !== undefined) return <div className="task-doc"><Markdown density="compact" components={MARKDOWN_PARTS}>{typed}</Markdown></div>;
  if (editable) return <KnowledgeEditor compact flat mentions={mentions} notify={notify} value={description} onChange={(next) => { setDescription(next); api(`/tasks/${task.id}`, 'PATCH', { description: next }).catch((e) => notify(e.message)); }} />;
  return task.description ? <div className="task-doc"><Markdown density="compact" components={MARKDOWN_PARTS}>{task.description}</Markdown></div> : null;
}

function StartBar({ task, busy, act }: Pick<Props, 'task'> & { busy: boolean; act: Act }) {
  const t = useT();
  const queued = task.status === 'ready';
  const waits = queued && !!task.activity;
  const move = (status: 'ready' | 'backlog') => act(api(`/tasks/${task.id}`, 'PATCH', { status }));
  return (
    <div className="review-bar start-bar">
      <div className="review-bar-text">
        <Text weight="medium">{waits ? t.task.waitsPrompt : queued ? t.task.queuedPrompt : t.task.startPrompt}</Text>
        <Text type="supporting" color="secondary">{waits ? task.activity : queued ? t.task.queuedHow : t.task.startHow}</Text>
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

function StateBar({ task, project, state, events, busy, act, onReview, notify }: Pick<Props, 'task' | 'project' | 'state' | 'notify'> & { events: TaskEvent[]; busy: boolean; act: Act; onReview: () => void }) {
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

function TaskTabs({ tab, onTab, proposed, shots }: { tab: string; onTab: (tab: string) => void; proposed: number; shots: number }) {
  const t = useT();
  const extra = useSlot(TASK_TAB_SLOT);
  return (
    <TabList value={tab} onChange={onTab} hasDivider>
      <Tab value={OVERVIEW} label={t.task.tabOverview} />
      <Tab value="chat" label={t.task.tabChat} />
      <Tab value="report" label={t.report.tab} />
      <Tab value="diff" label={t.task.tabDiff} />
      <Tab value="run" label={t.task.tabRun} />
      <Tab value="diagrams" label={t.diagram.tab} />
      {(proposed > 0 || tab === 'knowledge') && <Tab value="knowledge" label={t.proposals.tab(proposed)} />}
      {shots > 0 && <Tab value="shots" label={t.task.tabShots(shots)} />}
      {extra.map((entry) => <Tab key={entry.plugin} value={pluginTab(entry.plugin)} label={entry.options.label ?? entry.plugin} />)}
    </TabList>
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

function TaskChat({ task, project, feed, typed, act, onStop }: { task: Task; project: Project; feed: ReturnType<typeof useTaskEvents>; typed: string | undefined; act: Act; onStop: () => void }) {
  const t = useT();
  const inReview = task.status === 'review';
  const running = task.status === 'running';
  const [draft, setDraft] = useState('');
  const send = (text: string) => {
    const body = text.trim();
    if (!body) return;
    if (task.status !== 'done') { act(tellTask(task, body)); setDraft(''); return; }
    void ask(t.moves.reopenText, t.moves.reopen).then((yes) => { if (yes) { act(tellTask(task, body)); setDraft(''); } else setDraft(body); });
  };
  const waiting = running && task.steers ? task.pending_input.trim() : '';
  const events = useFeedWindow(feed.events);
  const statuses = statusesOf(project);
  return (
    <div className="chat">
      <ChatLayout
        density="compact"
        composer={
          <div {...fieldMark('text')}><ChatComposer
            density="compact"
            onSubmit={send}
            value={typed ?? draft}
            onChange={setDraft}
            isStopShown={running}
            onStop={onStop}
            placeholder={inReview ? (task.decides ? t.task.placeholderReview : t.task.placeholderAnswer) : running ? t.task.placeholderRunning : t.task.placeholderIdle}
            drawer={waiting ? (
              <div className="task-waiting">
                <Text type="supporting" color="secondary">{task.steered ? t.task.steeredInput : t.task.waitingInput}</Text>
                <span className="task-waiting-text" title={waiting}>{waiting}</span>
                {!task.steered && <Button size="sm" variant="secondary" label={t.task.sendNow} onClick={() => act(api(`/tasks/${task.id}/steer`, 'POST'))} />}
              </div>
            ) : undefined}
          /></div>
        }
      >
        <ChatMessageList density="compact" align="top">
          {events.top}
          {events.shown.map((e) => <Message key={e.id} e={e} statuses={statuses} first={e.id === firstBrief(feed.events)?.id} />)}
          {running && (
            <div className="tool-line working">
              <StatusDot variant="warning" isPulsing label={t.common.working} />
              <ShineText text={task.activity || t.common.workingNow} />
              <PulseNote pulse={task.pulse} />
            </div>
          )}
          {feed.loaded && !feed.events.length && !running && <ChatSystemMessage>{t.task.emptyChat}</ChatSystemMessage>}
          {feed.failed && <ChatSystemMessage>{t.task.feedFailed}</ChatSystemMessage>}
        </ChatMessageList>
      </ChatLayout>
    </div>
  );
}

function TabBody({ task, project, tab, onTab, shots, proposed, notify }: Pick<Props, 'task' | 'project' | 'notify'> & { tab: string; onTab: (tab: string) => void; shots: Artifact[]; proposed: number }) {
  if (tab.startsWith('plugin:')) return <PluginTabBody tab={tab} task={task} project={project} />;
  if (tab === 'shots') return <ShotsTab task={task} shots={shots} />;
  if (tab === 'report') return <TaskReport taskId={task.id} projectId={project.id} stamp={`${task.updated}:${task.status}`} onDiff={() => onTab('diff')} onShots={() => onTab('shots')} notify={notify} />;
  if (tab === 'run') return <RunView task={task} notify={notify} />;
  if (tab === 'diagrams') return <TaskDiagrams taskId={task.id} projectId={project.id} stamp={`${task.updated}`} editable notify={notify} />;
  if (tab === 'knowledge') return <TaskKnowledge taskId={task.id} stamp={`${task.updated}:${proposed}`} projectId={project.id} notify={notify} />;
  return <DiffTab task={task} project={project} notify={notify} />;
}

const stepNamesOf = (task: Task, state: State) => state.pipelines.find((p) => p.id === task.pipeline_id)?.stages.map((stage) => stage.name);

export function TaskPanel({ task, project, state, arriving, onArrived, onOpen, onClose, notify }: Props) {
  const [wide, setWide] = useState(localStorage.getItem(WIDE_KEY) === 'on');
  const widen = (on: boolean) => { localStorage.setItem(WIDE_KEY, on ? ON : OFF); setWide(on); };
  const [rail, setRail] = useState(localStorage.getItem(RAIL_KEY) !== OFF);
  const showRail = (on: boolean) => { localStorage.setItem(RAIL_KEY, on ? ON : OFF); setRail(on); };
  const t = useT();
  const running = task.status === 'running';
  const epic = isEpic(task);
  const [picked, setTab] = useState(OVERVIEW);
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

  return (
    <FileScopeProvider value={scope}>
    <aside onPointerDownCapture={followedLink} onKeyDownCapture={followedLink} className={`panel task-drawer${wide ? ' wide' : ''}${rail ? '' : ' no-rail'}${arriving ? ' arriving' : ''}${leaving ? ' leaving' : ''}`} data-tab={tab} aria-label={t.task.aria} onAnimationEnd={(e) => { if (e.target !== e.currentTarget) return; if (leaving) gone(); else onArrived(); }}>
      <Resizer name="task" edge="start" initial={DRAWER_WIDTH} min={420} max={1600} />
      <div className="task-head">
        <div className="task-bar">
          <PanelControls task={task} wide={wide} onWide={widen} rail={rail} onRail={showRail} onOpen={onOpen} onClose={close} notify={notify} />
          <span className="task-state"><StatusMark status={task.status} label={shownStatus} />{shownStatus}</span>
          <TaskWatchers taskId={task.id} />
          {running && <Button size="sm" label={t.task.stopAgent} isDisabled={busy} onClick={stop} />}
          <TaskMenu task={task} act={act} onGone={close} notify={notify} steps={stepNamesOf(task, state)} />
        </div>
        <TaskTrail before={before} tasks={state.tasks} onOpen={onOpen} />
        <ReplayNote replay={replay} saves notify={notify} />
        <TaskTitle task={task} editable={editable} typed={typedText(typed, 'title')} act={act} />
        <StateBar task={task} project={project} state={state} events={feed.events} busy={busy} act={act} onReview={() => setTab('diff')} notify={notify} />
        {!epic && <RunStrip task={task} state={state} onOpen={() => setTab('run')} />}
        {!epic && <TaskTabs tab={tab} onTab={setTab} proposed={proposed} shots={shots.length} />}
      </div>
      <div className="task-body">
        <div className="task-col">
          {tab === OVERVIEW && <><FirstBrief events={feed.events} />{!epic && <TaskGlance task={task} onTab={setTab} />}<Account task={task} notify={notify} /></>}
          {tab === OVERVIEW && <Overview task={task} state={state} events={feed.events} editable={editable} typed={typedText(typed, 'description')} act={act} notify={notify} />}
          {tab === OVERVIEW && !epic && <TaskComments task={task} events={feed.events} act={act} />}
          {tab === 'chat' && <TaskChat task={task} project={project} feed={feed} typed={typedText(typed, 'text')} act={act} onStop={stop} />}
          {tab !== OVERVIEW && tab !== 'chat' && <TabBody task={task} project={project} tab={tab} onTab={setTab} shots={shots} proposed={proposed} notify={notify} />}
        </div>
        {rail && <section className="task-rail" aria-label={t.task.props}><TaskProps task={task} project={project} state={state} act={act} notify={notify} /></section>}
      </div>
    </aside>
    </FileScopeProvider>
  );
}

const shownTab = (epic: boolean, replay: TaskReplay | null, picked: string) => (epic ? OVERVIEW : replay?.tab ?? picked);

const NOTE = 'note';
function ToolLine({ event }: { event: TaskEvent }) {
  const t = useT();
  const ms = detailOf(event)?.ms;
  return <div className="tool-line"><code>{event.text}</code>{ms === undefined ? null : <Text type="supporting" color="secondary" hasTabularNumbers>{tookText(t, ms)}</Text>}</div>;
}
const noteTarget = (detail: string | null | undefined) => { try { const read: unknown = JSON.parse(detail || '{}'); return typeof read === 'object' && read !== null && 'to' in read && typeof read.to === 'string' ? read.to : ''; } catch { return ''; } };
function Message({ e, statuses, first }: { e: TaskEvent; statuses: ProjectStatus[]; first: boolean }) {
  const t = useT();
  const time = new Date(e.ts).toLocaleTimeString(t.time.locale, { hour: '2-digit', minute: '2-digit' });
  if (e.kind === STATUS_EVENT) return <StatusLine event={e} statuses={statuses} time={time} />;
  if (e.kind === PLAN_EVENT) return <PlanList text={e.detail ?? ''} />;
  if (e.kind === BRIEF_EVENT) return <TaskBrief event={e} open={first} />;
  if (e.kind === 'tool') return <ToolLine event={e} />;
  if (e.kind === 'tool_error') return <div className="tool-line error"><code>{e.text}</code></div>;
  if (e.kind === 'guardrail') return <div className="guard-line"><Badge variant="warning" label="Guardrail" /> <Text>{e.text}</Text></div>;
  if (e.kind === NOTE) return <div className="guard-line"><Badge variant="info" label={t.task.noteTo(moverName(t, e.actor), noteTarget(e.detail))} /> <Text>{e.text}</Text></div>;
  if (e.kind === 'system' || e.kind === SUBAGENT_EVENT) return <ChatSystemMessage>{e.text} · {time}</ChatSystemMessage>;
  return <Said event={e} time={time} />;
}

