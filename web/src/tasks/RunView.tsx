import { tokensOf, tokensCount, tokensDetail, weightedCount } from '../platform/PulseNote';
import { addSpent } from '../../../server/src/shapes/tokens.shared';
import { byHuman } from '../../../server/src/shapes/performers.shared';
import { failureOutput, fixable } from '../../../server/src/shapes/fixCheck.shared';
import { useEffect, useState } from 'react';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { Text } from '@astryxdesign/core/Text';
import { api, command, elapsed, mainWay, taskRoute, type Stage, type State, type Task } from '../platform/api';
import { MiniRoute } from '../flows/MiniRoute';
import { routeStates, type RouteState } from '../flows/routeStates';
import { useT, type Dict } from '../platform/i18n';
import { useNow } from '../platform/clock';
import { showPipeline } from '../platform/route';
import type { RunFacts } from '../../../server/src/shapes/score.shared';
import { stepMoved, stepWord } from '../platform/stepWord';
import { useTaskOutputs } from '../chat/taskOutputs';
import { PictureThumbs } from '../platform/PictureTiles';
import type { ViewedFile } from '../platform/viewers';
import type { OutputPicture } from '../../../server/src/tasks/pictures.shared';

const factsText = (t: Dict, facts: RunFacts, ms: string): string => [t.score.runSteps(facts.steps), facts.returns > 0 ? t.score.returns(facts.returns) : '', facts.failed > 0 ? t.score.runFailed(facts.failed) : '', facts.weighted > 0 ? weightedCount(t, facts.weighted) : '', ms].filter(Boolean).join(' · ');

interface RunStep { id: string; seq: number; node_id: string; name: string; kind: string; performer: string; status: string; outcome: string | null; input: string; output: string; note: string; started: number; ended: number | null; tokens_in: number; tokens_out: number; cache_read?: number; cache_write?: number; weighted?: number }
interface Run { id: string; flow_id: string; flow_name: string; status: string; source: string; started: number; ended: number | null; steps: RunStep[]; facts: RunFacts }

const STATE_VARIANT = { done: 'green', held: 'purple', failed: 'red', stopped: 'neutral', running: 'blue' } as const;
const variantOf = (status: string) => (status in STATE_VARIANT ? STATE_VARIANT[status as keyof typeof STATE_VARIANT] : 'neutral');

const doneBy = (t: Dict, step: RunStep) => (t.steps.performers[step.performer] ?? step.performer);

function shown(output: string): string {
  try { return JSON.stringify(JSON.parse(output), null, 2); } catch { return output; }
}

function useRuns(task: Task): Run[] | null {
  const [runs, setRuns] = useState<Run[] | null>(null);
  useEffect(() => { api<Run[]>(`/tasks/${task.id}/runs`).then(setRuns).catch(() => setRuns([])); }, [task.id, task.updated, task.status, task.stage_id]);
  return runs;
}

function titlesOf(t: Dict, way: Stage[], states: Record<string, RouteState>, at: { run: Run | undefined; now: number }): Record<string, string> {
  return Object.fromEntries(way.map((stage) => {
    const status = states[stage.id]?.status ?? '';
    const last = at.run?.steps.filter((s) => s.node_id === stage.id).at(-1);
    return [stage.id, [stage.name, t.task.stepStates[status] ?? (status === 'skipped' ? t.task.stepSkipped : t.task.stepPending), last ? elapsed(last.started, last.ended ?? at.now, t) : ''].filter(Boolean).join(' · ')];
  }));
}
export function RunStrip({ task, state, onOpen }: { task: Task; state: State; onOpen: () => void }) {
  const t = useT();
  const runs = useRuns(task);
  const { pipeline } = taskRoute(task, state);
  if (!pipeline || !runs) return null;
  const now = Math.max(task.heartbeat ?? 0, task.updated);
  const run = runs[0];
  const way = mainWay(pipeline);
  if (!way.length) return null;
  const states = routeStates(way, run?.steps ?? []);
  const used = run ? run.steps.reduce(addSpent, { tokens_in: 0, tokens_out: 0, cache_read: 0, cache_write: 0 }) : null;
  const spent = used ? tokensOf(used) : 0;
  return (
    <button type="button" className="run-strip" onClick={onOpen} aria-label={t.task.stripOpen}>
      <MiniRoute flow={pipeline} agents={state.agents} states={states} titles={titlesOf(t, way, states, { run, now })} />
      {run && <span title={used ? tokensDetail(t, used) : undefined}><Text type="supporting" color="secondary" hasTabularNumbers>{elapsed(run.started, run.ended ?? now, t)}{spent > 0 ? ` · ${tokensCount(t, spent)}` : ''}</Text></span>}
    </button>
  );
}

