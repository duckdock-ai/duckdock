import { canvasOptions } from '../platform/canvas';
import { canTurnOff } from '../../../server/src/shapes/performers.shared';
import { TryRun } from './TryRun';
import { TrialPanel, useTrial, type TrialRun } from './TrialPanel';
import { trialMarks, trialOutdated, withOutdated } from './flowTrial';
import type { Outdated } from '../platform/api';
import { canTry, TryStepDialog } from './TryStep';
import { useDark } from '../platform/theme';
import { reachOf } from './StepResources';
import { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState, type MouseEvent as ReactMouseEvent, type RefObject } from 'react';
import { More } from '../platform/More';
import { pageLink } from '../../../server/src/knowledge/links.shared';
import { GRID, MIN_ZOOM } from './flowLayout';
import { Background, ReactFlow, ReactFlowProvider, useInternalNode, useReactFlow, type FinalConnectionState } from '@xyflow/react';
import { CanvasControls } from './CanvasControls';
import { StepPicker } from './StepPicker';
import { useCanvasPicker, type CanvasPicker } from './useCanvasPicker';
import { useCanvasKeys } from './useCanvasKeys';
import { useCanvasStickies, type CanvasStickies } from './useCanvasStickies';
import { StickyContext } from './FlowSticky';
import { GroupContext, useGroupsExpanded, type GroupActions } from './FlowGroup';
import { groupedView, withMembersMoved } from './flowGroups';
import { COUNT_PERIODS, CountsControl, useFlowCounts, type CountPeriod } from './FlowCounts';
import { edgeTypes } from './FlowLine';
import { RunBanner, RunCanvas, RunsPanel, useRun } from './FlowRuns';
import type { RunShown } from './flowRun';
import '@xyflow/react/style.css';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { IconButton } from '@astryxdesign/core/IconButton';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { formSummary, StartFormEditor } from './StartFormEditor';
import { SettingGroup, SettingLink, SettingRow } from '../platform/SettingRows';
import { Switch } from '@astryxdesign/core/Switch';
import { DropdownMenu } from '@astryxdesign/core/DropdownMenu';
import { NumberInput } from '@astryxdesign/core/NumberInput';
import { Selector } from '@astryxdesign/core/Selector';
import { Text } from '@astryxdesign/core/Text';
import { TextArea } from '@astryxdesign/core/TextArea';
import { TextInput } from '@astryxdesign/core/TextInput';
import { AgentDialog } from '../agents/AgentForm';
import { api, END, PASS, START, stepType, type Agent, type Pipeline, type Point, type Project, type State } from '../platform/api';
import { ask } from '../platform/confirm';
import { PipelineTour } from './PipelineTour';
import { FlowContext, fromFlow, isGroup, isStage, liveMap, nodeTypes, performerText, withLive, type FlowNode, type RouteEdge, type StageNode, type StepAction } from './Flow';
import { stageIn } from './flowGraph';
import { FlowVersions } from './FlowVersions';
import { useT, type Dict } from '../platform/i18n';
import { NavIcon, type IconName } from '../platform/icons';
import { useAgentEdits, useFlowDraft } from './agentEdits';
import { DraftNote, draftAt, saveDraft, saveMark, useDraft, type Owned } from '../platform/drafts';
import { StepAnswersProvider } from './StepValues';
import { StepPanel } from './StepPanel';
import { LinePanel } from './LinePanel';
import { useFlowEditor, type FlowEditor } from './useFlowEditor';
import { useDeciderNames } from '../platform/deciderNames';
import type { DeciderNames } from '../../../server/src/shapes/decider.shared';

interface Props { state: State; project?: Project; flow?: string | null; run?: string | null; onRun?: (run: string | null) => void; back?: string | null; onClose: () => void; notify: (m: string) => void }
const MENU_EDGE = 8;

interface MenuItem { label: string; hint?: string; keys?: string; icon?: IconName; onClick: () => void; danger?: boolean; separated?: boolean }
interface Menu { x: number; y: number; items: MenuItem[] }

function ContextMenu({ menu, label, onClose }: { menu: Menu; label: string; onClose: () => void }) {
  const ref = useRef<HTMLDivElement>(null);
  const [place, setPlace] = useState<Point | null>(null);
  useLayoutEffect(() => {
    const box = ref.current?.getBoundingClientRect();
    if (box) setPlace({ x: Math.max(MENU_EDGE, Math.min(menu.x, window.innerWidth - box.width - MENU_EDGE)), y: Math.max(MENU_EDGE, Math.min(menu.y, window.innerHeight - box.height - MENU_EDGE)) });
  }, [menu]);
  useEffect(() => {
    ref.current?.querySelector('button')?.focus();
    const outside = (e: Event) => { if (!(e.target instanceof Node) || !ref.current?.contains(e.target)) onClose(); };
    const key = (e: KeyboardEvent) => { if (e.key === 'Escape') onClose(); };
    window.addEventListener('pointerdown', outside, true);
    window.addEventListener('keydown', key);
    window.addEventListener('wheel', outside, { passive: true });
    return () => { window.removeEventListener('pointerdown', outside, true); window.removeEventListener('keydown', key); window.removeEventListener('wheel', outside); };
  }, [onClose]);
  return (
    <div ref={ref} className="ctx-menu" role="menu" aria-label={label} style={{ left: place?.x ?? menu.x, top: place?.y ?? menu.y, visibility: place ? 'visible' : 'hidden' }}>
      {menu.items.map((item) => (
        <button key={item.label} role="menuitem" title={item.hint} className={`${item.danger ? 'danger' : ''}${item.separated ? ' separated' : ''}`} onClick={() => { onClose(); item.onClick(); }}>
          {item.icon && <NavIcon name={item.icon} />}
          <span className="ctx-text"><span>{item.label}</span>{item.hint && <small>{item.hint}</small>}</span>
          {item.keys && <kbd className="ctx-keys">{item.keys}</kbd>}
        </button>
      ))}
    </div>
  );
}

