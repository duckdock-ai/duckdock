import { DECIDER_SETTING, deciderWord, type DeciderNames } from '../../../server/src/shapes/decider.shared';
import { deciderWords, useDeciderNames } from '../platform/deciderNames';
import { canTurnOff } from '../../../server/src/shapes/performers.shared';
import { casesOf } from '../../../server/src/shapes/condition.shared';
import { outcomesOf } from '../../../server/src/shapes/outcomes.shared';
import { lineId } from '../../../server/src/shapes/fork.shared';
import { joinRules, isBlind, combinesFields, joinsFiles } from '../../../server/src/shapes/join.shared';
import { ALONE, checksOf } from '../../../server/src/shapes/condition.shared';
import { PERFORMER, byAgent, byHuman } from '../../../server/src/shapes/performers.shared';
import { takesTaskAgent } from '../../../server/src/shapes/steps.shared';
import { MAX_STEP_NAME_CHARS, type CanvasNote, type StepGroup, type StepLimits, type StepPolicy } from '../../../server/src/shapes/pipeline.shared';
import { STICKY, StickyView, type StickyNode } from './FlowSticky';
import { GROUP, GroupView, type GroupNode } from './FlowGroup';
import { StepCountView, type FlowCounts } from './FlowCounts';
import { ServiceMark } from '../platform/ServiceIcon';
import { createContext, useContext } from 'react';
import { CanvasNameEdit } from './CanvasNameEdit';
import { StepChips, stepResources, type Reach, type ReachAgent } from './StepResources';
import { Handle, MarkerType, Position, type Edge, type Node, type NodeProps } from '@xyflow/react';
import { canTry } from './TryStep';
import { ACTION_GONE, stepLacks, wordsIn } from '../../../server/src/services/services.shared';
import { shownNameKey } from '../../../server/src/platform/names.shared';
import { actionNamed, connectionOf, describedAction, serviceOfRef, END, START, serviceSpec, stepType, type Agent, type Pipeline, type PipelineEdge, type PipelineGraph, type Point, type Project, type StageKind, type StepPins, type Task, PASS } from '../platform/api';
import { NavIcon, type IconName } from '../platform/icons';
import { pointMark } from '../platform/AgentPointer';
import { Blob } from '../agents/Blob';
import { useT, type Dict } from '../platform/i18n';
import { INPUT_TOP, layoutOf } from './flowLayout';
import type { LineRoute } from './flowLines';

const HALF = 2;

const ownWords = (kind: string) => { const own = stepType(kind)?.words; return own ? { label: own.label, full: own.label, hint: own.hint ?? '', name: own.label } : null; };
export const kindText = (t: Dict, kind: string) => t.steps.kinds[kind] ?? ownWords(kind) ?? { label: kind, full: kind, hint: '', name: kind };
export const outcomeText = (t: Dict, on: string) => t.steps.outcomes[on] ?? on;
export const performerText = (t: Dict, stage: { kind: string; agent_id: string; settings?: Record<string, string> }, agents: StepAgent[], names: DeciderNames) => {
  const type = stepType(stage.kind);
  const performer = type?.performer ?? PERFORMER.agent;
  if (performer === PERFORMER.human) return deciderWord(deciderWords(t), stage.settings?.[DECIDER_SETTING], names);
  if (performer !== PERFORMER.agent) return t.steps.performers[performer] ?? performer;
  return agents.find((a) => a.id === stage.agent_id)?.name ?? (takesTaskAgent(stage) ? t.steps.taskAgent : t.common.noAgent);
};

export type StepAgent = Pick<Agent, 'id' | 'name' | 'prompt'> & Partial<Pick<Agent, 'look'>> & ReachAgent;
export type StageData = { name: string; agent_id: string; kind: StageKind; note?: string; note_shown?: boolean; skills?: string[]; status?: string; settings?: Record<string, string>; policy?: StepPolicy; limits?: StepLimits; place?: string };
export type StageNode = Node<StageData, 'stage'>;
export type TerminalNode = Node<Record<string, never>, 'terminal'>;
export type FlowNode = StageNode | TerminalNode | StickyNode | GroupNode;
export const isStage = (n: FlowNode): n is StageNode => n.type === 'stage';
export const isSticky = (n: FlowNode): n is StickyNode => n.type === 'sticky';
export const isGroup = (n: FlowNode): n is GroupNode => n.type === 'group';
const groupOf = (id: string, group: StepGroup): GroupNode => ({ id, type: 'group', position: { x: 0, y: 0 }, zIndex: GROUP.behind, data: group });
const stickyOf = (id: string, note: CanvasNote): StickyNode => ({ id, type: 'sticky', position: { x: note.x, y: note.y }, width: note.w, height: note.h, zIndex: STICKY.behind, data: { text: note.text, color: note.color } });
const noteOf = (n: StickyNode): CanvasNote => ({ x: Math.round(n.position.x), y: Math.round(n.position.y), w: Math.round(n.width ?? n.measured?.width ?? STICKY.width), h: Math.round(n.height ?? n.measured?.height ?? STICKY.height), text: n.data.text, color: n.data.color });

