import { spentOf, tokensCount } from '../platform/PulseNote';
import { canvasOptions } from '../platform/canvas';
import { useEffect, useMemo, useState } from 'react';
import { Background, ReactFlow, ReactFlowProvider, useReactFlow } from '@xyflow/react';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import { Text } from '@astryxdesign/core/Text';
import { command, elapsed, type Pipeline, type State } from '../platform/api';
import { runOutdated, withOutdated } from './flowTrial';
import { useNow } from '../platform/clock';
import { useT } from '../platform/i18n';
import { NavIcon } from '../platform/icons';
import { useDark } from '../platform/theme';
import { showTask } from '../platform/route';
import { CanvasControls } from './CanvasControls';
import { FlowContext, nodeTypes, toFlow, type StepAgent } from './Flow';
import { edgeTypes } from './FlowLine';
import { GRID, MIN_ZOOM } from './flowLayout';
import { List, ListItem } from '@astryxdesign/core/List';
import { RUN_TONE, runGraph, runMarks, type RunListed, type RunShown, type RunStep } from './flowRun';

const CLOCK_TICK_MS = 5000;
const fitFor = (beside: boolean, visited: string[]) => ({ padding: { top: '48px', bottom: '72px', right: '48px', left: beside ? '42%' : '48px' }, maxZoom: 1, nodes: visited.map((id) => ({ id })) }) as const;

export function useRun(runId: string | null, state: State, notify: (m: string) => void): RunShown | null {
  const [run, setRun] = useState<RunShown | null>(null);
  const task = run?.task_id ? state.tasks.find((x) => x.id === run.task_id) : undefined;
  const stamp = task ? `${task.updated}:${task.status}:${task.stage_id}` : '';
  useEffect(() => { if (runId) command<RunShown>('pipeline.run', { id: runId }).then(setRun).catch((e: Error) => notify(e.message)); }, [runId, stamp, notify]);
  return run?.id === runId ? run : null;
}

const whenShort = (t: ReturnType<typeof useT>, at: number) => new Date(at).toLocaleString(t.time.locale, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });

export function RunBanner({ run, state, onClose }: { run: RunShown; state: State; onClose: () => void }) {
  const t = useT();
  const now = useNow(CLOCK_TICK_MS);
  const project = run.task_id ? state.tasks.find((x) => x.id === run.task_id)?.project_id : undefined;
  return (
    <div className="run-banner" role="status">
      <StatusDot variant={RUN_TONE[run.status]} label={t.canvas.runStates[run.status]} isPulsing={run.status === 'running'} />
      <span className="run-banner-text">
        <b>{run.task_title || t.canvas.noTask}</b>
        <small>{[t.canvas.runStates[run.status], run.version ? t.canvas.version(run.version) : t.canvas.draft, whenShort(t, run.started), elapsed(run.started, run.ended ?? now, t)].join(' · ')}</small>
      </span>
      {project && run.task_id && <Button size="sm" variant="ghost" label={t.canvas.openTask} onClick={() => { if (run.task_id) showTask(project, run.task_id); }} />}
      <Button size="sm" variant="secondary" label={t.canvas.backToEdit} onClick={onClose} />
    </div>
  );
}

function PanelHead({ title, count, onClose }: { title: string; count?: number | undefined; onClose: () => void }) {
  const t = useT();
  return (
    <header className="step-panel-head">
      <Text weight="semibold" maxLines={1}>{title}</Text>
      {count !== undefined && count > 0 && <Text type="supporting" color="secondary" hasTabularNumbers>{count}</Text>}
      <span className="spacer" />
      <button type="button" className="icon-btn" aria-label={t.common.close} title={t.common.close} onClick={onClose}><NavIcon name="close" /></button>
    </header>
  );
}

function RunStepPanel({ run, nodeId, onClose }: { run: RunShown; nodeId: string; onClose: () => void }) {
  const t = useT();
  const passes = run.steps.filter((s) => s.node_id === nodeId && !s.part_of);
  const name = passes[0]?.name ?? run.graph.stages.find((s) => s.id === nodeId)?.name ?? '';
  const members = (pass: RunStep) => run.steps.filter((s) => s.part_of === pass.id);
  return (
    <aside className="step-panel run-step-panel" aria-label={name}>
      <PanelHead title={name} onClose={onClose} />
      <div className="step-panel-body">
        {!passes.length && <Text color="secondary">{t.canvas.notReached}</Text>}
        {passes.map((pass, i) => (
          <section key={pass.id} className="run-pass">
            <header>
              <Text weight="semibold">{t.canvas.pass(i + 1, passes.length)}</Text>
              <span className="spacer" />
              <Badge variant={pass.status === 'failed' ? 'red' : pass.status === 'done' ? 'green' : 'neutral'} label={pass.status === 'done' && pass.outcome ? t.steps.outcomes[pass.outcome] ?? pass.outcome : t.task.stepStates[pass.status] ?? pass.status} />
            </header>
            <Text type="supporting" color="secondary">{whenShort(t, pass.started)}{pass.ended ? ` · ${elapsed(pass.started, pass.ended, t)}` : ''}{spentOf(pass) > 0 ? ` · ${tokensCount(t, spentOf(pass))}` : ''}</Text>
            {members(pass).map((m) => <Text key={m.id} type="supporting">{m.name} · {m.outcome ? t.steps.outcomes[m.outcome] ?? m.outcome : t.task.stepStates[m.status] ?? m.status}</Text>)}
            {pass.note && <><Text type="label" color="secondary">{t.task.stepNote}</Text><pre>{pass.note}</pre></>}
            {pass.output && <><Text type="label" color="secondary">{t.task.stepOut}</Text><pre>{pass.output}</pre></>}
          </section>
        ))}
      </div>
    </aside>
  );
}