const RECONNECT_RADIUS = 14;
function stepUnder(e: MouseEvent | TouchEvent): string | null {
  const at = 'changedTouches' in e ? e.changedTouches[0] : e;
  if (!at) return null;
  return document.elementFromPoint(at.clientX, at.clientY)?.closest('.react-flow__node')?.getAttribute('data-id') ?? null;
}
const SNAP_RADIUS = 60;
const PANEL_GAP = 24;
const PAN_MS = 220;
function useStepClearOfPanel(id: string | undefined) {
  const { getViewport, setViewport } = useReactFlow();
  const measured = (useInternalNode(id ?? '')?.measured.width ?? 0) > 0;
  useEffect(() => {
    if (!id || !measured) return;
    const node = document.querySelector(`.react-flow__node[data-id="${CSS.escape(id)}"]`);
    const panel = document.querySelector('.step-panel');
    if (!node || !panel) return;
    const covered = node.getBoundingClientRect().right + PANEL_GAP - panel.getBoundingClientRect().left;
    if (covered <= 0) return;
    const view = getViewport();
    void setViewport({ ...view, x: view.x - covered }, { duration: PAN_MS });
  }, [id, measured, getViewport, setViewport]);
}
function CanvasTools({ onAdd, onSticky }: { onAdd: () => void; onSticky: () => void }) {
  const t = useT();
  return (
    <div className="canvas-tools" role="toolbar" aria-label={t.canvas.controls}>
      <IconButton variant="ghost" size="md" label={t.canvas.openPicker} tooltip={`${t.canvas.openPicker} · N`} icon={<NavIcon name="plus" />} onClick={onAdd} />
      <IconButton variant="ghost" size="md" label={t.canvas.addSticky} tooltip={`${t.canvas.addSticky} · ⇧S`} icon={<NavIcon name="sticky" />} onClick={onSticky} />
    </div>
  );
}

