import { useContext, type ReactNode } from 'react';
import { MeContext } from '../settings/People.ee';
import { useWaitReason } from './waitReason';
import { PulseNote } from '../platform/PulseNote';
import { useClock } from '../platform/clock';
import { Badge } from '@astryxdesign/core/Badge';
import { Button } from '@astryxdesign/core/Button';
import { StatusDot } from '@astryxdesign/core/StatusDot';
import { Text } from '@astryxdesign/core/Text';
import { api, elapsed, engineLabel, isStalled, taskRoute, type State, type Task } from '../platform/api';
import { mainRoute, performerText } from '../flows/Flow';
import { deciderWords, useDeciderNames } from '../platform/deciderNames';
import { DECIDER_SETTING, deciderForViewer, type DeciderNames } from '../../../server/src/shapes/decider.shared';
import { byHuman } from '../../../server/src/shapes/performers.shared';
import { stepType } from '../platform/api';
import { PERCENT } from '../platform/units';
import { useT, type Dict } from '../platform/i18n';
import { useWatchText } from './WatchLine';
import { discussTask } from './taskActions';

interface Station { id: string; name: string; sub: string }
const WATCH_STATION = '$watch';

const capital = (word: string) => word.charAt(0).toUpperCase() + word.slice(1);
interface Seen { names: DeciderNames; me: string | null }
function stationsOf(task: Task, state: State, t: Dict, { names, me }: Seen): { stations: Station[]; current: number } {
  const { pipeline, agent } = taskRoute(task, state);
  const project = state.projects.find((p) => p.id === task.project_id);
  const done = { id: 'done', name: t.dispatch.stationDone, sub: t.common.accepted };
  if (pipeline) {
    const steps = mainRoute(pipeline, project).map((s) => ({ id: s.id, name: s.name, sub: byHuman(stepType(s.kind)) ? deciderForViewer(deciderWords(t), s.settings?.[DECIDER_SETTING], names, me) : performerText(t, s, state.agents, names) }));
    return { stations: [...steps, done], current: Math.max(0, steps.findIndex((s) => s.id === task.stage_id)) };
  }
  const worker = { id: 'agent', name: agent?.name ?? t.dispatch.stationAgent, sub: agent ? engineLabel(state.runtimes, agent.runtime) : t.dispatch.stationNotSelected };
  if (task.watch) return { stations: [worker, { id: WATCH_STATION, name: t.pulls.watching(task.watch.number), sub: t.pulls.watchUntilMerged }, { ...done, sub: t.pulls.states.merged }], current: task.stage_id === WATCH_STATION ? 1 : 0 };
  return { stations: [worker, { id: 'operator', name: capital(deciderForViewer(deciderWords(t), undefined, names, me)), sub: t.dispatch.stationReview }, done], current: 0 };
}

interface Props { task: Task; state: State; isOpen: boolean; onOpen: (id: string) => void; notify: (m: string) => void }

export function Lane({ task, state, isOpen, onOpen, notify }: Props) {
  const t = useT();
  const { stations, current } = stationsOf(task, state, t, { names: useDeciderNames(), me: useContext(MeContext) });
  const watchText = useWatchText();
  const working = task.status === 'running';
  const now = useClock(working);
  const stalled = isStalled(task, now);
  const filled = Math.max(0, Math.min(current, stations.length - 1)) / (stations.length - 1);
  const reason = useWaitReason(task);
  const status: ReactNode = working
    ? <span className="lane-live"><StatusDot variant={stalled ? 'error' : 'warning'} isPulsing={!stalled} label={stalled ? t.common.noActivity : t.common.working} /><code>{stalled ? t.common.noActivityFor(elapsed(task.heartbeat, now, t)) : task.activity || t.common.workingNow}</code>{!stalled && <PulseNote pulse={task.pulse} />}</span>
    : <Text type="supporting" color="secondary">{task.watch && !task.watch.ended && task.stage_id === WATCH_STATION ? watchText(task.watch) : reason ?? t.dispatch.statusReady(!!task.session_id)}</Text>;

  return (
    <article className={`lane ${task.status}${isOpen ? ' open' : ''}`}>
      <button className="lane-head" onClick={() => onOpen(task.id)}>
        <Text weight="semibold" wordBreak="break-word">{task.title}</Text>
        {task.author_name && <Text type="supporting" color="secondary">{task.author_name}</Text>}
      </button>
      <ol className="stations" style={{ gridTemplateColumns: `repeat(${stations.length}, 1fr)` }}>
        <li className="track" aria-hidden="true"><span style={{ width: `${filled * PERCENT}%` }} /></li>
        {stations.map((s, i) => {
          const mode = i < current ? 'passed' : i === current ? (working ? 'running' : 'current') : 'ahead';
          return (
            <li key={s.id} className={`station ${mode}`}>
              <span className="station-dot">{mode === 'passed' ? '✓' : ''}</span>
              <span className="station-name">{s.name}</span>
              <span className="station-sub">{s.sub}</span>
            </li>
          );
        })}
      </ol>
      <footer className="lane-foot">
        {status}
        <span className="spacer" />
        {working && <Text type="supporting" color="secondary" hasTabularNumbers>{elapsed(task.run_started, now, t)}</Text>}
        {task.loops > 0 && <Badge variant="orange" label={t.common.reworks(task.loops)} />}
        {working && <Button variant="ghost" size="sm" label={t.task.discuss} onClick={() => { discussTask(task, notify).catch((e: Error) => notify(e.message)); }} />}
        {working && <Button variant="ghost" size="sm" label={t.dispatch.stop} onClick={() => { api(`/tasks/${task.id}/stop`, 'POST').catch((e: Error) => notify(e.message)); }} />}
        <Button variant="ghost" size="sm" label={t.common.open} onClick={() => onOpen(task.id)} />
      </footer>
    </article>
  );
}