function RunFlow({ run, draft, agents, picked, beside, onPick }: { run: RunShown; draft: Pipeline | undefined; agents: StepAgent[]; picked: string | null; beside: boolean; onPick: (id: string | null) => void }) {
  const t = useT();
  const canvasMode = useDark() ? 'dark' : 'light';
  const drawn = useMemo(() => toFlow(runGraph(run)), [run]);
  const nodes = useMemo(() => drawn.nodes.map((n) => ({ ...n, selected: n.id === picked, draggable: false })), [drawn, picked]);
  const marks = useMemo(() => { const shown = runMarks(run, t); return { ...shown, marks: withOutdated(shown.marks, runOutdated(run, draft), t) }; }, [run, draft, t]);
  const context = useMemo(() => ({ agents, currentId: null, live: {}, maxLoops: undefined, ...marks }), [marks, agents]);
  const visited = useMemo(() => Object.entries(marks.marks).filter(([, mark]) => mark.tone !== 'skipped').map(([id]) => id), [marks]);
  const { fitView } = useReactFlow();
  useEffect(() => { void fitView(fitFor(beside, visited)); }, [beside, visited, fitView]);
  return (
    <FlowContext.Provider value={context}>
      <ReactFlow proOptions={canvasOptions}
        nodes={nodes} edges={drawn.edges} nodeTypes={nodeTypes} edgeTypes={edgeTypes} forceColorMode={canvasMode} fitView fitViewOptions={fitFor(beside, visited)} minZoom={MIN_ZOOM}
        nodesDraggable={false} nodesConnectable={false} edgesFocusable={false} elementsSelectable={false} disableKeyboardA11y
        onNodeClick={(_, node) => onPick(node.type === 'stage' ? node.id : null)} onPaneClick={() => onPick(null)}
      >
        <Background gap={GRID} />
        <CanvasControls />
      </ReactFlow>
    </FlowContext.Provider>
  );
}

export function RunCanvas({ run, draft, agents, beside }: { run: RunShown | null; draft: Pipeline | undefined; agents: StepAgent[]; beside: boolean }) {
  const [picked, setPicked] = useState<string | null>(null);
  if (!run) return <div className="canvas run-view" />;
  return (
    <div className="canvas run-view">
      <ReactFlowProvider key={run.id}><RunFlow run={run} draft={draft} agents={agents} picked={picked} beside={beside} onPick={setPicked} /></ReactFlowProvider>
      {picked && <RunStepPanel key={picked} run={run} nodeId={picked} onClose={() => setPicked(null)} />}
    </div>
  );
}

function useRuns(pipelineId: string, state: State, notify: (m: string) => void): RunListed[] | null {
  const [runs, setRuns] = useState<RunListed[] | null>(null);
  const stamp = state.tasks.filter((x) => x.pipeline_id === pipelineId).map((x) => `${x.id}:${x.updated}`).join(',');
  useEffect(() => { command<RunListed[]>('pipeline.runs', { id: pipelineId }).then(setRuns).catch((e: Error) => notify(e.message)); }, [pipelineId, stamp, notify]);
  return runs;
}

export function RunsPanel({ pipelineId, state, picked, notify, onPick, onClose }: { pipelineId: string; state: State; picked: string | null; notify: (m: string) => void; onPick: (id: string) => void; onClose: () => void }) {
  const t = useT();
  const now = useNow(CLOCK_TICK_MS);
  const runs = useRuns(pipelineId, state, notify);
  return (
    <aside className="step-panel runs-panel" aria-label={t.canvas.runs}>
      <PanelHead title={t.canvas.runs} count={runs?.length} onClose={onClose} />
      <div className="runs-body">
        {runs && !runs.length && <Text type="supporting" color="secondary">{t.canvas.runsEmpty}</Text>}
        {runs && runs.length > 0 && (
          <List density="compact" edge="flush" hasDividers>
            {runs.map((run) => (
              <ListItem
                key={run.id} itemKey={run.id} isSelected={run.id === picked} onClick={() => onPick(run.id)} align="first-line"
                startContent={<StatusDot variant={RUN_TONE[run.status]} label={t.canvas.runStates[run.status]} isPulsing={run.status === 'running'} />}
                label={run.task_title || t.canvas.noTask}
                description={<><span className={`run-state ${run.status}`}>{t.canvas.runStates[run.status]}</span>{` · ${[run.version ? t.canvas.version(run.version) : t.canvas.draft, whenShort(t, run.started), elapsed(run.started, run.ended ?? now, t)].join(' · ')}`}</>}
              />
            ))}
          </List>
        )}
      </div>
    </aside>
  );
}