function StepActions({ task, step, notify }: { task: Task; step: RunStep; notify: (m: string) => void }) {
  const t = useT();
  const again = task.status !== 'running' && !byHuman(step);
  if (!fixable(step) && !again) return null;
  const fix = () => {
    command('task.message', { id: task.id, text: t.task.fixCheckText(step.name, step.note, failureOutput(step)) })
      .then(() => notify(t.task.fixCheckSent))
      .catch((e: Error) => notify(e.message));
  };
  const runFrom = () => { api(`/tasks/${task.id}/run-from`, 'POST', { step: step.node_id }).catch((e: Error) => notify(e.message)); };
  return (
    <div className="row">
      {fixable(step) && <Button variant="primary" size="sm" label={t.task.fixCheck} tooltip={t.task.fixCheckHint} onClick={fix} />}
      {again && <Button variant="ghost" size="sm" label={t.task.runFrom} onClick={runFrom} />}
    </div>
  );
}

const laterThan = (run: Run, step: RunStep): boolean => run.steps.some((one) => one.seq > step.seq);
const wordsOf = (t: Dict) => ({ stepStates: t.task.stepStates, stepResults: t.task.stepResults, outcomes: t.steps.outcomes });
const agentsOf = (run: Run): string => [...new Set(run.steps.filter((step) => step.kind === 'work').map((step) => step.name))].join(', ');
const lastFailed = (steps: RunStep[]): string | undefined => steps.findLast(fixable)?.id;
const CLOCK_TICK_MS = 5000;
const picturesDuring = (pictures: OutputPicture[], step: RunStep, now: number): ViewedFile[] => pictures.filter((picture) => picture.at >= step.started && picture.at <= (step.ended ?? now)).map(({ src, path }) => ({ src, path }));
export function RunView({ task, notify }: { task: Task; notify: (m: string) => void }) {
  const t = useT();
  const now = Math.max(useNow(CLOCK_TICK_MS), task.heartbeat ?? 0);
  const runs = useRuns(task);
  const { pictures } = useTaskOutputs([task], notify)(task.id);
  if (!runs) return <div className="runs"><Text color="secondary">{t.common.loading}</Text></div>;
  if (!runs.length) return <div className="runs"><Text color="secondary">{t.task.runEmpty}</Text></div>;
  const when = (at: number) => new Date(at).toLocaleString(t.time.locale, { day: 'numeric', month: 'short', hour: '2-digit', minute: '2-digit' });
  return (
    <div className="runs">
      {runs.map((run, i) => (
        <details key={run.id} className="run" open={i === 0}>
          <summary className="run-head">
            <Text weight="semibold">{t.task.runTitle(runs.length - i, when(run.started))}</Text>
            <Text type="supporting" color="secondary" maxLines={1}>{[run.flow_name, agentsOf(run)].filter(Boolean).join(' · ')}</Text>
            <span className="spacer" />
            <Text type="supporting" color="secondary" hasTabularNumbers>{factsText(t, run.facts, elapsed(run.started, run.ended ?? now, t))}</Text>
            <span className={`run-state ${run.status}`}>{t.task.runStates[run.status] ?? run.status}</span>
            {run.flow_id && <Button variant="ghost" size="sm" label={t.canvas.showOnCanvas} onClick={() => showPipeline(run.flow_id, run.id)} />}
          </summary>
          {run.steps.map((step) => {
            const empty = !step.input && !step.output && !step.note;
            return (
              <details key={step.id} className="run-step" open={(step.status === 'held' && !laterThan(run, step)) || step.status === 'failed' || (i === 0 && step.id === lastFailed(run.steps))}>
                <summary>
                  <Text color="secondary" hasTabularNumbers>{step.seq}</Text>
                  <span className="run-step-name" title={step.name}>{step.name}</span>
                  <Text type="supporting" color="secondary">{doneBy(t, step)}</Text>
                  <span className="spacer" />
                  <PictureThumbs files={picturesDuring(pictures, step, now)} />
                  {tokensOf(step) > 0 && <span title={tokensDetail(t, step)}><Text type="supporting" color="secondary" hasTabularNumbers>{tokensCount(t, tokensOf(step))}</Text></span>}
                  <Text type="supporting" color="secondary" hasTabularNumbers>{elapsed(step.started, step.ended ?? now, t)}</Text>
                  <Badge variant={fixable(step) ? 'red' : stepMoved(step, laterThan(run, step)) ? 'neutral' : variantOf(step.status)} label={stepWord(wordsOf(t), step, laterThan(run, step))} />
                </summary>
                <div className="run-step-body">
                  {empty && <Text type="supporting" color="secondary">{t.task.stepNothing}</Text>}
                  {i === 0 && <StepActions task={task} step={step} notify={notify} />}
                  {step.input && <><Text type="label" color="secondary">{t.task.stepIn}</Text><pre>{step.input}</pre></>}
                  {step.note && <><Text type="label" color="secondary">{t.task.stepNote}</Text><pre>{step.note}</pre></>}
                  {step.output && <><Text type="label" color="secondary">{t.task.stepOut}</Text><pre>{shown(step.output)}</pre></>}
                </div>
              </details>
            );
          })}
        </details>
      ))}
    </div>
  );
}
