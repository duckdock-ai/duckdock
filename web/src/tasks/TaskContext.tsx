import { pointMark } from '../platform/AgentPointer';
import { contextMark } from '../../../server/src/chat/contextItems.shared';
import { Text } from '@astryxdesign/core/Text';
import { tailOf } from '../chat/ContextPanel';
import { parseSkills } from '../platform/SkillPicker';
import type { State, Task } from '../platform/api';
import { useT } from '../platform/i18n';

interface Props { task: Task; state: State }

function Place({ task, state }: Props) {
  const t = useT();
  const place = state.places?.find((one) => one.id === task.place_id)?.name ?? '';
  const served = (state.processes ?? []).filter((one) => one.task_id === task.id && one.state === 'running' && one.port);
  if (!place && !served.length) return null;
  return (
    <div className="prop"><dt>{t.taskContext.place}</dt>
      <dd className="ctx-inline">
        {place && <Text maxLines={1}>{place}</Text>}
        {served.map((one) => <a key={one.id} href={one.url} target="_blank" rel="noreferrer"><code>:{one.port}</code></a>)}
      </dd>
    </div>
  );
}

export function WorkPlace({ task, state }: Props) {
  const t = useT();
  const words = t.taskContext;
  const stepAgent = task.pipeline_id ? state.agents.find((one) => one.id === task.agent_id)?.name ?? '' : '';
  return (
    <>
      {task.worktree && <div className="prop" {...pointMark('field', contextMark('worktree'))}><dt>{words.worktree}</dt><dd title={task.worktree}><code className="ctx-path">{tailOf(task.worktree)}</code></dd></div>}
      {stepAgent && <div className="prop"><dt>{words.agent}</dt><dd><Text maxLines={1}>{stepAgent}</Text></dd></div>}
      <Place task={task} state={state} />
    </>
  );
}

export function inheritedSkills(task: Task, state: State): string[] {
  const own = new Set(parseSkills(task.skills));
  const agent = state.agents.find((one) => one.id === task.agent_id);
  const stage = state.pipelines.find((one) => one.id === task.pipeline_id)?.stages.find((one) => one.id === task.stage_id);
  return [...new Set([...parseSkills(agent?.skills), ...(stage?.skills ?? [])])].filter((name) => !own.has(name));
}