export interface StepConnection { id: string; name: string; service: string }
export const stepService = (data: Pick<StageData, 'settings'>, connections: StepConnection[] | undefined) => serviceSpec(serviceOfRef(connections, data.settings?.connection));
const shownConnection = (data: Pick<StageData, 'settings'>, connections: StepConnection[] | undefined) => connectionOf(connections, data.settings?.connection)?.name ?? data.settings?.[shownNameKey('connection')] ?? '';
export interface NodeLive { running: number; queued: number; activity: string }
export type LiveMap = Record<string, NodeLive>;
export type StepAction = 'try' | 'off' | 'remove' | 'more';
export type OnStep = (id: string, action: StepAction, at: Point) => void;
interface Tool { action: StepAction; icon: IconName; label: string; refused?: string | undefined }
function StepTools({ id, data, onStep }: { id: string; data: StageData; onStep: OnStep }) {
  const t = useT();
  const off = data.policy?.off === true;
  const tools: Tool[] = [
    { action: 'try', icon: 'play', label: t.canvas.tryStep, refused: off ? t.canvas.tryOff : canTry(data.kind) ? undefined : t.canvas.tryNot },
    { action: 'off', icon: 'power', label: off ? t.steps.turnOn : t.steps.off, refused: canTurnOff(stepType(data.kind)) ? undefined : t.canvas.offNot },
    { action: 'remove', icon: 'trash', label: t.pipelines.menuDeleteStage },
    { action: 'more', icon: 'more', label: t.canvas.moreActions },
  ];
  return (
    <span className="step-tools nodrag nopan" role="toolbar" aria-label={t.canvas.stepTools(data.name)} onPointerDown={(e) => e.stopPropagation()} onDoubleClick={(e) => e.stopPropagation()}>
      {tools.map((tool) => (
        <button key={tool.action} type="button" className={`icon-btn tip above${tool.refused ? ' refused' : ''}`} aria-label={tool.refused ?? tool.label} aria-disabled={!!tool.refused} onClick={(e) => { e.stopPropagation(); if (tool.refused) return; const box = e.currentTarget.getBoundingClientRect(); onStep(id, tool.action, { x: box.left, y: box.bottom }); }}>
          <NavIcon name={tool.icon} />
        </button>
      ))}
    </span>
  );
}

export type MarkTone = 'passed' | 'failed' | 'running' | 'waiting' | 'skipped' | 'stopped' | 'added' | 'changed' | 'removed' | 'pinned' | 'unpinned' | 'outdated';
export interface StepMark { tone: MarkTone; label: string; count?: number; hint?: string }
export interface LineMark { tone: 'taken' | 'added' | 'removed' | 'moved'; count?: number }

export interface FlowSurroundings {
  agents: StepAgent[]; currentId: string | null; live: LiveMap;
  connections?: StepConnection[];
  reach?: Reach;
  maxLoops?: number;
  linked?: Set<string>;
  onAddFrom?: (source: string, on: string, at: Point) => void;
  onInsertOn?: (edgeId: string, at: Point) => void;
  onStep?: OnStep;
  onDropEdge?: (edgeId: string) => void;
  onBend?: (edgeId: string, route: LineRoute | null, settled: boolean) => void;
  renaming?: string | null;
  onRename?: (id: string, name: string | null) => void;
  hoveredEdge?: string | null;
  marks?: Record<string, StepMark>;
  lineMarks?: Record<string, LineMark>;
  counts?: { of: FlowCounts; days: number } | null;
  pins?: StepPins;
}
export const FlowContext = createContext<FlowSurroundings>({ agents: [], currentId: null, live: {} });

