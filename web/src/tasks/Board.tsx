import { tokensOf, tokensCount } from '../platform/PulseNote';
import { useWaitReason } from './waitReason';
import { queueWaitOf } from '../../../server/src/shapes/queueWait.shared';
import { MeContext, TaskWatchers } from '../settings/People.ee';
import { fieldsOf, missingOf, SchemaForm, startingValues, type FieldValues } from '../platform/SchemaForm';
import { PagePicker } from '../platform/PagePicker';
import { useCallback, useContext, useRef, useState, type RefObject } from 'react';
import { useNewTaskAsk } from '../platform/newTask';
import { TaskContext, TaskQuick, finishing, type Act } from './taskActions';
import { BulkBar } from './BulkBar';
import { groupPick, usePicks, withGroup, type Picks } from '../platform/pickRange';
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput';
import { ReleaseButton, ReleaseSelected } from './Release';
import { BoardEmpty } from './BoardEmpty';
import { Blob, lookOf } from '../agents/Blob';
import { ViewTabs, saveView } from './ViewTabs';
import type { SavedView, ViewSettings } from '../platform/api';
import { showsStep } from '../../../server/src/shapes/taskStates.shared';
import { conditionsOf, EMPTY_FILTER, FIELD, nodesOf, readFilter, type Filter } from '../../../server/src/shapes/viewFilter.shared';
import { FilterBar } from './FilterBar';
import { filteredTasks, filterFields, listOf } from './filterFields';
import { taskMark } from './shownTasks';
import { Epics, EpicChip } from './Epics';
import { performerText } from '../flows/Flow';
import { AutonomyMark } from './AutonomyField';
import { useDeciderNames } from '../platform/deciderNames';
import type { DeciderNames } from '../../../server/src/shapes/decider.shared';
import { OptionChip, schemaOf, TYPE, valuesOf, type Property } from '../platform/props';
import { TaskTable, type TableView } from './TaskTable';
import { SkillPicker } from '../platform/SkillPicker';
import { StatusMark, harbourWord } from '../platform/StatusMark';
import { useClock } from '../platform/clock';
import { Badge } from '@astryxdesign/core/Badge';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { DropdownMenu, DropdownMenuCheckboxItem, DropdownMenuGroup, DropdownMenuRadioGroup, DropdownMenuRadioItem } from '@astryxdesign/core/DropdownMenu';
import { keepFocus } from './ViewTabs';
import { NavIcon, type IconName } from '../platform/icons';
import { Button } from '@astryxdesign/core/Button';
import { Selector } from '@astryxdesign/core/Selector';
import { STEP, takesTaskAgent } from '../../../server/src/shapes/steps.shared';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { HowStatuses, agentSteps, routeText } from '../platform/StatusRules';
import { shownStatusOf } from './StatusLine';
import { Popover } from '@astryxdesign/core/Popover';
import { api, engineLabel, LOCAL_PLACE, personMoves, mainWay, projectFlow, type Stage, criteriaOf, isLanding, isEpic, statusesOf, epicProgress, waitsFor, isStopped, answersFor, reportOf, taskStatus, elapsed, isStalled, routeBody, routeOptions, pipelineChangesFiles, taskRoute, type Project, type State, type Status, type Task, stepType } from '../platform/api';
import { useT, type Dict } from '../platform/i18n';
import { KnowledgeEditor } from '../knowledge/KnowledgeEditor';
import type { EditorHandle } from '../knowledge/typedText';
import { WatchCardLine } from './WatchLine';
import { columnOrder } from './columnOrder';
import { PullChip } from '../platform/PullRow';
import { ReplayNote, draftAt, fieldMark, saveMark, skipReplay, useDraft, useDraftFill, type Owned } from '../platform/drafts';
import { NEW_ITEM } from '../../../server/src/platform/draft.shared';

interface Props {
  project: Project; tasks: Task[]; state: State;
  openTask: string | null; onOpen: (id: string) => void; notify: (m: string) => void; onAsk?: (text: string) => void;
}

interface Edits { changed: boolean; save: () => void; reset: () => void }
interface Shown { views: SavedView[]; saved: SavedView | null; builtIn: string | null; view: BoardView; edits: Edits; pick: (id: string | null) => void; change: (f: Partial<BoardView>) => void }
type Draft = Partial<Pick<BoardView, (typeof SAVED_PARTS)[number]>>;
const draftOf = (f: Partial<BoardView>): Draft => Object.fromEntries(SAVED_PARTS.filter((part) => part in f).map((part) => [part, f[part]]));
const sameSettings = (a: ViewSettings, b: ViewSettings) => JSON.stringify(a) === JSON.stringify(b);

function useSavedEdits(projectId: string, saved: SavedView | null, notify: (m: string) => void) {
  const [drafts, setDrafts] = useState<Record<string, Draft>>({});
  const draft = saved ? drafts[saved.id] : undefined;
  const drop = (id: string) => setDrafts((all) => Object.fromEntries(Object.entries(all).filter(([one]) => one !== id)));
  const edit = (f: Partial<BoardView>) => { if (saved) setDrafts((all) => ({ ...all, [saved.id]: { ...all[saved.id], ...draftOf(f) } })); };
  const viewOf = (own: BoardView): BoardView => (saved ? { ...fromSaved(own, saved.settings), ...draft } : own);
  const editsOf = (own: BoardView): Edits => {
    const stored = saved ? toSaved(fromSaved(own, saved.settings), saved.settings) : null;
    const now = saved ? toSaved(viewOf(own), saved.settings) : null;
    const changed = !!saved && !!draft && !!stored && !!now && !sameSettings(stored, now);
    return {
      changed,
      save: () => { if (saved && now) saveView(projectId, { id: saved.id, name: saved.name, settings: now }).then(() => drop(saved.id)).catch((e: Error) => notify(e.message)); },
      reset: () => { if (saved) drop(saved.id); },
    };
  };
  return { edit, viewOf, editsOf };
}

