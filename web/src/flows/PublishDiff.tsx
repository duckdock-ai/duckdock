import { canvasOptions } from '../platform/canvas';
import { useMemo, useRef, useState } from 'react';
import { Background, ReactFlow, ReactFlowProvider, type ReactFlowInstance, type Viewport } from '@xyflow/react';
import { Button } from '@astryxdesign/core/Button';
import { CheckboxInput } from '@astryxdesign/core/CheckboxInput';
import { Dialog, DialogHeader } from '@astryxdesign/core/Dialog';
import { IconButton } from '@astryxdesign/core/IconButton';
import { Text } from '@astryxdesign/core/Text';
import { TextInput } from '@astryxdesign/core/TextInput';
import { TextArea } from '@astryxdesign/core/TextArea';
import { MAX_VERSION_ABOUT_CHARS, MAX_VERSION_NAME_CHARS } from '../../../server/src/shapes/versionNote.shared';
import type { FlowVersionGraph, FlowVersionInfo, Pipeline } from '../platform/api';
import { useT } from '../platform/i18n';
import { NavIcon } from '../platform/icons';
import { useDark } from '../platform/theme';
import { FlowContext, nodeTypes, toFlow, type FlowNode, type RouteEdge, type StepAgent } from './Flow';
import { edgeTypes } from './FlowLine';
import { changesOf } from './flowGraph';
import { GRID, MIN_ZOOM } from './flowLayout';
import { changesText, diffItems, drawnSide, type DiffItem, type Drawn } from './publishChanges';

const DIALOG_WIDTH = 'min(1280px, 96vw)';
const FIT = { padding: 0.12, maxZoom: 1 };
const FOCUS = { padding: 0.6, maxZoom: 1, duration: 240 };
const ABOUT_ROWS = 4;
type Flow = ReactFlowInstance<FlowNode, RouteEdge>;

function ChangeRow({ item, active, onClick }: { item: DiffItem; active: boolean; onClick: () => void }) {
  return (
    <button type="button" className={`diff-row ${item.tone}${active ? ' active' : ''}`} aria-current={active} onClick={onClick}>
      <span className="diff-icon"><NavIcon name={item.icon} /></span>
      <span className="diff-text"><span>{item.text}</span>{item.detail && <small>{item.detail}</small>}</span>
    </button>
  );
}

function ChangeList({ items, at, onPick }: { items: DiffItem[]; at: number; onPick: (index: number) => void }) {
  const t = useT();
  const steps = items.filter((item) => item.of === 'step');
  const lines = items.filter((item) => item.of === 'line');
  return (
    <span className="diff-list">
      {steps.length > 0 && <h3 className="set-title">{t.canvas.diffSteps(steps.length)}</h3>}
      {steps.map((item) => <ChangeRow key={item.key} item={item} active={items[at] === item} onClick={() => onPick(items.indexOf(item))} />)}
      {lines.length > 0 && <h3 className="set-title">{t.canvas.diffLines(lines.length)}</h3>}
      {lines.map((item) => <ChangeRow key={item.key} item={item} active={items[at] === item} onClick={() => onPick(items.indexOf(item))} />)}
    </span>
  );
}

interface CanvasProps { drawn: Drawn; agents: StepAgent[]; label: string; onReady: (flow: Flow) => void; onMoved: (view: Viewport) => void }
function DiffCanvas({ drawn, agents, label, onReady, onMoved }: CanvasProps) {
  const canvasMode = useDark() ? 'dark' : 'light';
  const context = useMemo(() => ({ agents, currentId: null, live: {}, marks: drawn.marks, lineMarks: drawn.lineMarks }), [drawn, agents]);
  return (
    <div className="diff-canvas canvas">
      <span className="diff-canvas-label">{label}</span>
      <ReactFlowProvider>
        <FlowContext.Provider value={context}>
          <ReactFlow<FlowNode, RouteEdge> proOptions={canvasOptions} nodes={drawn.diagram.nodes} edges={drawn.diagram.edges} nodeTypes={nodeTypes} edgeTypes={edgeTypes} forceColorMode={canvasMode} fitView fitViewOptions={FIT} minZoom={MIN_ZOOM} nodesDraggable={false} nodesConnectable={false} elementsSelectable={false} disableKeyboardA11y
            onInit={onReady} onMove={(event, view) => { if (event) onMoved(view); }}>
            <Background gap={GRID} />
          </ReactFlow>
        </FlowContext.Provider>
      </ReactFlowProvider>
    </div>
  );
}

function useSynced() {
  const flows = useRef<{ before: Flow | null; after: Flow | null }>({ before: null, after: null });
  const [synced, setSynced] = useState(true);
  const moved = (from: 'before' | 'after', view: Viewport) => { if (synced) void flows.current[from === 'before' ? 'after' : 'before']?.setViewport(view); };
  const focus = (item: DiffItem) => {
    const { before, after } = flows.current;
    const fit = (flow: Flow, ids: string[]) => flow.fitView({ ...FOCUS, nodes: ids.map((id) => ({ id })) });
    if (!before || !after) return;
    if (item.before.length && item.after.length) { void fit(before, item.before); void fit(after, item.after); return; }
    const [shown, other, ids] = item.after.length ? [after, before, item.after] : [before, after, item.before];
    void fit(shown, ids).then(() => other.setViewport(shown.getViewport()));
  };
  const ready = (side: 'before' | 'after', flow: Flow) => { flows.current[side] = flow; };
  return { ready, synced, setSynced, moved, focus };
}