export type StepIssue = { lacks: 'agent' } | { lacks: 'setting'; setting: string };
export function stepIssue(data: Pick<StageData, 'kind' | 'agent_id' | 'settings'>, agents: StepAgent[]): StepIssue | null {
  const type = stepType(data.kind);
  if (byAgent(type) && !takesTaskAgent(data) && !agents.some((a) => a.id === data.agent_id)) return { lacks: 'agent' };
  const missing = type?.settings.find((f) => f.required && !data.settings?.[f.id]?.trim());
  return missing ? { lacks: 'setting', setting: missing.id } : null;
}
const STEP_ICONS: Record<string, IconName> = { work: 'stepWork', review: 'stepReview', check: 'stepCheck', human: 'stepHuman', command: 'stepCommand', merge: 'stepMerge', push: 'stepPush', pull: 'stepPull', checks: 'stepChecks', watch: 'history', request: 'link', service: 'customize', own: 'tools', knowledge: 'memory', environment: 'live', wait: 'history', model: 'stepCheck', condition: 'branch', switch: 'branch', join: 'stepJoin', take: 'stepMerge', call: 'pipelines', each: 'list' };
export const stepIcon = (kind: string): IconName => STEP_ICONS[kind] ?? 'pipelines';

export function liveMap(pipeline: Pick<Pipeline, 'id' | 'edges' | 'stages'>, tasks: Task[]): LiveMap {
  const startId = pipeline.edges.find((e) => e.from === START)?.to;
  const live: LiveMap = {};
  for (const t of tasks) {
    if (t.pipeline_id !== pipeline.id || t.status === 'backlog' || t.status === 'done' || t.status === 'blocked') continue;
    const node = pipeline.stages.some((s) => s.id === t.stage_id) ? t.stage_id : startId;
    if (!node) continue;
    const at = (live[node] ??= { running: 0, queued: 0, activity: '' });
    if (t.status === 'running') { at.running++; at.activity = t.activity; } else at.queued++;
  }
  return live;
}

export type RouteEdge = Edge<{ on: PipelineEdge['on']; live?: boolean; bends?: LineRoute; through?: boolean }, 'route'>;

export function withLive(edges: RouteEdge[], live: LiveMap): RouteEdge[] {
  return edges.map((e) => (live[e.target]?.running && e.data?.on === PASS ? { ...e, data: { ...e.data, live: true } } : e));
}

export function flowEdge(from: string, to: string, on: PipelineEdge['on'], bends?: LineRoute): RouteEdge {
  return { id: lineId({ from, on, to }), source: from, target: to, sourceHandle: on, type: 'route', data: { on, ...(bends ? { bends } : {}) }, markerEnd: { type: MarkerType.Arrow } };
}

export function toFlow(g: PipelineGraph): { nodes: FlowNode[]; edges: RouteEdge[] } {
  const auto = layoutOf([START, ...g.stages.map((s) => s.id), END], g.edges.map((e) => ({ source: e.from, target: e.to, on: e.on })));
  const at = (id: string) => g.layout.steps[id] ?? auto[id] ?? { x: 0, y: 0 };
  const nodes: FlowNode[] = [
    { id: START, type: 'terminal', deletable: false, position: at(START), data: {} },
    ...g.stages.map((s): StageNode => ({ id: s.id, type: 'stage', position: at(s.id), data: { name: s.name, agent_id: s.agent_id, kind: s.kind, skills: s.skills ?? [], ...(s.note ? { note: s.note, ...(s.note_shown ? { note_shown: true } : {}) } : {}), ...(s.status ? { status: s.status } : {}), ...(s.policy ? { policy: s.policy } : {}), ...(s.limits ? { limits: s.limits } : {}), ...(s.place ? { place: s.place } : {}), ...(s.settings ? { settings: s.settings } : {}) } })),
    { id: END, type: 'terminal', deletable: false, position: at(END), data: {} },
    ...Object.entries(g.layout.notes ?? {}).map(([id, note]) => stickyOf(id, note)),
    ...Object.entries(g.layout.groups ?? {}).map(([id, group]) => groupOf(id, group)),
  ];
  return { nodes, edges: g.edges.map((e) => flowEdge(e.from, e.to, e.on, g.layout.bends[lineId(e)])) };
}

export const placedAll = (g: PipelineGraph) => g.stages.every((s) => !!g.layout.steps[s.id]) && !!g.layout.steps[START] && !!g.layout.steps[END];