interface CanvasProps { editor: FlowEditor; state: State; project?: Project; picker: CanvasPicker; stickies: CanvasStickies; groups: CanvasGroups; trial: TrialShown | null; renaming: string | null; onRename: (id: string | null) => void; onOpenStep: () => void }
interface TrialShown { run: TrialRun; outdated: Record<string, Outdated> }
function FlowCanvas({ editor, state, project, picker, stickies, groups, trial, renaming, onRename, onOpenStep }: CanvasProps) {
  const canvasMode = useDark() ? 'dark' : 'light';
  const t = useT();
  const [menu, setMenu] = useState<Menu | null>(null);
  const closeMenu = useCallback(() => setMenu(null), []);
  const menuAt = (at: Point, items: MenuItem[]) => setMenu({ ...at, items });

  const [trying, setTrying] = useState<string | null>(null);
  const stepItems = (node: StageNode): MenuItem[] => [
    { label: t.canvas.open, keys: '↵', icon: 'openAside', onClick: () => { editor.select(node.id); onOpenStep(); } },
    ...(canTry(node.data.kind) && !node.data.policy?.off ? [{ label: t.canvas.tryStep, icon: 'play' as const, onClick: () => setTrying(node.id) }] : []),
    { label: t.canvas.rename, keys: 'F2', icon: 'edit', onClick: () => onRename(node.id) },
    ...(canTurnOff(stepType(node.data.kind)) ? [{ label: node.data.policy?.off ? t.steps.turnOn : t.steps.off, keys: 'D', icon: 'power' as const, onClick: () => editor.toggleOff([node.id]) }] : []),
    ...(node.data.note ? [{ label: node.data.note_shown ? t.canvas.hideNote : t.canvas.showNote, icon: 'fileText' as const, onClick: () => editor.patch(node.id, { note_shown: node.data.note_shown ? undefined : true }) }] : []),
    { label: t.pipelines.menuDuplicate, keys: '⌘D', icon: 'copy', onClick: () => editor.duplicate(node) },
    { label: t.canvas.groupSelection, keys: '⌘G', icon: 'pipelines', onClick: groups.groupSelected },
    { label: t.pipelines.menuStartHere, icon: 'next', onClick: () => editor.link(START, node.id, PASS), separated: true },
    { label: t.steps.toEnd, icon: 'stepCheck', onClick: () => editor.link(node.id, END, PASS) },
    { label: t.pipelines.menuDisconnect, icon: 'link', onClick: () => editor.disconnect(node.id) },
    { label: t.pipelines.menuDeleteStage, keys: 'Del', icon: 'trash', onClick: () => editor.remove(node.id), danger: true, separated: true },
  ];
  const onStepAction = (id: string, action: StepAction, at: Point) => {
    const node = editor.nodes.find((n): n is StageNode => n.id === id && isStage(n));
    if (!node) return;
    if (action === 'try') setTrying(id);
    else if (action === 'remove') editor.remove(id);
    else if (action === 'off') editor.toggleOff([id]);
    else { editor.select(id); menuAt(at, stepItems(node)); }
  };
  const latestStepAction = useRef(onStepAction);
  useEffect(() => { latestStepAction.current = onStepAction; });
  const stepAction = useCallback((id: string, action: StepAction, at: Point) => latestStepAction.current(id, action, at), []);
  const groupItems = (id: string): MenuItem[] => [
    { label: groups.expanded.has(id) ? t.canvas.groupCollapse : t.canvas.groupExpand, icon: groups.expanded.has(id) ? 'collapse' : 'expand', onClick: () => groups.toggle(id) },
    { label: t.canvas.ungroup, keys: '⇧⌘G', icon: 'close', onClick: () => groups.ungroup(id), separated: true },
  ];
  const stageMenu = (e: ReactMouseEvent, node: FlowNode) => {
    e.preventDefault();
    if (isGroup(node)) { menuAt({ x: e.clientX, y: e.clientY }, groupItems(node.id)); return; }
    if (!isStage(node)) return;
    if (!node.selected) editor.select(node.id);
    menuAt({ x: e.clientX, y: e.clientY }, stepItems(node));
  };
  const triedStep = trying ? stageIn(editor.nodes, trying) : undefined;
  const paneMenu = (e: ReactMouseEvent | MouseEvent) => {
    e.preventDefault();
    const at = { x: e.clientX, y: e.clientY };
    menuAt(at, [
      { label: t.canvas.addStep, keys: 'N', icon: 'plus', onClick: () => picker.atPoint(at) },
      { label: t.canvas.addSticky, keys: '⇧S', icon: 'sticky', onClick: () => stickies.add(at) },
      { label: t.pipelines.autoLayout, hint: t.canvas.tidyShort, icon: 'tidy', onClick: editor.layout, separated: true },
      { label: t.pipelines.fit, icon: 'fit', onClick: editor.fit },
    ]);
  };
  const lineMenu = (e: ReactMouseEvent, edge: RouteEdge) => {
    e.preventDefault();
    menuAt({ x: e.clientX, y: e.clientY }, [
      { label: t.flow.insertHere, icon: 'plus', onClick: () => picker.onEdge(edge.id, { x: e.clientX, y: e.clientY }) },
      ...(edge.data?.bends ? [{ label: t.canvas.straighten, onClick: () => editor.bend(edge.id, null, true) }] : []),
      { label: t.pipelines.menuDeleteEdge, onClick: () => editor.dropEdge(edge.id), danger: true, separated: true },
    ]);
  };

  const live = useMemo(() => (editor.saved ? liveMap(editor.saved, state.tasks) : {}), [editor.saved, state.tasks]);
  const [period, setPeriod] = useState<CountPeriod>('off');
  const counted = useFlowCounts(editor.id, period, state.tasks, editor.fail);
  const counts = useMemo(() => (counted ? { of: counted, days: COUNT_PERIODS[period] } : null), [counted, period]);
  const reach = useMemo(() => reachOf(state, project), [state, project]);
  const focusId = editor.selected?.id;
  useStepClearOfPanel(focusId);
  const lined = useMemo(() => withLive(editor.edges, live).map((e) => (focusId ? { ...e, className: e.source === focusId || e.target === focusId ? 'edge-focus' : 'edge-dim' } : e)), [editor.edges, live, focusId]);

  const linked = useMemo(() => new Set(editor.edges.map((e) => e.id)), [editor.edges]);
  const [hoveredEdge, setHoveredEdge] = useState<string | null>(null);
  const { fromOutcome, onEdge } = picker;
  const rename = useCallback((id: string, name: string | null) => { onRename(null); if (name) editor.rename(id, name); }, [editor, onRename]);
  const tried = useTrialMarks(trial);
  useFitBeside(trial?.run.trial?.id);
  const shown = useMemo(() => groupedView(editor.nodes, lined, groups.expanded, tried.marks), [editor.nodes, lined, groups.expanded, tried.marks]);
  const pins = editor.saved?.pins;
  const context = useMemo(() => ({ agents: state.agents, connections: state.service_connections, currentId: null, live, reach, maxLoops: editor.maxLoops, linked, onAddFrom: fromOutcome, onInsertOn: onEdge, onDropEdge: editor.dropEdge, onBend: editor.bend, hoveredEdge, onStep: stepAction, renaming, onRename: rename, counts, pins, ...tried }), [counts, reach, state.agents, state.service_connections, live, editor.maxLoops, linked, fromOutcome, onEdge, editor.dropEdge, editor.bend, hoveredEdge, stepAction, renaming, rename, pins, tried]);

  return (
    <div className="canvas">
      <StickyContext.Provider value={stickies.actions}>
      <GroupContext.Provider value={groups}>
      <FlowContext.Provider value={context}>
        <ReactFlow proOptions={canvasOptions}
          nodes={shown.nodes} edges={shown.edges} nodeTypes={nodeTypes} edgeTypes={edgeTypes} forceColorMode={canvasMode} fitView fitViewOptions={{ padding: 0.2, maxZoom: 1 }} minZoom={MIN_ZOOM} disableKeyboardA11y
          onNodesChange={(changes) => editor.onNodesChange(withMembersMoved(changes, shown.nodes))} onEdgesChange={editor.onEdgesChange}
          onConnect={(c) => editor.addLine(c.source, c.target, c.sourceHandle ?? PASS)}
          edgesReconnectable reconnectRadius={RECONNECT_RADIUS} connectionRadius={SNAP_RADIUS} onReconnect={(line: RouteEdge, c) => editor.relink(line, c)}
          onReconnectEnd={(e, line: RouteEdge, end, made) => { const to = made.isValid || end !== 'target' ? null : stepUnder(e); if (to && to !== line.source && to !== START) editor.relink(line, { source: line.source, target: to, sourceHandle: line.sourceHandle ?? null }); }}
          onConnectEnd={(e, made) => connectEnd(e, made, editor, picker)}
          isValidConnection={(c) => c.source !== c.target && c.target !== START}
          snapToGrid snapGrid={[GRID, GRID]} deleteKeyCode={null}
          onNodeDragStart={editor.history.commit}
          onNodeClick={(_, node) => { if (isStage(node)) onOpenStep(); if (isGroup(node)) editor.selectMany([node.id, ...node.data.steps]); }}
          onNodeDoubleClick={(_, node) => { if (isStage(node)) onOpenStep(); }}
          onEdgeMouseEnter={(_, edge) => setHoveredEdge(edge.id)} onEdgeMouseLeave={() => setHoveredEdge(null)}
          onNodeContextMenu={stageMenu} onPaneContextMenu={paneMenu} onEdgeContextMenu={lineMenu}
        >
          <Background gap={GRID} />
          <CanvasControls history={editor.history} onTidy={editor.layout} />
        </ReactFlow>
      </FlowContext.Provider>
      </GroupContext.Provider>
      </StickyContext.Provider>
      {menu && <ContextMenu menu={menu} label={t.pipelines.menuAria} onClose={closeMenu} />}
      {triedStep && <TryStepDialog data={triedStep.data} state={state} projectId={project?.id} pipelineId={editor.id} onClose={() => setTrying(null)} />}
      {editor.id && <CountsControl period={period} counts={counted} onPeriod={setPeriod} />}
      {picker.ask ? <StepPicker ask={picker.ask} state={state} onClose={picker.close} /> : <CanvasTools onAdd={picker.forKey} onSticky={() => stickies.add()} />}
    </div>
  );
}