function LastPublished({ last }: { last: FlowVersionInfo | undefined }) {
  const t = useT();
  if (!last) return null;
  const at = new Date(last.created);
  return <Text type="supporting" color="secondary">{t.canvas.lastPublished(last.author || t.canvas.someone, at.toLocaleDateString(t.time.locale, { day: 'numeric', month: 'short' }), at.toLocaleTimeString(t.time.locale, { hour: '2-digit', minute: '2-digit' }))}</Text>;
}

function DiffBar({ count, at, synced, onSync, onStep }: { count: number; at: number; synced: boolean; onSync: (on: boolean) => void; onStep: (by: number) => void }) {
  const t = useT();
  return (
    <div className="diff-bar">
      <CheckboxInput label={t.canvas.syncViews} value={synced} onChange={onSync} />
      <span className="spacer" />
      {count > 0 && <Text type="supporting" color="secondary" hasTabularNumbers>{at < 0 ? t.canvas.changesCount(count) : t.canvas.changeAt(at + 1, count)}</Text>}
      <IconButton size="sm" variant="secondary" label={t.canvas.previousChange} tooltip={t.canvas.previousChange} icon={<NavIcon name="prev" />} isDisabled={!count} onClick={() => onStep(-1)} />
      <IconButton size="sm" variant="secondary" label={t.canvas.nextChange} tooltip={t.canvas.nextChange} icon={<NavIcon name="next" />} isDisabled={!count} onClick={() => onStep(1)} />
    </div>
  );
}

interface PublishProps { pipeline: Pipeline; published: FlowVersionGraph | undefined; last: FlowVersionInfo | undefined; agents: StepAgent[]; busy: boolean; refused: string; onClose: () => void; onPublish: (named: { name: string; note: string }) => void }
export function PublishDiff({ pipeline, published, last, agents, busy, refused, onClose, onPublish }: PublishProps) {
  const t = useT();
  const from = useMemo(() => toFlow(published ? { stages: published.stages, edges: published.edges, layout: published.layout } : { stages: [], edges: [], layout: { steps: {}, bends: {} } }), [published]);
  const to = useMemo(() => toFlow(pipeline), [pipeline]);
  const changes = useMemo(() => changesOf(from, to), [from, to]);
  const before = useMemo(() => drawnSide('before', from, changes, t), [from, changes, t]);
  const after = useMemo(() => drawnSide('after', to, changes, t), [to, changes, t]);
  const items = useMemo(() => diffItems(t, changes, from, to), [t, changes, from, to]);
  const next = (published?.n ?? 0) + 1;
  const [name, setName] = useState(() => t.canvas.versionName(next));
  const [note, setNote] = useState(() => changesText(t, changes));
  const [at, setAt] = useState(-1);
  const sync = useSynced();
  const pick = (index: number) => { const item = items[index]; if (!item) return; setAt(index); sync.focus(item); };
  return (
    <Dialog isOpen onOpenChange={(open) => !open && onClose()} purpose="form" width={DIALOG_WIDTH} maxHeight="92dvh" padding={4}>
      <DialogHeader title={t.canvas.publishTitle(next)} subtitle={published ? t.canvas.publishSince(published.n) : t.canvas.publishFirst} onOpenChange={onClose} />
      <div className="diff-body">
        <div className="diff-panels">
          <DiffBar count={items.length} at={at} synced={sync.synced} onSync={sync.setSynced} onStep={(by) => pick(((at < 0 && by < 0 ? 0 : at) + by + items.length) % items.length)} />
          <div className="diff-pair">
            <DiffCanvas drawn={before} agents={agents} label={published ? t.canvas.beforeVersion(published.n) : t.canvas.before} onReady={(flow) => sync.ready('before', flow)} onMoved={(view) => sync.moved('before', view)} />
            <DiffCanvas drawn={after} agents={agents} label={t.canvas.after} onReady={(flow) => sync.ready('after', flow)} onMoved={(view) => sync.moved('after', view)} />
          </div>
        </div>
        <aside className="diff-side">
          <span className="diff-form">
            <TextInput label={t.canvas.versionNameLabel} isRequired value={name} onChange={(v) => setName(v.slice(0, MAX_VERSION_NAME_CHARS))} />
            <TextArea label={t.canvas.publishNote} description={t.canvas.publishNoteHint} rows={ABOUT_ROWS} value={note} maxLength={MAX_VERSION_ABOUT_CHARS} onChange={setNote} />
            <LastPublished last={last} />
          </span>
          {items.length ? <ChangeList items={items} at={at} onPick={pick} /> : <Text type="supporting" color="secondary">{t.canvas.diffNothing}</Text>}
        </aside>
      </div>
      <div className="diff-foot">
        {refused && <span className="diff-refused" role="alert"><NavIcon name="close" /><Text type="supporting" color="inherit">{refused}</Text></span>}
        <Button variant="ghost" label={t.common.cancel} onClick={onClose} />
        <Button variant="primary" label={t.canvas.publishDo(next)} isDisabled={busy || !name.trim()} onClick={() => onPublish({ name: name.trim(), note: note.trim() })} />
      </div>
    </Dialog>
  );
}