function groupsOf(nodes: FlowNode[]): Record<string, StepGroup> {
  const steps = new Set(nodes.filter(isStage).map((n) => n.id));
  return Object.fromEntries(nodes.filter(isGroup).flatMap((n) => {
    const kept = n.data.steps.filter((id) => steps.has(id));
    return kept.length ? [[n.id, { name: n.data.name, ...(n.data.description ? { description: n.data.description } : {}), steps: kept }]] : [];
  }));
}

export function fromFlow(nodes: FlowNode[], edges: RouteEdge[]): PipelineGraph {
  const groups = groupsOf(nodes);
  return {
    stages: nodes.filter(isStage).map((n) => ({ id: n.id, ...n.data })),
    edges: edges.map((e) => ({ from: e.source, to: e.target, on: e.sourceHandle ?? PASS })),
    layout: {
      steps: Object.fromEntries(nodes.filter((n) => !isSticky(n) && !isGroup(n)).map((n) => [n.id, { x: Math.round(n.position.x), y: Math.round(n.position.y) }])),
      bends: Object.fromEntries(edges.flatMap((e) => (e.data?.bends ? [[e.id, e.data.bends]] : []))),
      ...(nodes.some(isSticky) ? { notes: Object.fromEntries(nodes.filter(isSticky).map((n) => [n.id, noteOf(n)])) } : {}),
      ...(Object.keys(groups).length ? { groups } : {}),
    },
  };
}

const STEP_BLOB = 32;
export function StepFace({ data, agents, busy, connections }: { data: StageData; agents: StepAgent[]; busy: boolean; connections?: StepConnection[] | undefined }) {
  const worker = byAgent(stepType(data.kind)) ? agents.find((a) => a.id === data.agent_id) : undefined;
  if (worker) return <span className="flow-face"><Blob look={worker.look || worker.id} size={STEP_BLOB} busy={busy} /></span>;
  const service = stepService(data, connections);
  if (service?.icon) return <span className="flow-icon of-service" title={service.name}><ServiceMark icon={service.icon} name={service.name} /></span>;
  return <span className="flow-icon"><NavIcon name={stepIcon(data.kind)} /></span>;
}

const joinSummary = (t: Dict, settings: Record<string, string> | undefined): string => {
  const rules = joinRules(settings);
  const words = t.steps.joinWords;
  return [words.wait[rules.wait], combinesFields(settings) ? words.fields : words.list, isBlind(settings) && words.blind, rules.returns && words.returns, joinsFiles(settings) && words.together].filter(Boolean).join(' · ');
};

function stepAbout(t: Dict, data: StageData, agents: StepAgent[], connections: StepConnection[] | undefined): string {
  const type = stepType(data.kind);
  const hint = kindText(t, data.kind).hint;
  const service = stepService(data, connections)?.id;
  const lacks = service ? stepLacks(describedAction(service, data.settings?.action), data.settings) : undefined;
  if (lacks) return lacks === ACTION_GONE ? t.steps.actionGone : t.steps.fieldLacking(wordsIn(lacks.words, t.lang).label);
  const action = actionNamed(service, data.settings?.action, t.lang);
  if (action) return `${shownConnection(data, connections)} · ${action}`;
  if (type?.joins) return joinSummary(t, data.settings);
  if (byAgent(type)) return agents.find((a) => a.id === data.agent_id)?.prompt.trim() || hint;
  const filled = type?.settings.map((f) => settingShown(t, data, f, connections)).find((text) => text);
  return filled ?? hint;
}

type ShownField = NonNullable<ReturnType<typeof stepType>>['settings'][number];
function settingShown(t: Dict, data: StageData, field: ShownField, connections: StepConnection[] | undefined): string {
  const stored = data.settings?.[field.id] ?? '';
  switch (field.pick) {
    case 'checks': return checksText(t, stored, data.settings?.combine === 'any');
    case 'cases': return casesText(t, stored);
    case 'pipeline': return data.settings?.[shownNameKey(field.id)] ?? '';
    case 'service': return stored ? shownConnection(data, connections) : '';
    case 'decider': return '';
    default: return stored.trim();
  }
}