function useBoardView(project: Project, state: State, notify: (m: string) => void): Shown {
  const store = `duckdock-view:${project.id}`;
  const [own, setOwn] = useState<BoardView>(() => { try { const kept: unknown = JSON.parse(localStorage.getItem(store) ?? '{}'); return { ...FIRST_VIEW, ...(typeof kept === 'object' ? kept : {}), filter: readFilter(typeof kept === 'object' && kept !== null && 'filter' in kept ? kept.filter : undefined) }; } catch { return FIRST_VIEW; } });
  const views = (state.views ?? []).filter((v) => v.project_id === project.id && v.collection === TASKS);
  const [picked, setPicked] = useState(() => localStorage.getItem(`${store}:picked`));
  const saved = views.find((v) => v.id === picked) ?? null;
  const builtIn = picked === EPICS || picked === ARCHIVE ? picked : null;
  const pick = (id: string | null) => { if (id) localStorage.setItem(`${store}:picked`, id); else localStorage.removeItem(`${store}:picked`); setPicked(id); };
  const { edit, viewOf, editsOf } = useSavedEdits(project.id, saved, notify);
  const view = viewOf(own);
  const change = (f: Partial<BoardView>) => {
    const next = { ...view, ...f };
    setOwn((v) => { const kept = saved ? { ...v, query: next.query } : next; localStorage.setItem(store, JSON.stringify(kept)); return kept; });
    edit(f);
  };
  return { views, saved, builtIn, view, edits: editsOf(own), pick, change };
}

function passing(all: Task[], view: BoardView, project: Project, state: State): Task[] {
  const words = view.query.toLowerCase().split(/\s+/).filter(Boolean);
  const found = words.length ? all.filter((task) => words.every((w) => `${task.title} ${task.description}`.toLowerCase().includes(w))) : all;
  return filteredTasks(found, view.filter, project, state, Date.now());
}
function epicIn(filter: Filter): string {
  const only = nodesOf(filter).length === 1 && 'and' in filter ? conditionsOf(filter)[0] : undefined;
  if (only?.property !== FIELD.epic) return '';
  if (only.op === 'is_empty') return NO_EPIC;
  const values = listOf(only);
  return only.op === 'is' && values.length === 1 ? values[0] ?? '' : '';
}

interface Plan { layout: (typeof LAYOUTS)[number]; statuses: ReturnType<typeof statusesOf>; groupable: Property[]; grouped: Property | undefined; bySteps: ReturnType<typeof projectFlow>; byStatus: boolean; cols: Col[]; colOf: (task: Task) => string }
function planOf(t: Dict, project: Project, state: State, view: BoardView): Plan {
  const statuses = statusesOf(project);
  const groupable = schemaOf(project).filter((p) => p.type === 'select');
  const grouped = groupable.find((p) => p.id === view.group);
  const bySteps = view.group === STEPS ? projectFlow(project, state) : undefined;
  return { layout: view.mode === 'table' ? 'table' : 'board', statuses, groupable, grouped, bySteps, byStatus: !grouped && !bySteps, ...(bySteps ? stepColumns(t, mainWay(bySteps), statuses, state) : columnsOf(t, grouped, statuses)) };
}

interface DropChange { status?: Status; props?: Record<string, unknown>; parent_id?: string | null }
function dropChange(task: Task, col: string, epic: string | null | undefined, plan: Plan): DropChange | null {
  const regrouped = epic !== undefined && (task.parent_id ?? null) !== epic;
  const parent = regrouped ? { parent_id: epic } : {};
  if (plan.grouped) return plan.colOf(task) === col && !regrouped ? null : { props: { [plan.grouped.id]: col || null }, ...parent };
  const status = plan.statuses.find((s) => s.id === col)?.state;
  if (!status) return null;
  const moved = task.status !== status;
  return moved || regrouped ? { ...(moved ? { status } : {}), ...parent } : null;
}

function accepts(col: Col, task: Task | null, current: string): boolean {
  if (!task || !col.droppable) return !task || col.droppable;
  if (!col.state || col.id === current) return true;
  return personMoves(task.status).includes(col.state);
}

const bare = (builtIn: string | null, count: number, adding: boolean) => !builtIn && !count && !adding;
const asTable = (layout: string, builtIn: string | null, archive: boolean) => (layout === 'table' && !builtIn) || archive;

function useNewTaskForm() {
  const [adding, setAdding] = useState(false);
  const [given, setGiven] = useState<string | undefined>(undefined);
  useNewTaskAsk(useCallback((route: string) => { setGiven(route); setAdding(true); }, []));
  const replayed = draftAt(useDraft(), 'board', NEW_ITEM);
  return { adding, setAdding, given, replayed, shown: adding || !!replayed, key: replayed?.draft.id ?? NEW_ITEM, close: () => { setAdding(false); setGiven(undefined); } };
}

interface Pickable { plan: Plan; table: boolean; onBoard: boolean; rows: Task[]; cards: Task[] }
function useBoardPicks({ plan, table, onBoard, rows, cards }: Pickable) {
  const picks = usePicks();
  const pickable = table ? rows : onBoard ? cards : [];
  const chosen = pickable.filter((x) => picks.ids.includes(x.id));
  const order = plan.cols.flatMap((c) => cards.filter((x) => plan.colOf(x) === c.id).sort(columnOrder)).map((x) => x.id);
  return { picks, chosen, order };
}