const BESIDE_PANEL = { padding: { top: '72px', bottom: '96px', left: '48px', right: '44%' }, maxZoom: 1 } as const;
function useFitBeside(shown: string | undefined) {
  const { fitView } = useReactFlow();
  useEffect(() => { if (shown) void fitView(BESIDE_PANEL); }, [shown, fitView]);
}

function useTrialMarks(trial: TrialShown | null) {
  const t = useT();
  const shown = trial?.run.trial;
  const outdated = trial?.outdated;
  return useMemo(() => {
    if (!shown || !outdated) return {};
    const marked = trialMarks(shown, t);
    return { marks: withOutdated(marked.marks, outdated, t), lineMarks: marked.lineMarks };
  }, [shown, outdated, t]);
}

function useCanvasGroups(editor: FlowEditor) {
  const t = useT();
  const view = useGroupsExpanded(editor.id);
  const groupSelected = () => {
    const made = editor.group(editor.selectedIds());
    if ('problem' in made) editor.fail(new Error(t.canvas.groupWhy[made.problem]));
    else view.open(made.id);
  };
  const ungroupSelected = () => { const frame = editor.nodes.find((n) => isGroup(n) && n.selected); if (frame) editor.ungroup(frame.id); };
  const actions: GroupActions = { expanded: view.expanded, toggle: view.toggle, rename: (id, name) => editor.patchGroup(id, { name }), describe: (id, text) => editor.patchGroup(id, { description: text.trim() || undefined }), ungroup: editor.ungroup };
  return { ...actions, groupSelected, ungroupSelected };
}
type CanvasGroups = ReturnType<typeof useCanvasGroups>;

