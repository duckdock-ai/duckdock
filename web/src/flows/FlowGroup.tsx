import { createContext, useContext, useState } from 'react';
import { Handle, MarkerType, Position, type Node, type NodeProps } from '@xyflow/react';
import { TextArea } from '@astryxdesign/core/TextArea';
import { CanvasNameEdit } from './CanvasNameEdit';
import { MAX_GROUP_ABOUT_CHARS, MAX_GROUP_NAME_CHARS } from '../../../server/src/shapes/stepGroups.shared';
import { useT } from '../platform/i18n';
import { NavIcon } from '../platform/icons';
import { GRID, INPUT_TOP, STEP_HEIGHT, STEP_WIDTH } from './flowLayout';

export interface GroupMark { tone: string; label: string }
export type GroupData = { name: string; description?: string; steps: string[]; mark?: GroupMark };
export type GroupNode = Node<GroupData, 'group'>;
const HEAD_ROWS = 4;
const CHIP_COLUMNS = 16;
export const GROUP = { padX: 2 * GRID, padTop: 2 * GRID, padBottom: 2 * GRID, head: HEAD_ROWS * GRID, collapsedWidth: CHIP_COLUMNS * GRID, behind: -2, chip: 0, in: 'group-in', out: 'group-out' } as const;
const EXPANDED_KEY = 'duckdock.canvas.groupsExpanded';
const HALF = 2;

export interface GroupActions {
  expanded: ReadonlySet<string>;
  toggle: (id: string) => void;
  rename: (id: string, name: string) => void;
  describe: (id: string, text: string) => void;
  ungroup: (id: string) => void;
}
export const GroupContext = createContext<GroupActions | null>(null);

function readExpanded(flowId: string): string[] {
  try {
    const all: unknown = JSON.parse(localStorage.getItem(EXPANDED_KEY) ?? '{}');
    const ids: unknown = all && typeof all === 'object' ? Object.entries(all).find(([key]) => key === flowId)?.[1] : undefined;
    return Array.isArray(ids) ? ids.filter((x): x is string => typeof x === 'string') : [];
  } catch { return []; }
}
function writeExpanded(flowId: string, ids: string[]) {
  try {
    const all: unknown = JSON.parse(localStorage.getItem(EXPANDED_KEY) ?? '{}');
    localStorage.setItem(EXPANDED_KEY, JSON.stringify({ ...(all && typeof all === 'object' ? all : {}), [flowId]: ids }));
  } catch { localStorage.removeItem(EXPANDED_KEY); }
}

export function useGroupsExpanded(flowId: string | null) {
  const key = flowId ?? 'new';
  const [shown, setShown] = useState<{ key: string; ids: string[] }>(() => ({ key, ids: readExpanded(key) }));
  const ids = shown.key === key ? shown.ids : readExpanded(key);
  const set = (next: string[]) => { setShown({ key, ids: next }); writeExpanded(key, next); };
  return {
    expanded: new Set(ids),
    toggle: (id: string) => set(ids.includes(id) ? ids.filter((x) => x !== id) : [...ids, id]),
    open: (id: string) => { if (!ids.includes(id)) set([...ids, id]); },
  };
}

function GroupName({ id, name, actions }: { id: string; name: string; actions: GroupActions }) {
  const t = useT();
  const [editing, setEditing] = useState(false);
  if (!editing) return <span className="step-group-name" title={t.canvas.groupRename} onDoubleClick={(e) => { e.stopPropagation(); setEditing(true); }}>{name}</span>;
  return <CanvasNameEdit label={t.canvas.groupName} name={name} most={MAX_GROUP_NAME_CHARS} className="step-group-edit" onDone={(next) => { setEditing(false); if (next && next !== name) actions.rename(id, next); }} />;
}

function GroupAbout({ id, text, editing, onEdit, actions }: { id: string; text: string; editing: boolean; onEdit: (on: boolean) => void; actions: GroupActions }) {
  const t = useT();
  const [value, setValue] = useState(text);
  const done = () => { onEdit(false); if (value.trim() !== text) actions.describe(id, value); };
  if (editing) {
    return (
      <span className="step-group-edit about nodrag nopan" onKeyDown={(e) => { e.stopPropagation(); if (e.key === 'Escape') done(); }}>
        <TextArea label={t.canvas.groupAbout} isLabelHidden hasAutoFocus rows={2} value={value} htmlMaxLength={MAX_GROUP_ABOUT_CHARS} onChange={setValue} onBlur={done} />
        <small>{t.canvas.groupAboutLeft(MAX_GROUP_ABOUT_CHARS - value.length)}</small>
      </span>
    );
  }
  if (!text) return null;
  return <span className="step-group-about" title={t.canvas.groupAboutEdit} onDoubleClick={(e) => { e.stopPropagation(); setValue(text); onEdit(true); }}>{text}</span>;
}