export function Board({ project, tasks, state, openTask, onOpen, notify, onAsk }: Props) {
  const newTask = useNewTaskForm();
  const { adding, setAdding } = newTask;
  const act = useCallback<Act>((work) => { work.catch((e: Error) => notify(e.message)); }, [notify]);
  const t = useT();
  const shown = useBoardView(project, state, notify);
  const { views, saved, builtIn, view, pick, change } = shown;
  const archive = builtIn === ARCHIVE;
  const put = tasks.filter((task) => !!task.archived).length;
  const all = tasks.filter((task) => !!task.archived === archive);
  tasks = passing(all, view, project, state);
  const epic = epicIn(view.filter);

  const epics = all.filter(isEpic);
  const cards = tasks.filter((task) => !isEpic(task));
  const rows = epic ? [...all.filter((task) => task.id === epic), ...tasks] : tasks;
  const plan = planOf(t, project, state, view);
  const none = bare(builtIn, all.length, adding);
  const onBoard = plan.layout === 'board' && !builtIn && !none;
  const lanes = view.lanes && epics.length > 0 && !epic;
  const [dragging, setDragging] = useState<Task | null>(null);
  const table = asTable(plan.layout, builtIn, archive);
  const { picks, chosen, order } = useBoardPicks({ plan, table, onBoard, rows, cards });
  const dropInto = (col: string, id: string, epic?: string | null) => {
    setDragging(null);
    const task = cards.find((x) => x.id === id);
    const body = task ? dropChange(task, col, epic, plan) : null;
    if (task && body) void finishing(task, body.status, t).then((go) => (go ? api(`/tasks/${id}`, 'PATCH', body) : null)).catch((e: Error) => notify(e.message));
  };
  const columns = { cols: plan.cols, colOf: plan.colOf, state, openTask, onOpen, act, notify, dragging, onDrag: setDragging, pick: { picks, order }, onAdd: () => setAdding(true), onArchiveDone: () => { api(`/projects/${project.id}/archive-done`, 'POST').catch((e) => notify(e.message)); } };

  return (
    <div className="board-wrap">
      <ViewTabs projectId={project.id} views={views} fixed={[{ id: EPICS, name: t.table.modes.epics }, { id: ARCHIVE, name: put > 0 ? `${t.table.modes.archive} ${put}` : t.table.modes.archive }]} picked={saved?.id ?? builtIn} onPick={pick} current={toSaved(view, FIRST_SAVED)} notify={notify}
        end={<>{shown.edits.changed && <ViewEdits edits={shown.edits} />}<FindTasks query={view.query} onChange={(query) => shown.change({ query })} /></>}
      />
      <BoardBar shown={shown} plan={plan} project={project} state={state} all={all} epic={epic} hidden={all.length - tasks.length} onAdd={() => setAdding(true)} notify={notify} />
      {newTask.shown && <NewTask key={newTask.key} project={project} state={state} epics={epics} epic={epic} shows={saved} route={newTask.given} replayed={newTask.replayed} onDone={newTask.close} notify={notify} />}
      <AllHidden count={all.length} shown={tasks.length} onClear={() => change({ filter: EMPTY_FILTER, query: '' })} />
      <BulkBar tasks={chosen} picks={picks} notify={notify} more={<ReleaseSelected picked={chosen} state={state} notify={notify} />} />
      {builtIn === EPICS && <Epics project={project} tasks={tasks} all={all} state={state} openTask={openTask} onOpen={onOpen} notify={notify} />}
      {none ? <BoardEmpty onAsk={onAsk} onAdd={() => setAdding(true)} /> : table && (
        <>
          {archive && !all.length && <Text type="supporting" color="secondary">{t.board.archiveEmpty(project.archive_days ?? 0)}</Text>}
          <TaskTable byStatus={plan.byStatus} picks={picks} act={act} notify={notify} groups={archive ? undefined : { list: plan.cols.map((c) => ({ id: c.id, name: c.name, hideEmpty: c.hideEmpty, mark: <span className={`pip pip-${c.color}`} /> })), of: plan.colOf }} tasks={rows} schema={schemaOf(project)} statuses={plan.statuses} state={state} view={view.table} onView={(table) => change({ table })} openTask={openTask} onOpen={onOpen} />
        </>
      )}
      {onBoard && (lanes ? <Lanes columns={columns} cards={cards} epics={epics} onDrop={dropInto} /> : <Columns {...columns} tasks={cards} onDrop={(col, id) => dropInto(col, id)} className="board" />)}
    </div>
  );
}

function FindTasks({ query, onChange }: { query: string; onChange: (query: string) => void }) {
  const t = useT();
  return <label className={`view-find${query ? ' filled' : ''}`}><NavIcon name="search" /><input type="search" value={query} onChange={(e) => onChange(e.target.value)} placeholder={t.table.search} aria-label={t.table.search} /></label>;
}

interface BoardBarProps { shown: Shown; plan: Plan; project: Project; state: State; all: Task[]; epic: string; hidden: number; onAdd: () => void; notify: (m: string) => void }
const LAYOUT_ICON: Record<(typeof LAYOUTS)[number], IconName> = { board: 'board', table: 'list' };

function BoardBar({ shown, plan, project, state, all, epic, hidden, onAdd, notify }: BoardBarProps) {
  const t = useT();
  const { view, builtIn, change } = shown;
  const { layout, grouped, bySteps } = plan;
  const onBoard = layout === 'board' && !builtIn;
  const epics = all.filter(isEpic);
  return (
    <div className="view-bar">
      <div className="view-switch" role="tablist" aria-label={t.table.view}>
        {LAYOUTS.map((mode) => <button key={mode} role="tab" aria-selected={layout === mode} aria-label={t.table.modes[mode]} className={`tip${layout === mode ? ' on' : ''}`} disabled={builtIn !== null} onMouseDown={keepFocus} onClick={() => change({ mode })}><NavIcon name={LAYOUT_ICON[mode]} /></button>)}
      </div>
      <FilterBar filter={view.filter} fields={filterFields(t, project, state, all)} onChange={(filter) => change({ filter })} hidden={hidden} onClear={() => change({ filter: EMPTY_FILTER, query: '' })} />
      <span className="spacer" />
      {onBoard && <Popover label={t.moves.howTitle} width={420} placement="below" alignment="end" content={<HowStatuses project={project} state={state} />}><Button variant="ghost" size="sm" label={t.moves.howTitle} /></Popover>}
      {!builtIn && <DisplayMenu shown={shown} plan={plan} steps={!!projectFlow(project, state)} lanes={onBoard && epics.length > 0 && !epic} />}
      <ReleaseButton project={project} tasks={state.tasks} notify={notify} />
      {(layout === 'table' || grouped || bySteps) && !builtIn && <Button variant="ghost" size="sm" label={t.board.addTask} onClick={onAdd} />}
    </div>
  );
}

function ViewEdits({ edits }: { edits: Edits }) {
  const t = useT();
  return (
    <span className="view-edits" role="status">
      <Text type="supporting" color="secondary">{t.views.changed}</Text>
      <Button variant="ghost" size="sm" label={t.views.save} onClick={edits.save} />
      <Button variant="ghost" size="sm" label={t.views.reset} onClick={edits.reset} />
    </span>
  );
}

function AllHidden({ count, shown, onClear }: { count: number; shown: number; onClear: () => void }) {
  const t = useT();
  if (!count || shown) return null;
  return (
    <section className="filter-all-hidden" role="status">
      <Text color="secondary">{t.filters.allHidden(count)}</Text>
      <Button variant="secondary" size="sm" label={t.filters.clear} onClick={onClear} />
    </section>
  );
}

function DisplayMenu({ shown: { view, change }, plan: { groupable, grouped, bySteps }, steps, lanes }: { shown: Shown; plan: Plan; steps: boolean; lanes: boolean }) {
  const t = useT();
  if (!groupable.length && !steps && !lanes) return null;
  const now = bySteps ? STEPS : grouped?.id ?? STATUSES;
  const groups = [{ id: STATUSES, name: t.views.groupByStatus }, ...(steps ? [{ id: STEPS, name: t.views.groupBySteps }] : []), ...groupable.map((p) => ({ id: p.id, name: p.name }))];
  return (
    <DropdownMenu button={{ label: t.views.display, variant: 'ghost', size: 'sm' }} alignment="end">
      <DropdownMenuGroup title={t.views.groupBy}>
        <DropdownMenuRadioGroup label={t.views.groupBy} value={now} onChange={(group) => change({ group })}>
          {groups.map((one) => <DropdownMenuRadioItem key={one.id} value={one.id} label={one.name} />)}
        </DropdownMenuRadioGroup>
      </DropdownMenuGroup>
      {lanes && (
        <DropdownMenuGroup title={t.views.rows}>
          <DropdownMenuCheckboxItem label={t.board.byEpic} value={view.lanes} onChange={(on) => change({ lanes: on })} />
        </DropdownMenuGroup>
      )}
    </DropdownMenu>
  );
}