function connectEnd(e: MouseEvent | TouchEvent, made: FinalConnectionState, editor: FlowEditor, picker: CanvasPicker) {
  if (made.isValid || !made.fromNode || made.fromHandle?.type !== 'source') return;
  const from = { source: made.fromNode.id, on: made.fromHandle.id ?? PASS };
  const to = stepUnder(e);
  if (to && to !== from.source && to !== START) { editor.addLine(from.source, to, from.on); return; }
  const at = 'changedTouches' in e ? e.changedTouches[0] : e;
  if (at && !to) picker.atPoint({ x: at.clientX, y: at.clientY }, from);
}

const PURPOSE_CHARS = 300;
const PURPOSE_ROWS = 3;
function PurposeField({ id, kept, fail }: { id: string; kept: string; fail: (e: Error) => void }) {
  const t = useT();
  const [purpose, setPurpose] = useState(kept);
  const keep = () => { if (purpose.trim() !== kept) api(`/pipelines/${id}`, 'PATCH', { purpose: purpose.trim() }).catch(fail); };
  return <TextArea label={t.pipelines.purpose} isLabelHidden rows={PURPOSE_ROWS} maxLength={PURPOSE_CHARS} value={purpose} onChange={setPurpose} onBlur={keep} />;
}

function FlowLacks({ lacks }: { lacks?: string[] | undefined }) {
  const t = useT();
  if (!lacks?.length) return null;
  return <div className="editor-lacks" role="alert"><Text type="supporting">{t.pipelines.lacks}</Text>{lacks.map((line) => <Text key={line} type="supporting" color="secondary">{line}</Text>)}</div>;
}

function StartFormRow({ editor, projectId }: { editor: FlowEditor; projectId: string }) {
  const t = useT();
  const [open, setOpen] = useState(false);
  const form = editor.saved?.inputs ?? null;
  return (
    <>
      <SettingLink label={t.form.startForm} hint={t.form.startFormHint} value={formSummary(form ? JSON.stringify(form) : '', t.startForm.summary, t.lang)} onOpen={() => setOpen(true)} />
      {open && <StartFormEditor form={form} projectId={projectId} title={t.form.startForm} notify={(message) => editor.fail(new Error(message))} onClose={() => setOpen(false)} onSave={(next) => { api(`/pipelines/${editor.id}`, 'PATCH', { inputs: next }).catch(editor.fail); }} />}
    </>
  );
}

function FlowSettings({ editor, project, flows, onClose }: { editor: FlowEditor; project?: Project; flows: Pipeline[]; onClose: () => void }) {
  const t = useT();
  const isDefault = !!project && !!editor.id && project.pipeline_id === editor.id;
  const chart = () => { if (project) api<{ id: string }>(`/pipelines/${editor.id}/chart`, 'POST', { project_id: project.id }).then((page) => { location.assign(pageLink(project.id, page.id)); }).catch(editor.fail); };
  return (
    <Dialog isOpen onOpenChange={(open) => !open && onClose()} purpose="form" width={640} maxHeight="90dvh" padding={4}>
      <DialogHeader title={t.pipelines.tabSettings} subtitle={editor.name} onOpenChange={onClose} />
      <div className="flow-settings">
        <SettingGroup title={t.pipelines.aboutGroup}>
          <SettingRow label={t.common.name}><TextInput label={t.common.name} isLabelHidden value={editor.name} onChange={editor.setName} /></SettingRow>
          {editor.id && <SettingRow wide label={t.pipelines.purpose} hint={t.pipelines.purposeHint}><PurposeField key={editor.id} id={editor.id} kept={editor.saved?.purpose ?? ''} fail={editor.fail} /></SettingRow>}
          {editor.saved?.ends && <SettingRow label={t.pipelines.endsRow}><Text type="supporting" color="secondary">{t.pipelines.ends[editor.saved.ends]}</Text></SettingRow>}
        </SettingGroup>
        <SettingGroup title={t.pipelines.runsGroup}>
          <SettingRow label={t.pipelines.maxLoops} hint={t.pipelines.maxLoopsDescription}><NumberInput label={t.pipelines.maxLoops} isLabelHidden value={editor.maxLoops} onChange={editor.setMaxLoops} min={0} max={10} isIntegerOnly hasNumberSteppers /></SettingRow>
          {editor.id && (
            <SettingRow label={t.pipelines.failureFlow} hint={t.pipelines.failureFlowHint}>
              <Selector
                label={t.pipelines.failureFlow} isLabelHidden value={editor.saved?.failure_flow_id ?? ''}
                options={[{ value: '', label: t.pipelines.failureFlowNone }, ...flows.filter((p) => p.id !== editor.id).map((p) => ({ value: p.id, label: p.name }))]}
                onChange={(v) => { api(`/pipelines/${editor.id}`, 'PATCH', { failure_flow: v || null }).catch(editor.fail); }}
              />
            </SettingRow>
          )}
          {editor.id && <StartFormRow editor={editor} projectId={project?.id ?? ''} />}
        </SettingGroup>
        {editor.id && project && (
          <SettingGroup title={t.pipelines.projectGroup(project.name)}>
            <SettingRow label={t.pipelines.defaultRow} hint={t.pipelines.defaultRowHint}><Switch label={t.pipelines.defaultRow} isLabelHidden value={isDefault} onChange={(on) => { api(`/projects/${project.id}`, 'PATCH', { pipeline_id: on ? editor.id : null }).catch(editor.fail); }} /></SettingRow>
            <SettingLink label={t.pipelines.drawChart} hint={t.pipelines.drawChartHint} onOpen={chart} />
          </SettingGroup>
        )}
      </div>
    </Dialog>
  );
}