export function GroupView({ id, data, selected }: NodeProps<GroupNode>) {
  const t = useT();
  const actions = useContext(GroupContext);
  const [describing, setDescribing] = useState(false);
  if (!actions) return null;
  const collapsed = !actions.expanded.has(id);
  const count = t.canvas.groupSteps(data.steps.length);
  return (
    <div className={`step-group${collapsed ? ' collapsed' : ''}${selected ? ' selected' : ''}${data.mark ? ` marked mark-${data.mark.tone}` : ''}`} aria-label={t.canvas.groupAria(data.name)}>
      {collapsed && data.mark && <span className={`flow-badge ${data.mark.tone}`} title={data.mark.label}><span>{data.mark.label}</span></span>}
      <div className="step-group-head">
        {collapsed && <Handle type="target" id={GROUP.in} position={Position.Left} className="flow-in" isConnectable={false} />}
        <button type="button" className="icon-btn step-group-fold nodrag" aria-expanded={!collapsed} aria-label={collapsed ? t.canvas.groupExpand : t.canvas.groupCollapse} title={collapsed ? t.canvas.groupExpand : t.canvas.groupCollapse} onClick={(e) => { e.stopPropagation(); actions.toggle(id); }}>
          <NavIcon name={collapsed ? 'next' : 'collapse'} />
        </button>
        <span className="step-group-titles">
          <GroupName key={data.name} id={id} name={data.name} actions={actions} />
          <GroupAbout key={data.description ?? ''} id={id} text={data.description ?? ''} editing={describing} onEdit={setDescribing} actions={actions} />
          {collapsed && <span className="step-group-count">{count}</span>}
        </span>
        <span className="step-tools step-group-tools nodrag nopan" role="toolbar" aria-label={t.canvas.groupTools} onPointerDown={(e) => e.stopPropagation()}>
          {!data.description && !describing && <button type="button" className="icon-btn tip above" aria-label={t.canvas.groupAddAbout} onClick={() => setDescribing(true)}><NavIcon name="fileText" /></button>}
          <button type="button" className="icon-btn tip above" aria-label={t.canvas.ungroup} onClick={() => actions.ungroup(id)}><NavIcon name="close" /></button>
        </span>
        {collapsed && <Handle type="source" id={GROUP.out} position={Position.Right} className="flow-out" isConnectable={false} />}
      </div>
    </div>
  );
}

interface Box { x: number; y: number; w: number; h: number }
interface Placed { id: string; position: { x: number; y: number }; measured?: { width?: number; height?: number } }
const snap = (v: number) => Math.round(v / GRID) * GRID;
export function membersBox(members: Placed[]): Box | null {
  if (!members.length) return null;
  const xs = members.map((n) => n.position.x);
  const ys = members.map((n) => n.position.y);
  const right = Math.max(...members.map((n) => n.position.x + (n.measured?.width ?? STEP_WIDTH)));
  const bottom = Math.max(...members.map((n) => n.position.y + (n.measured?.height ?? STEP_HEIGHT)));
  return { x: Math.min(...xs), y: Math.min(...ys), w: right - Math.min(...xs), h: bottom - Math.min(...ys) };
}

export function frameOf(box: Box, collapsed: boolean) {
  if (collapsed) return { position: { x: box.x, y: box.y + INPUT_TOP - GROUP.head / HALF }, width: GROUP.collapsedWidth, height: GROUP.head };
  const position = { x: snap(box.x - GROUP.padX), y: snap(box.y - GROUP.padTop - GROUP.head) };
  return { position, width: Math.max(box.w + 2 * GROUP.padX, GROUP.collapsedWidth), height: GROUP.head + GROUP.padTop + box.h + GROUP.padBottom };
}

export const throughEdge = (source: string, sourceHandle: string, target: string, targetHandle: string | null, on: string) => ({
  id: `${source}:${sourceHandle}>${target}`, source, sourceHandle, target, ...(targetHandle ? { targetHandle } : {}), type: 'route' as const,
  data: { on, through: true }, markerEnd: { type: MarkerType.Arrow }, selectable: false, deletable: false, reconnectable: false,
});