function Lanes({ columns, cards, epics, onDrop }: { columns: Omit<ColumnsProps, 'tasks' | 'className'>; cards: Task[]; epics: Task[]; onDrop: (col: string, id: string, epic: string | null) => void }) {
  const t = useT();
  return (
    <div className="lanes">
      <Columns {...columns} tasks={cards} headsOnly className="board lane-heads" />
      {[...epics, null].map((epic) => {
        const own = cards.filter((x) => (x.parent_id ?? null) === (epic?.id ?? null));
        const progress = epic ? epicProgress(epic, columns.state.tasks.filter((one) => !one.archived)) : null;
        if (!epic && !own.length) return null;
        return (
          <section key={epic?.id ?? NO_EPIC} className="epic-lane">
            <header className="lane-head">
              {epic ? <button className="link" onClick={() => columns.onOpen(epic.id)}><EpicChip epic={epic} /></button> : <Text color="secondary">{t.board.noEpic}</Text>}
              {progress && <span className="epic-progress" title={t.board.epicFollows(progress.done, progress.tasks.length)}><Text type="supporting" color="secondary" hasTabularNumbers>{`${progress.done}/${progress.tasks.length}`}</Text><progress className="epic-bar" value={progress.done} max={Math.max(progress.tasks.length, 1)} aria-label={t.board.epicTasks(progress.done, progress.tasks.length)} /></span>}
            </header>
            <Columns {...columns} tasks={own} bare onDrop={(col, id) => onDrop(col, id, epic?.id ?? null)} className="board lane-row" />
          </section>
        );
      })}
    </div>
  );
}

const NO_EPIC = '-';
function stepColumns(t: Dict, way: Stage[], statuses: ReturnType<typeof statusesOf>, state: State): { cols: Col[]; colOf: (task: Task) => string } {
  const landing = (s: Status) => statuses.find((x) => x.state === s && isLanding(x, statuses));
  const end = (s: Status, extra: Partial<Col> = {}): Col[] => { const at = landing(s); return at ? [{ id: at.id, name: at.name, color: at.color, hint: t.status[s].hint, droppable: true, state: s, ...extra }] : []; };
  const steps = way.map((stage): Col => ({ id: stage.id, name: stage.name, color: statuses.find((x) => x.id === stage.status)?.color ?? 'blue', hint: t.board.stepColumnHint, droppable: false }));
  const colOf = (task: Task) => {
    const resting = WAITING.includes(task.status) ? landing(task.status) : undefined;
    if (resting) return resting.id;
    const { stage } = taskRoute(task, state);
    return way.find((s) => s.id === stage?.id)?.id ?? way.find((s) => s.name === stage?.name)?.id ?? OTHER;
  };
  return { cols: [...end('backlog', { adds: true }), ...end('ready'), ...steps, { id: OTHER, name: t.views.otherFlow, color: 'gray', hint: t.views.otherFlowHint, droppable: false, hideEmpty: true }, ...end('blocked'), ...end('done', { archives: true })], colOf };
}
function columnsOf(t: Dict, grouped: Property | undefined, statuses: ReturnType<typeof statusesOf>): { cols: Col[]; colOf: (task: Task) => string } {
  if (grouped) {
    const choices = (grouped.options ?? []).map((o) => ({ id: o.id, name: o.name, color: o.color, hint: '', droppable: true }));
    return { cols: [...choices, { id: '', name: t.views.noValue(grouped.name), color: 'gray', hint: '', droppable: true }], colOf: (task) => String(valuesOf(task)[grouped.id] ?? '') };
  }
  const cols = statuses.map((s): Col => { const landing = isLanding(s, statuses); return { id: s.id, name: s.name, color: s.color, hint: landing ? t.status[s.state].hint : t.board.stepColumnHint, droppable: landing, state: s.state, adds: landing && s.state === 'backlog', archives: landing && s.state === 'done' }; });
  return { cols, colOf: (task) => taskStatus(task, statuses)?.id ?? '' };
}
interface Col { id: string; name: string; color: string; hint: string; droppable: boolean; state?: Status; hideEmpty?: boolean; adds?: boolean; archives?: boolean }
interface ColumnsProps {
  cols: Col[]; colOf: (task: Task) => string; tasks: Task[]; state: State; openTask: string | null; className: string;
  onOpen: (id: string) => void; onAdd: () => void; onArchiveDone: () => void; onDrop?: (col: string, id: string) => void;
  act: Act; notify: (m: string) => void; dragging: Task | null; onDrag: (task: Task | null) => void;
   pick?: BoardPick;
   headsOnly?: boolean;
   bare?: boolean;
}
const classesOf = (base: string, flags: Record<string, boolean>) => [base, ...Object.keys(flags).filter((name) => flags[name])].join(' ');
interface BoardPick { picks: Picks; order: string[] }
interface HeadProps { col: Col; count: number; fold?: { folded: boolean; onToggle: () => void } | undefined; onAdd: () => void; onArchiveDone: () => void; own?: { pick: BoardPick; ids: string[] } | undefined }
function ColumnHead({ col, count, fold, onAdd, onArchiveDone, own }: HeadProps) {
  const t = useT();
  const parts = (
    <>
      {own && own.ids.length > 0 && <span className="column-pick" role="presentation" onClick={(e) => e.stopPropagation()}><CheckboxInput label={t.task.bulkPickGroup(col.name)} isLabelHidden size="sm" value={groupPick(own.pick.picks.ids, own.ids)} onChange={(on) => own.pick.picks.set(withGroup(own.pick.picks.ids, own.ids, on))} /></span>}
      <span className={`pip pip-${col.color}`} />
      <Text weight="semibold" maxLines={1}>{col.name}</Text>
      <Text color="secondary" hasTabularNumbers>{count}</Text>
      <span className="spacer" />
    </>
  );
  if (fold) return <button type="button" className="column-head column-fold" aria-expanded={!fold.folded} title={fold.folded ? col.name : col.hint || undefined} onClick={fold.onToggle}>{parts}</button>;
  return (
    <header className="column-head" title={col.hint || undefined}>
      {parts}
      {col.adds && <Button variant="ghost" size="sm" label={t.board.addTask} onClick={onAdd} />}
      {col.archives && count > 0 && <Button variant="ghost" size="sm" label={t.board.archiveAll} onClick={onArchiveDone} />}
    </header>
  );
}