function FlowCode({ editor, notify, onClose }: { editor: FlowEditor; notify: (m: string) => void; onClose: () => void }) {
  const t = useT();
  const [code, setCode] = useState(() => JSON.stringify({ name: editor.name, max_loops: editor.maxLoops, ...editor.graph() }, null, 2));
  const applyCode = () => {
    try { editor.replace(JSON.parse(code) as Partial<Pipeline>); notify(t.pipelines.codeApplied); onClose(); }
    catch (e) { notify(t.pipelines.codeFailed(e instanceof Error ? e.message : String(e))); }
  };
  return (
    <Dialog isOpen onOpenChange={(open) => !open && onClose()} purpose="form" width={820} maxHeight="90dvh" padding={4}>
      <DialogHeader title={t.pipelines.tabCode} subtitle={t.pipelines.codeHint} onOpenChange={onClose} />
      <div className="form-body flow-code">
        <TextArea label={t.pipelines.codeLabel} isLabelHidden value={code} onChange={setCode} rows={22} hasSpellCheck={false} />
        <div className="row"><Button variant="primary" label={t.pipelines.applyCode} onClick={applyCode} /></div>
      </div>
    </Dialog>
  );
}

type Window = 'settings' | 'code' | 'walk';
interface HeaderProps extends Props { draft: Owned | null; editor: FlowEditor; onWindow: (w: Window) => void; agent: ReturnType<typeof useAgentEdits>; runsOpen: boolean; onRuns: () => void; shownRun: RunShown | null; trying: boolean; onTrying: () => void; onTour: () => void }

function HeaderLine({ editor, agent, route }: { editor: FlowEditor; agent: ReturnType<typeof useAgentEdits>; route: string[] }) {
  const t = useT();
  if (agent.shown) {
    return (
      <div className={`agent-edit${agent.shown.live ? ' working' : ''}`} role="status">
        <span className="agent-dot" />
        <Text type="supporting" maxLines={1}>{agent.shown.text}</Text>
        {!agent.shown.live && <button type="button" className="icon-btn" aria-label={t.common.close} onClick={agent.dismiss}><NavIcon name="close" /></button>}
      </div>
    );
  }
  if (editor.issue) return <Text type="supporting" className="editor-issue" maxLines={1}>{editor.issue}</Text>;
  return <Text type="supporting" color="secondary" maxLines={2}>{route.length ? t.pipelines.words(route.join(' → '), editor.maxLoops) : t.pipelines.wordsEmpty}</Text>;
}

function FlowSave({ draft, editor }: { draft: Owned | null; editor: FlowEditor }) {
  const t = useT();
  return draft ? null : <Button variant="primary" size="sm" label={t.common.save} isDisabled={!editor.dirty || !!editor.issue} onClick={editor.save} />;
}

function FlowDraftNote({ draft: owned, notify }: { draft: Owned | null; notify: (m: string) => void }) {
  const t = useT();
  if (!owned) return null;
  const { draft } = owned;
  return (
    <DraftNote draft={draft} notify={notify}>
      <span {...saveMark()}><Button variant="primary" size="sm" label={t.drafts.save} onClick={() => { saveDraft(draft).catch((e: Error) => notify(e.message)); }} /></span>
    </DraftNote>
  );
}

function stepWords(t: Dict, editor: FlowEditor, at: { agents: Agent[]; names: DeciderNames }, sid: string) {
  const step = stageIn(editor.nodes, sid);
  if (!step) return [];
  const back = editor.edges.find((e) => e.source === sid && e.data?.on === 'changes')?.target;
  const backName = back ? stageIn(editor.nodes, back)?.data.name : undefined;
  return [{ name: step.data.name, detail: `${performerText(t, step.data, at.agents, at.names)}${backName ? t.pipelines.wordsBack(backName) : ''}` }];
}

function routeWords(t: Dict, editor: FlowEditor, at: { agents: Agent[]; names: DeciderNames }): string[] {
  return editor.layers.flatMap((layer) => {
    const steps = layer.flatMap((sid) => stepWords(t, editor, at, sid));
    const details = [...new Set(steps.map((one) => one.detail))];
    const text = details.map((detail) => `${steps.filter((one) => one.detail === detail).map((one) => one.name).join(', ')} (${detail})`).join(', ');
    if (!steps.length) return [];
    return [steps.length > 1 ? t.pipelines.wordsTogether(text) : text];
  });
}