function checksText(t: Dict, stored: string | undefined, any: boolean): string {
  return checksOf(stored).map((check) => [plainValue(check.left), t.condition.operators[check.operator], ALONE.includes(check.operator) ? '' : plainValue(check.right)].filter(Boolean).join(' ')).join(` ${any ? t.condition.or : t.condition.and} `);
}
const plainValue = (text: string) => text.replace(/\{\{\s*([^}]+?)\s*\}\}/g, '$1');
const casesText = (t: Dict, stored: string | undefined) => casesOf(stored).map((one) => `${one.name}: ${checksText(t, JSON.stringify(one.checks), false)}`).join(' · ');

function StepLive({ live, human }: { live: NodeLive | undefined; human: boolean }) {
  const t = useT();
  if (!live) return null;
  return (
    <>
      {live.running > 0 && <span className="flow-live"><i className="flow-dot" />{live.running > 1 ? t.flow.runningCount(live.running) : live.activity || t.common.workingNow}</span>}
      {live.queued > 0 && <span className="flow-queued">{human ? t.flow.waiting(live.queued) : t.flow.queued(live.queued)}</span>}
    </>
  );
}

function OutPlus({ source, on }: { source: string; on: string }) {
  const t = useT();
  const { linked, onAddFrom, counts } = useContext(FlowContext);
  if (!onAddFrom || linked?.has(`${source}:${on}`)) return null;
  const counted = counts?.of.lines[`${source}:${on}`];
  return (
    <span className="flow-plus nodrag nopan">
      <span className="flow-plus-stub" aria-hidden="true" />
      {counted ? <span className="edge-count line-counted flow-out-count" title={t.canvas.lineCountHint(counted)}>{counted}</span> : null}
      <button type="button" className="flow-plus-button" onPointerDown={(e) => e.stopPropagation()} aria-label={t.canvas.addAfter(outcomeText(t, on))} title={t.canvas.addAfter(outcomeText(t, on))} onClick={(e) => { e.stopPropagation(); const box = e.currentTarget.getBoundingClientRect(); onAddFrom(source, on, { x: box.right, y: box.top + box.height / HALF }); }}><NavIcon name="plus" /></button>
    </span>
  );
}

function StepOuts({ id, data }: { id: string; data: StageData }) {
  const t = useT();
  const { maxLoops } = useContext(FlowContext);
  const outcomes = outcomesOf(stepType(data.kind)?.outcomes, data);
  const main = outcomes.find((o) => o.id === PASS) ?? outcomes[0];
  const rest = outcomes.filter((o) => o !== main);
  return (
    <>
      {main && (
        <Handle type="source" id={main.id} position={Position.Right} className="flow-out" style={{ top: INPUT_TOP }} title={outcomeText(t, main.id)}>
          {rest.length > 0 && <span className="flow-out-label outside">{outcomeText(t, main.id)}</span>}
          <OutPlus source={id} on={main.id} />
        </Handle>
      )}
      {rest.length > 0 && (
        <span className="flow-outs">
          {rest.map((o) => (
            <span key={o.id} className={`flow-out-row${o.rework ? ' rework' : ''}`}>
              <span className="flow-out-label" title={t.flow.sideHint(outcomeText(t, o.id))}>{o.rework && maxLoops !== undefined ? t.flow.backLabel(outcomeText(t, o.id), maxLoops) : outcomeText(t, o.id)}</span>
              <Handle type="source" id={o.id} position={Position.Right} className="flow-out"><OutPlus source={id} on={o.id} /></Handle>
            </span>
          ))}
        </span>
      )}
    </>
  );
}

function StepRename({ id, name }: { id: string; name: string }) {
  const t = useT();
  const { onRename } = useContext(FlowContext);
  return <CanvasNameEdit label={t.common.name} name={name} most={MAX_STEP_NAME_CHARS} className="flow-rename" onDone={(next) => onRename?.(id, next)} />;
}

const MARK_ICONS: Partial<Record<MarkTone, IconName>> = { passed: 'check', failed: 'close', waiting: 'stepHuman', added: 'plus', removed: 'trash', changed: 'edit', stopped: 'close', pinned: 'pin', unpinned: 'pin', outdated: 'history' };
function StepMarkView({ mark }: { mark: StepMark | undefined }) {
  if (!mark) return null;
  const icon = MARK_ICONS[mark.tone];
  return (
    <span className={`flow-badge ${mark.tone}`} title={mark.hint ?? mark.label}>
      {icon && <NavIcon name={icon} />}
      <span>{mark.label}</span>
      {mark.count !== undefined && mark.count > 1 && <b>×{mark.count}</b>}
    </span>
  );
}