function useOpened(): [string[], (id: string) => void] {
  const [opened, setOpened] = useState<string[]>([]);
  return [opened, (id) => setOpened((list) => (list.includes(id) ? list.filter((one) => one !== id) : [...list, id]))];
}

function Columns({ cols, colOf, tasks, state, openTask, className, onOpen, onAdd, onArchiveDone, onDrop, headsOnly, bare, act, notify, dragging, onDrag, pick }: ColumnsProps) {
  const t = useT();
  const [over, setOver] = useState<string | null>(null);
  const [opened, toggle] = useOpened();
  const from = dragging ? colOf(dragging) : '';
  const folds = !headsOnly && !bare;
  return (
    <main className={classesOf(className, { 'board-folds': folds, picking: !!pick && pick.picks.ids.length > 0 })}>
      {cols.map((col) => {
        const items = tasks.filter((x) => colOf(x) === col.id).sort(columnOrder);
        const foldable = folds && !items.length && !col.adds;
        const folded = foldable && !opened.includes(col.id);
        const { hint } = col;
        if (col.hideEmpty && !items.length) return null;
        const head = <ColumnHead col={col} count={items.length} fold={foldable ? { folded, onToggle: () => toggle(col.id) } : undefined} onAdd={onAdd} onArchiveDone={onArchiveDone} own={pick && !headsOnly ? { pick, ids: items.map((x) => x.id) } : undefined} />;
        if (headsOnly) return <section key={col.id} className="column column-head-only">{head}</section>;
        const open = accepts(col, dragging, from);
        const droppable = open && onDrop;
        const shut = !!dragging && !open;
        return (
          <section
            key={col.id}
            className={classesOf('column', { over: !!dragging && over === col.id, bare: bare === true, shut, folded })}
            onDragOver={droppable ? (e) => { e.preventDefault(); setOver(col.id); } : undefined}
            onDragLeave={(e) => { if (!e.currentTarget.contains(e.relatedTarget as Node)) setOver(null); }}
            onDrop={droppable ? (e) => { setOver(null); onDrop(col.id, e.dataTransfer.getData('text/plain')); } : undefined}
          >
            {!bare && head}
            {shut && <div className="column-shut" role="note"><Text type="supporting" weight="medium">{t.moves.agentsMove}</Text><Text type="supporting" color="secondary">{t.moves.agentsMoveHint}</Text></div>}
            {items.map((x) => <TaskCard key={x.id} task={x} state={state} isOpen={openTask === x.id} onOpen={onOpen} act={act} notify={notify} onDrag={onDrag} pick={pick} />)}
            {!items.length && !bare && !shut && <Text type="supporting" color="secondary">{hint}</Text>}
          </section>
        );
      })}
    </main>
  );
}

const STEPS = '$steps';
const STATUSES = '';
const OTHER = '$other';
const WAITING: Status[] = ['backlog', 'ready', 'done', 'blocked'];
const LAYOUTS = ['board', 'table'] as const;
const EPICS = '$epics';
const ARCHIVE = '$archive';
interface BoardView { mode: (typeof LAYOUTS)[number]; group: string; query: string; filter: Filter; table: TableView; lanes: boolean }
const TASKS = 'tasks';
const SAVED_PARTS = ['mode', 'group', 'filter', 'table', 'lanes'] as const;
const FIRST_SAVED: ViewSettings = { layout: 'board', group: '', filter: { and: [] }, sort: null, lanes: false, open: 'side' };
function fromSaved(own: BoardView, s: ViewSettings): BoardView {
  return { ...own, mode: s.layout, group: s.group ?? '', filter: s.filter, table: s.sort ? { sort: s.sort.property, desc: s.sort.desc } : own.table, lanes: s.lanes };
}
function toSaved(view: BoardView, was: ViewSettings): ViewSettings {
  return { ...was, layout: view.mode === 'table' ? 'table' : 'board', group: view.group, filter: view.filter, sort: { property: view.table.sort, desc: view.table.desc }, lanes: view.lanes };
}
const FIRST_VIEW: BoardView = { mode: 'table', group: '', query: '', filter: EMPTY_FILTER, table: { sort: 'priority', desc: false }, lanes: false };

function CardPulls({ task }: { task: Task }) {
  const pulls = task.pulls ?? [];
  if (task.watch && !task.watch.ended) return <WatchCardLine watch={task.watch} />;
  return pulls.length ? <div className="card-meta card-pulls">{pulls.map((pull) => <PullChip key={pull.id} pull={pull} />)}</div> : null;
}

function routeOwner(t: Dict, task: Task, state: State, names: DeciderNames): string {
  const { stage, agent } = taskRoute(task, state);
  if (agent) return `${agent.name} · ${engineLabel(state.runtimes, agent.runtime)}`;
  return stage ? performerText(t, stage, state.agents, names) : t.board.withoutAgent;
}

const byPeopleOrAgents = (step: { kind: string }): boolean => stepType(step.kind)?.performer !== 'dock';

function soloRoute(t: Dict, task: Task, state: State, names: DeciderNames, me: string | null): string {
  const { agent } = taskRoute(task, state);
  const project = state.projects.find((p) => p.id === task.project_id);
  if (!agent || !project || task.called_by) return '';
  return routeText(t, agentSteps(agent, project).filter(byPeopleOrAgents).map((step) => ({ ...step, agent_id: agent.id })), state.agents, names, { me });
}

function CardRoute({ task, state }: { task: Task; state: State }) {
  const t = useT();
  const names = useDeciderNames();
  const me = useContext(MeContext);
  const { pipeline, stage, agent } = taskRoute(task, state);
  const inPipeline = pipeline && showsStep(task.status);
  const route = pipeline ? '' : soloRoute(t, task, state, names, me);
  return (
    <div className="card-meta">
      {inPipeline && stage ? <Badge variant={stepType(stage.kind)?.performer === 'human' ? 'purple' : 'blue'} label={stage.name} /> : null}
      {agent && (inPipeline || !pipeline) && <Blob look={lookOf(agent)} size={16} busy={task.status === 'running'} saying={task.activity} />}
      <span className="card-route" title={route || undefined}><Text type="supporting" color="secondary" maxLines={1}>{pipeline && !inPipeline ? pipeline.name : route || routeOwner(t, task, state, names)}</Text></span>
    </div>
  );
}