function FlowHeader({ draft, editor, state, project, back, onClose, notify, onWindow, agent, runsOpen, onRuns, shownRun, onRun, trying, onTrying, onTour }: HeaderProps) {
  const t = useT();
  const backLabel = back ? t.pipelines.backTo(back) : t.pipelines.backToBoard;
  const current = editor.saved;
  const isDefault = !!project && !!editor.id && project.pipeline_id === editor.id;
  const removeFlow = async (p: Pipeline) => {
    if (!await ask(t.pipelines.deleteConfirm(p.name), t.pipelines.deletePipeline)) return;
    api(`/pipelines/${p.id}`, 'DELETE').then(() => editor.open(state.pipelines.find((x) => x.id !== p.id))).catch(editor.fail);
  };
  const names = useDeciderNames();
  const route = routeWords(t, editor, { agents: state.agents, names });
  return (
    <header className="editor-top">
      <div className="editor-row">
        <button type="button" className="icon-btn" aria-label={backLabel} title={backLabel} onClick={onClose}><NavIcon name="back" /></button>
        <DropdownMenu
          button={{ label: editor.name || t.pipelines.newPipeline, variant: 'ghost' }} alignment="start" menuWidth={340} menuMaxHeight={520}
          items={[
            { type: 'section', title: t.pipelines.title, items: state.pipelines.map((p) => ({ label: p.name, description: `${t.pipelines.stageCount(p.stages.length)}${project?.pipeline_id === p.id ? t.pipelines.defaultSuffix : ''}`, onClick: () => editor.open(p) })) },
            { type: 'section', title: t.pipelines.newPipeline, items: [
              { label: t.pipelines.newEmpty, onClick: () => editor.open() },
            ] },
          ]}
        />
        {isDefault && <span className="editor-default"><Badge variant="info" label={t.pipelines.defaultIn(project?.name ?? '')} /></span>}
        {current && <FlowVersions pipeline={current} flows={state.flows ?? {}} agents={state.agents} dirty={editor.dirty} notify={notify} onRestored={editor.open} />}
        <span className="spacer" />
        <More
          label={t.pipelines.rowActions(editor.name)} alignment="end" menuWidth={260}
          items={[
            { label: t.pipelines.tabSettings, onClick: () => onWindow('settings') },
            { label: t.pipelines.tabCode, onClick: () => onWindow('code') },
            ...(current ? [{ label: t.pipelines.tryTitle, onClick: () => onWindow('walk') }] : []),
            ...(shownRun ? [] : [{ label: t.canvas.tour, onClick: onTour }]),
            ...(current ? [
              { label: t.pipelines.menuDuplicate, onClick: () => { api<Pipeline>('/pipelines', 'POST', { name: t.pipelines.copyOf(current.name), stages: current.stages, edges: current.edges, layout: current.layout, max_loops: current.max_loops }).then(editor.open).catch(editor.fail); } },
              { type: 'divider' as const },
              { label: t.pipelines.deletePipeline, onClick: () => { void removeFlow(current); } },
            ] : []),
          ]}
        />
        {current && <IconButton variant={runsOpen ? 'secondary' : 'ghost'} size="sm" label={t.canvas.runs} tooltip={t.canvas.runsHint} icon={<NavIcon name="history" />} onClick={onRuns} />}
        {current && <Button variant={trying ? 'primary' : 'secondary'} size="sm" label={t.trial.open} tooltip={t.trial.openHint} icon={<NavIcon name="play" />} onClick={onTrying} />}
        <FlowSave draft={draft} editor={editor} />
      </div>
      <FlowDraftNote draft={draft} notify={notify} />
      {shownRun ? <RunBanner run={shownRun} state={state} onClose={() => onRun?.(null)} /> : <HeaderLine editor={editor} agent={agent} route={route} />}
      <FlowLacks lacks={editor.saved?.lacks} />
    </header>
  );
}

const draftOf = (state: State, run: RunShown | null) => state.pipelines.find((p) => p.id === run?.flow_id);

interface SideProps { step: StageNode | undefined; line: RouteEdge | undefined; trial: TrialShown | null; editor: FlowEditor; state: State; project: Project | undefined; notify: (m: string) => void; onAgent: (which: string) => void; onCloseTrial: () => void }
function SidePanel({ step, line, trial, editor, state, project, notify, onAgent, onCloseTrial }: SideProps) {
  if (step) return <StepAnswersProvider pipelineId={editor.id}><StepPanel key={step.id} step={step} editor={editor} state={state} {...(project ? { project } : {})} onAgent={onAgent} notify={notify} /></StepAnswersProvider>;
  if (line) return <LinePanel key={line.id} line={line} editor={editor} />;
  if (trial) return <TrialPanel editor={editor} state={state} projectId={project?.id} run={trial.run} outdated={trial.outdated} picked={editor.selected?.id ?? null} notify={notify} onClose={onCloseTrial} />;
  return null;
}