function stageClass(data: StageData, flags: { selected: boolean; current: boolean; running: boolean; mark: StepMark | undefined }): string {
  const type = stepType(data.kind);
  return ['flow-node', data.kind, `by-${type?.performer ?? 'agent'}`, flags.selected && 'selected', flags.current && 'current', flags.running && 'running', data.policy?.off && 'off', flags.mark && `marked mark-${flags.mark.tone}`].filter(Boolean).join(' ');
}

function StageView({ id, data, selected }: NodeProps<StageNode>) {
  const t = useT();
  const { agents, currentId, live, reach, connections, onStep, renaming, marks, counts, pins } = useContext(FlowContext);
  const type = stepType(data.kind);
  const at = live[id];
  const mark = marks?.[id];
  const issue = stepIssue(data, agents);
  const names = useDeciderNames();
  return (
    <div {...pointMark('step', id)} className={stageClass(data, { selected: !!selected, current: currentId === id, running: !!at?.running, mark })} title={data.policy?.off ? t.steps.offNote : undefined}>
      {onStep && <StepTools id={id} data={data} onStep={onStep} />}
      <Handle type="target" position={Position.Left} className="flow-in" style={{ top: INPUT_TOP }} isConnectableStart={false} />
      <span className="flow-head">
        <StepFace data={data} agents={agents} busy={!!at?.running} connections={connections} />
        <span className="flow-text">
          {renaming === id ? <StepRename id={id} name={data.name} /> : <span className="flow-title">{data.name}</span>}
          {data.policy?.off && <span className="flow-off-word">{t.canvas.offWord}</span>}
          <span className="flow-sub">{`${kindText(t, data.kind).label} · ${performerText(t, data, agents, names)}`}</span>
        </span>
      </span>
      {data.note && data.note_shown ? <span className="flow-about flow-note" title={t.canvas.noteShown}>{data.note}</span> : <span className="flow-about">{stepAbout(t, data, agents, connections)}</span>}
      <StepLive live={at} human={byHuman(type)} />
      <StepChips resources={stepResources(t, data, agents.find((a) => a.id === data.agent_id), reach)} />
      <StepMarkView mark={mark} />
      {counts && <StepCountView count={counts.of.steps[id]} days={counts.days} />}
      {issue && <span className="flow-mark" role="img" aria-label={t.flow.notSetUp} title={t.flow.notSetUp}>!</span>}
      {pins?.[id] && <span className="flow-pin" role="img" aria-label={t.canvas.pinnedHint(outcomeText(t, pins[id].outcome))} title={t.canvas.pinnedHint(outcomeText(t, pins[id].outcome))}><NavIcon name="pin" /></span>}
      <StepOuts id={id} data={data} />
    </div>
  );
}

function TerminalView({ id }: NodeProps<TerminalNode>) {
  const t = useT();
  const { currentId, marks } = useContext(FlowContext);
  const start = id === START;
  const mark = marks?.[id];
  return (
    <div className={`flow-node terminal ${start ? 'is-start' : 'is-end'}${currentId === id ? ' current' : ''}${mark ? ` marked mark-${mark.tone}` : ''}`}>
      {!start && <Handle type="target" position={Position.Left} className="flow-in" isConnectableStart={false} />}
      <NavIcon name={start ? 'next' : 'stepCheck'} />
      <span className="flow-title" title={start ? t.flow.startHint : t.steps.endHint}>{start ? t.flow.start : t.steps.end}</span>
      {start && <Handle type="source" id={PASS} position={Position.Right} className="flow-out" title={t.flow.handleStart}><OutPlus source={START} on={PASS} /></Handle>}
    </div>
  );
}

export const nodeTypes = { stage: StageView, terminal: TerminalView, sticky: StickyView, group: GroupView };

export function mainRoute(pipeline: Pipeline, project?: Pick<Project, 'idle_steps'>) {
  const route: Pipeline['stages'] = [];
  let id = pipeline.edges.find((e) => e.from === START)?.to;
  while (id && id !== END && !route.some((s) => s.id === id)) {
    const stage = pipeline.stages.find((s) => s.id === id);
    if (!stage) break;
    route.push(stage);
    id = pipeline.edges.find((e) => e.from === stage.id && e.on === PASS)?.to;
  }
  const idle = project?.idle_steps;
  return idle?.length ? route.filter((s) => !idle.includes(s.kind)) : route;
}