const WAIT_LINES = 2;
function ReadyLine({ task }: { task: Task }) {
  const reason = useWaitReason(task);
  const said = queueWaitOf(task)?.kind === 'needs' ? null : reason;
  if (said) return <div className="card-wait" title={said}><Text type="supporting" color="secondary" maxLines={WAIT_LINES}>{said}</Text></div>;
  return task.activity ? <div className="activity"><code>{task.activity}</code></div> : null;
}

function CardActivity({ task, stalled, now }: { task: Task; stalled: boolean; now: number }) {
  const t = useT();
  if (task.status === 'ready') return <ReadyLine task={task} />;
  if (task.hold_repeats > 1 && (task.status === 'review' || task.status === 'blocked')) return <div className="card-meta"><Badge variant="red" label={t.board.repeats(task.hold_repeats)} /></div>;
  if (task.status !== 'running') return null;
  return <div className="activity"><code>{stalled ? t.common.noActivityFor(elapsed(task.heartbeat, now, t)) : task.activity || `${harbourWord(t.common.harbour, task.id, now)}…`}</code></div>;
}

function CardSpend({ task, now }: { task: Task; now: number }) {
  const t = useT();
  if (!(task.status === 'running' || tokensOf(task) > 0 || task.loops > 0)) return null;
  return (
    <div className="card-meta">
      {task.status === 'running' && <Text type="supporting" color="secondary" hasTabularNumbers>{elapsed(task.run_started, now, t)}</Text>}
      {task.loops > 0 && <Text type="supporting" color="secondary">{t.common.reworks(task.loops)}</Text>}
      {tokensOf(task) > 0 && <Text type="supporting" color="secondary" hasTabularNumbers>{tokensCount(t, tokensOf(task))}</Text>}
    </div>
  );
}

function CardPlace({ task, state }: { task: Task; state: State }) {
  const t = useT();
  const id = task.placed_on ?? task.place_id;
  if (!id || id === LOCAL_PLACE) return null;
  const name = state.places?.find((one) => one.id === id)?.name ?? id;
  return <div className="card-meta"><Text type="supporting" color="secondary" maxLines={1}>{t.places.on(name)}</Text></div>;
}

function CardMarks({ task }: { task: Task }) {
  const t = useT();
  const unmerged = task.status === 'done' && reportOf(task).decided?.kind === 'closed';
  if (task.origin !== 'lead' && !unmerged) return null;
  return (
    <div className="card-meta">
      {task.origin === 'lead' && <span title={t.moves.byLeadHint}><Badge variant="neutral" label={t.moves.byLead} /></span>}
      {unmerged && <Badge variant="warning" label={t.moves.notMerged} />}
    </div>
  );
}

function criteriaText(t: Dict, task: Task): string {
  const criteria = criteriaOf(task);
  const marked = criteria.filter((c) => c.done).length;
  if (!criteria.length) return '';
  if (task.status !== 'done' || marked > 0) return t.board.criteria(marked, criteria.length);
  const said = reportOf(task).work?.criteria ?? [];
  return said.length ? t.board.criteriaReported(said.filter((c) => c.met).length, said.length) : '';
}

function CardCriteria({ task }: { task: Task }) {
  const t = useT();
  const text = criteriaText(t, task);
  return text ? <div className="card-meta"><Text type="supporting" color="secondary" hasTabularNumbers>{text}</Text></div> : null;
}

function CardPick({ task, pick }: { task: Task; pick: BoardPick }) {
  const t = useT();
  const ranged = useRef(false);
  return (
    <span className="card-pick" role="presentation" onClickCapture={(e) => { ranged.current = e.shiftKey; }} onClick={(e) => e.stopPropagation()} onKeyDown={(e) => e.stopPropagation()}>
      <CheckboxInput label={t.task.bulkPick(task.title)} isLabelHidden size="sm" value={pick.picks.ids.includes(task.id)} onChange={(on) => pick.picks.toggle(pick.order, task.id, on, ranged.current)} />
    </span>
  );
}

function TaskCard({ task, state, isOpen, onOpen, act, notify, onDrag, pick }: { task: Task; state: State; isOpen: boolean; onOpen: (id: string) => void; act: Act; notify: (m: string) => void; onDrag: (task: Task | null) => void; pick?: BoardPick | undefined }) {
  const t = useT();
  const now = useClock(task.status === 'running');
  const stalled = isStalled(task, now);
  const values = valuesOf(task);
  const parent = task.parent_id ? state.tasks.find((x) => x.id === task.parent_id) : undefined;
  const waits = task.status === 'ready' || task.status === 'backlog' ? waitsFor(task, state.tasks) : [];
  const stoppedNeed = waits.find(isStopped);
  const asker = answersFor(task, state.tasks);
  const chips = schemaOf(state.projects.find((p) => p.id === task.project_id)).filter((p) => p.type === 'select' && values[p.id] !== undefined);
  return (
    <TaskContext task={task} act={act} notify={notify} onOpen={onOpen}>
    <article
      className={classesOf('card', { open: isOpen, picked: !!pick?.picks.ids.includes(task.id) })} {...taskMark(task.id)}
      draggable tabIndex={0} role="button"
      onDragStart={(e) => { e.dataTransfer.setData('text/plain', task.id); onDrag(task); }}
      onDragEnd={() => onDrag(null)}
      onClick={() => onOpen(task.id)}
      onKeyDown={(e) => { if (e.key === 'Enter') onOpen(task.id); }}
    >
      <div className="card-title">
        {pick && <CardPick task={task} pick={pick} />}
        <StatusMark status={task.status} stalled={stalled} label={stalled ? t.common.noActivity : shownStatusOf(t, state.projects.find((p) => p.id === task.project_id), task)} />
        <AutonomyMark task={task} tasks={state.tasks} />
        <Text weight="medium" wordBreak="break-word">{task.title}</Text>
        <TaskWatchers taskId={task.id} />
        <TaskQuick menuOnly task={task} act={act} notify={notify} onOpen={onOpen} />
      </div>
      <TaskBadges task={task} />
      <CardPulls task={task} />
      <CardActivity task={task} stalled={stalled} now={now} />
      {parent && <div className="card-meta"><button className="link" onClick={(e) => { e.stopPropagation(); onOpen(parent.id); }}><EpicChip epic={parent} /></button></div>}
      <CardMarks task={task} />
      <CardPlace task={task} state={state} />
      {asker && <div className="card-meta"><Text type="supporting" color="secondary" maxLines={1}>{t.board.answerFor(asker.title)}</Text></div>}
      {waits.length > 0 && <div className="card-meta card-waits" title={waits.map((x) => x.title).join('\n')}><Text type="supporting" color="secondary" maxLines={2}>{stoppedNeed ? t.board.waitsStopped(stoppedNeed.title, reportOf(stoppedNeed).held?.text ?? '') : t.board.waitsFor(waits.length, waits[0]?.title ?? '')}</Text></div>}
      {chips.length > 0 && <div className="card-meta">{chips.map((p) => <OptionChip key={p.id} prop={p} value={values[p.id]} />)}</div>}
      <CardCriteria task={task} />
      <CardRoute task={task} state={state} />
      <CardSpend task={task} now={now} />
    </article>
    </TaskContext>
  );
}