function FlowWindow({ shown, editor, project, state, notify, onClose }: { shown: Window | null; editor: FlowEditor; project: Project | undefined; state: State; notify: (m: string) => void; onClose: () => void }) {
  if (shown === 'settings') return <FlowSettings editor={editor} {...(project ? { project } : {})} flows={state.pipelines} onClose={onClose} />;
  if (shown === 'code') return <FlowCode editor={editor} notify={notify} onClose={onClose} />;
  if (shown === 'walk' && editor.id) return <TryRun pipelineId={editor.id} projectId={project?.id} onClose={onClose} notify={notify} />;
  return null;
}

function useTrialMode(editor: FlowEditor, run: string | null, notify: (m: string) => void) {
  const [on, setOn] = useState(false);
  const trial = useTrial(editor, notify);
  const pins = editor.saved?.pins;
  const outdated = useMemo(() => (trial.trial ? trialOutdated(trial.trial, fromFlow(editor.nodes, editor.edges), pins ?? {}) : {}), [trial.trial, editor.nodes, editor.edges, pins]);
  const shown = useMemo(() => (on && !run ? { run: trial, outdated } : null), [on, run, trial, outdated]);
  return { on, shown, toggle: () => setOn(!on), close: () => setOn(false) };
}

function EditorTour({ open, running, editor, within, onEnd }: { open: boolean; running: boolean; editor: FlowEditor; within: RefObject<HTMLDivElement | null>; onEnd: () => void }) {
  const graph = useMemo(() => fromFlow(editor.nodes, editor.edges), [editor.nodes, editor.edges]);
  if (!open || running) return null;
  return <PipelineTour graph={graph} within={within} onEnd={onEnd} />;
}

function Editor(props: Props) {
  const { state, project, notify } = props;
  const editor = useFlowEditor(state, project, notify, props.flow);
  const agent = useAgentEdits(editor, notify);
  const draft = draftAt(useDraft(), 'pipelines', props.flow ?? null);
  useFlowDraft(editor, draft);
  const [panel, setPanel] = useState(true);
  const [renaming, setRenaming] = useState<string | null>(null);
  const run = props.run ?? null;
  const [runsOpen, setRunsOpen] = useState(false);
  const picker = useCanvasPicker(editor, () => setPanel(true));
  const stickies = useCanvasStickies(editor);
  const groups = useCanvasGroups(editor);
  useCanvasKeys({ editor, active: !run, openPanel: () => setPanel(true), closePanel: () => setPanel(false), rename: setRenaming, pick: picker.forKey, sticky: () => stickies.add(), group: groups.groupSelected, ungroup: groups.ungroupSelected });
  const [shown, setShown] = useState<Window | null>(null);
  const [agentWindow, setAgentWindow] = useState<string | null>(null);
  const trying = useTrialMode(editor, run, notify);
  const shownTrial = trying.shown;
  const step = !run && !shownTrial && panel && editor.selectedCount === 1 ? editor.selected : undefined;
  const line = step || run || shownTrial ? undefined : editor.selectedLine;
  const runs = runsOpen && editor.id;
  const shownRun = useRun(run, state, notify);
  const [touring, setTouring] = useState(false);
  const body = useRef<HTMLDivElement>(null);
  return (
    <div className="editor">
      <FlowHeader {...props} draft={draft} editor={editor} onWindow={setShown} agent={agent} runsOpen={runsOpen} onRuns={() => setRunsOpen(!runsOpen)} shownRun={run ? shownRun : null} trying={trying.on} onTrying={trying.toggle} onTour={() => setTouring(true)} />
      <div ref={body} className={`editor-body${step || shownTrial ? ' with-step' : ''}${runs ? ' with-runs' : ''}`}>
        <EditorTour open={touring} running={!!run} editor={editor} within={body} onEnd={() => setTouring(false)} />
        {run ? <RunCanvas run={shownRun} draft={draftOf(state, shownRun)} agents={state.agents} beside={!!runs} /> : <FlowCanvas editor={editor} state={state} project={project} picker={picker} stickies={stickies} groups={groups} trial={shownTrial} renaming={renaming} onRename={setRenaming} onOpenStep={() => setPanel(true)} />}
        {runs && <RunsPanel pipelineId={runs} state={state} picked={run} notify={notify} onPick={(id) => props.onRun?.(id)} onClose={() => setRunsOpen(false)} />}
        <SidePanel step={step} line={line} trial={shownTrial} editor={editor} state={state} project={project} notify={notify} onAgent={setAgentWindow} onCloseTrial={trying.close} />
      </div>
      <FlowWindow shown={shown} editor={editor} project={project} state={state} notify={notify} onClose={() => setShown(null)} />
      {agentWindow && (
        <AgentDialog
          agent={agentWindow === 'new' ? null : state.agents.find((a) => a.id === agentWindow) ?? null}
          state={state} notify={notify}
          onClose={() => setAgentWindow(null)}
          onSaved={(a) => { if (agentWindow === 'new' && step) editor.patch(step.id, { agent_id: a.id }); }}
        />
      )}
    </div>
  );
}

export function PipelineEditor(props: Props) {
  return <ReactFlowProvider><Editor {...props} /></ReactFlowProvider>;
}