const CHANGES = 'changes';
function routeChanges(state: State, route: string | undefined): boolean {
  if (!route) return true;
  const { pipeline_id, agent_id } = routeBody(route);
  const flow = state.pipelines.find((p) => p.id === pipeline_id);
  if (flow) return pipelineChangesFiles(flow);
  return state.agents.find((a) => a.id === agent_id)?.read_only !== 1;
}
const NO_CHANGES = 'result';

function startOf(project: Project, state: State, shows: SavedView | null, fallback: string, changes: boolean) {
  const types = schemaOf(project).find((p) => p.id === TYPE)?.options ?? [];
  const shown = shows ? listOf(conditionsOf(shows.settings.filter).find((r) => r.property === TYPE && r.op === 'is') ?? { property: TYPE, op: 'is' })[0] : undefined;
  const routeOf = (type: string) => {
    const flow = state.pipelines.find((p) => p.id === types.find((o) => o.id === type)?.flow);
    if (flow && pipelineChangesFiles(flow) === changes) return `p:${flow.id}`;
    return changes && project.pipeline_id ? `p:${project.pipeline_id}` : fallback;
  };
  return { types, first: types.find((o) => o.id === shown)?.id ?? types[0]?.id ?? '', routeOf };
}

function routeLine(t: Dict, at: { project: Project; state: State; names: DeciderNames }, route: string, worker: string): string {
  const { project, state, names } = at;
  const { pipeline_id, agent_id } = routeBody(route);
  if (agent_id) { const agent = state.agents.find((a) => a.id === agent_id); return agent ? routeText(t, agentSteps(agent, project).map((step) => ({ ...step, agent_id: agent.id })), state.agents, names) : ''; }
  const flow = projectFlow({ pipeline_id: pipeline_id ?? null }, state);
  const steps = flow ? mainWay(flow).filter((step) => !project.idle_steps?.includes(step.kind)).map((step) => (worker && takesTaskAgent(step) ? { ...step, agent_id: worker } : step)) : [];
  return routeText(t, steps, state.agents, names);
}

const leavesWorker = (state: State, route: string): boolean => !!projectFlow({ pipeline_id: routeBody(route).pipeline_id ?? null }, state)?.stages.some(takesTaskAgent);
const workerBody = (worker: string) => (worker ? { agent_id: worker } : {});
function useWorker(state: State, route: string): [string, (agent: string) => void] {
  const [chosen, setChosen] = useState('');
  return [leavesWorker(state, route) ? chosen : '', setChosen];
}

interface WorkerProps { state: State; route: string; worker: string; onPick: (agent: string) => void }
function WorkerChoice({ state, route, worker, onPick }: WorkerProps) {
  const t = useT();
  const { pipeline_id } = routeBody(route);
  const work = projectFlow({ pipeline_id: pipeline_id ?? null }, state)?.stages.filter((s) => s.kind === STEP.work) ?? [];
  if (!pipeline_id || !work.length) return null;
  if (!work.some(takesTaskAgent)) {
    const named = [...new Set(work.map((s) => state.agents.find((a) => a.id === s.agent_id)?.name ?? s.agent_id))].join(', ');
    return <Selector label={t.board.worker} description={t.board.setsWorkers(named)} isDisabled options={[{ value: '', label: named }]} value="" onChange={() => undefined} />;
  }
  const options = [{ value: '', label: t.board.workerAuto }, ...state.agents.map((a) => ({ value: a.id, label: t.route.agent(a.name, engineLabel(state.runtimes, a.runtime)) }))];
  return <Selector label={t.board.worker} description={t.board.workerHint} options={options} value={worker} onChange={(v) => onPick(v ?? '')} />;
}

function startFormOf(state: State, route: string): Record<string, unknown> | null {
  const id = routeBody(route).pipeline_id;
  return state.pipelines.find((p) => p.id === id)?.start_form ?? null;
}

const TONES = { gray: 'neutral', blue: 'blue', green: 'green', yellow: 'yellow', red: 'red', purple: 'purple' } as const;
function TaskBadges({ task }: { task: Task }) {
  if (!task.badges?.length) return null;
  return <div className="card-badges">{task.badges.map((badge) => <Badge key={`${badge.plugin}.${badge.id}`} variant={TONES[badge.tone]} label={badge.text} />)}</div>;
}

interface RouteChoiceProps { project: Project; state: State; options: { value: string; label: string }[]; route: string; worker: string; onPick: (route: string) => void }
function RouteChoice({ project, state, options, route, worker, onPick }: RouteChoiceProps) {
  const t = useT();
  const names = useDeciderNames();
  const [choosing, setChoosing] = useState(false);
  if (choosing) return <Selector label={t.board.route} options={options} value={route} onChange={(v) => v && onPick(v)} />;
  return (
    <div className="row">
      <Text type="supporting" color="secondary">{t.board.goesThrough(routeLine(t, { project, state, names }, route, worker) || (options.find((o) => o.value === route)?.label ?? '—'))}</Text>
      {options.length > 1 && <Button variant="ghost" size="sm" label={t.board.changeRoute} onClick={() => setChoosing(true)} />}
    </div>
  );
}

interface Typed { setTitle: (v: string) => void; setDescription: (v: string) => void; setType: (v: string) => void; setEpic: (v: string) => void; setSkills: (v: string[]) => void; setPages: (v: string[]) => void; setChanges: (v: boolean) => void }
const texts = (value: unknown): string[] => (Array.isArray(value) ? value.filter((one): one is string => typeof one === 'string') : []);
function typedInto(to: Typed, key: string, value: unknown) {
  if (key === 'title' && typeof value === 'string') to.setTitle(value);
  if (key === 'description' && typeof value === 'string') to.setDescription(value);
  if (key === 'props' && value && typeof value === 'object' && TYPE in value && typeof value[TYPE] === 'string') to.setType(value[TYPE]);
  if (key === 'parent_id' && typeof value === 'string') to.setEpic(value);
  if (key === 'skills') to.setSkills(texts(value));
  if (key === 'pages') to.setPages(texts(value));
  if (key === 'changes_files' && typeof value === 'boolean') to.setChanges(value);
}
const NEW_TASK_ORDER = ['title', 'description', 'props', 'parent_id', 'skills', 'pages', 'changes_files'];
function useNewTaskReplay(replayed: Owned | null, to: Typed, onDone: () => void) {
  useDraftFill(replayed ? { fill: replayed.fill, input: replayed.item.input, order: NEW_TASK_ORDER } : null, (key, value) => typedInto(to, key, value));
  const done = replayed ? () => skipReplay(replayed.draft) : onDone;
  return { done, started: replayed?.item.input.start === true, saving: (create: (status: Status | undefined, description: string | undefined) => void) => (replayed ? done : create) };
}
function SaveButtons({ blocked, started, typed, onSave }: { blocked: boolean; started: boolean; typed: RefObject<EditorHandle | null>; onSave: (status: Status | undefined, description: string | undefined) => void }) {
  const t = useT();
  return (
    <>
      <span {...(started ? {} : saveMark())}><Button label={t.board.toBacklog} isDisabled={blocked} onClick={() => onSave(undefined, typed.current?.flush())} /></span>
      <span {...(started ? saveMark() : {})}><Button variant="primary" label={t.common.startWork} isDisabled={blocked} onClick={() => onSave('ready', typed.current?.flush())} /></span>
    </>
  );
}

interface NewTaskProps { project: Project; state: State; epics: Task[]; shows: SavedView | null; epic: string; route?: string; replayed: Owned | null; onDone: () => void; notify: (m: string) => void }
function NewTask({ project, state, epics, epic: first, shows, route: given, replayed, onDone, notify }: NewTaskProps) {
  const t = useT();
  const [changes, setChanges] = useState(() => routeChanges(state, given));
  const options = routeOptions(state, t, changes);
  const [title, setTitle] = useState('');
  const [description, setDescription] = useState('');
  const [skills, setSkills] = useState<string[]>([]);
  const [pages, setPages] = useState<string[]>([]);
  const [epic, setEpic] = useState(first || NO_EPIC);
  const start = startOf(project, state, shows, options.find((o) => o.value.startsWith('a:'))?.value ?? options[0]?.value ?? '', changes);
  const { types } = start;
  const [type, setType] = useState(start.first);
  const [picked, setPicked] = useState<string | null>(given ?? null);
  const route = picked && options.some((o) => o.value === picked) ? picked : start.routeOf(type);
  const [worker, setWorker] = useWorker(state, route);
  const form = startFormOf(state, route);
  const lacks = state.pipelines.find((p) => p.id === routeBody(route).pipeline_id)?.lacks ?? [];
  const [inputs, setInputs] = useState<FieldValues | null>(null);
  const values = inputs ?? startingValues(fieldsOf(form, t.lang));
  const missing = form ? missingOf(fieldsOf(form, t.lang), values) : undefined;
  const blocked = !title.trim() || !!missing;
  const { done, started, saving } = useNewTaskReplay(replayed, { setTitle, setDescription, setType, setEpic, setSkills, setPages, setChanges }, onDone);
  const typedDescription = useRef<EditorHandle>(null);
  const save = saving((status: Status | undefined, typed: string | undefined) => {
    api<Task>('/tasks', 'POST', { project_id: project.id, title: title.trim(), description: typed ?? description, skills, pages, ...(type ? { props: { [TYPE]: type } } : {}), ...(epic === NO_EPIC ? {} : { parent_id: epic }), ...routeBody(route), ...workerBody(worker), changes_files: changes, ...(form ? { inputs: values } : {}) })
      .then((t) => (status ? api(`/tasks/${t.id}`, 'PATCH', { status }) : null))
      .then(onDone)
      .catch((e) => notify(e.message));
  });
  return (
    <Dialog isOpen onOpenChange={(open) => !open && done()} purpose="form" width={640} maxHeight="88dvh" padding={4}>
      <DialogHeader title={t.board.newTask} subtitle={project.name} onOpenChange={done} />
      <div className="form-body">
        <ReplayNote replay={replayed} notify={notify} />
        <div {...fieldMark('title')}><TextInput label={t.common.name} value={title} onChange={setTitle} hasAutoFocus={!replayed} placeholder={t.board.titlePlaceholder} /></div>
        <div className="doc-field" {...fieldMark('description')}>
          <Text type="label">{t.board.description}</Text>
          <Text type="supporting" color="secondary">{t.board.descriptionPlaceholder}</Text>
          <KnowledgeEditor compact value={description} onChange={setDescription} notify={notify} handle={typedDescription} />
        </div>
        {types.length > 0 && <div {...fieldMark('props')}><Selector label={t.board.type} options={types.map((o) => ({ value: o.id, label: o.name }))} value={type} onChange={(v) => v && setType(v)} /></div>}
        {epics.length > 0 && <div {...fieldMark('parent_id')}><Selector label={t.board.epic} options={[{ value: NO_EPIC, label: t.board.noEpic }, ...epics.map((x) => ({ value: x.id, label: x.title }))]} value={epic} onChange={(v) => v && setEpic(v)} /></div>}
        {form && (
          <section className="start-form">
            <Text type="label">{t.form.startForm}</Text>
            <Text type="supporting" color="secondary">{t.form.startFormHint}</Text>
            <SchemaForm schema={form} values={values} onChange={setInputs} projectId={project.id} notify={notify} />
          </section>
        )}
        <div {...fieldMark('skills')}><SkillPicker label={t.skills.title} hint={t.skills.taskHint} value={skills} onChange={setSkills} /></div>
        <div {...fieldMark('pages')}><PagePicker projectId={project.id} value={pages} onChange={setPages} /></div>
        <div {...fieldMark('changes_files')}><Selector label={t.board.result} options={[{ value: CHANGES, label: t.board.resultChanges }, { value: NO_CHANGES, label: t.board.resultNoChanges }]} value={changes ? CHANGES : NO_CHANGES} onChange={(v) => v && setChanges(v === CHANGES)} /></div>
        <RouteChoice project={project} state={state} options={options} route={route} worker={worker} onPick={setPicked} />
        <WorkerChoice state={state} route={route} worker={worker} onPick={setWorker} />
        <div className="row end">
          <Button variant="ghost" label={t.common.cancel} onClick={done} />
          {lacks.length > 0 && <Text type="supporting" color="secondary">{t.pipelines.cannotRun(lacks.join(' '))}</Text>}
          {missing && <Text type="supporting" color="secondary">{t.form.fillRequired(missing.title)}</Text>}
          <SaveButtons blocked={blocked} started={started} typed={typedDescription} onSave={save} />
        </div>
      </div>
    </Dialog>
  );
}
