import { Text } from '@astryxdesign/core/Text';
import { Fact, Part, tailOf } from '../chat/ContextPanel';
import { parseSkills } from '../platform/SkillPicker';
import { PullRefChip } from '../chat/LiveRefs';
import { isEpic, type State, type Task } from '../platform/api';
import { useT } from '../platform/i18n';
import { DIFF_TAB } from '../platform/taskTab';

const OVERVIEW_TAB = 'overview';
const REPORT_TAB = 'report';
const SHOTS_TAB = 'shots';
const DIAGRAMS_TAB = 'diagrams';

interface Props { task: Task; state: State; shots: number; onTab: (tab: string) => void }

function Route({ task, state }: Pick<Props, 'task' | 'state'>) {
  const t = useT();
  const stages = state.pipelines.find((one) => one.id === task.pipeline_id)?.stages ?? [];
  const agent = state.agents.find((one) => one.id === task.agent_id)?.name ?? '';
  if (!stages.length) return <Text maxLines={1}>{agent ? t.taskContext.oneAgent(agent) : '—'}</Text>;
  const at = stages.findIndex((stage) => stage.id === task.stage_id);
  return (
    <ol className="ctx-route" aria-label={t.taskContext.route}>
      {stages.map((stage, i) => <li key={stage.id} className={i === at ? 'now' : i < at ? 'past' : ''} title={stage.name}><span>{stage.name}</span></li>)}
    </ol>
  );
}

function Place({ task, state }: Pick<Props, 'task' | 'state'>) {
  const t = useT();
  const place = state.places?.find((one) => one.id === task.place_id)?.name ?? '';
  const served = (state.processes ?? []).filter((one) => one.task_id === task.id && one.state === 'running' && one.port);
  if (!place && !served.length) return null;
  return (
    <Fact label={t.taskContext.place}>
      <span className="ctx-inline">
        {place && <Text maxLines={1}>{place}</Text>}
        {served.map((one) => <a key={one.id} href={one.url} target="_blank" rel="noreferrer"><code>:{one.port}</code></a>)}
      </span>
    </Fact>
  );
}

function Results({ task, shots, onTab }: Pick<Props, 'task' | 'shots' | 'onTab'>) {
  const t = useT();
  const words = t.taskContext;
  const pulls = task.pulls ?? [];
  const added = pulls.reduce((sum, pull) => sum + pull.additions, 0);
  const removed = pulls.reduce((sum, pull) => sum + pull.deletions, 0);
  return (
    <Part item="results" title={words.results}>
      <div className="ctx-links">
        <button type="button" className="link" onClick={() => onTab(REPORT_TAB)}>{words.report}</button>
        <button type="button" className="link" onClick={() => onTab(DIFF_TAB)}>{added || removed ? words.changes(added, removed) : words.changesPlain}</button>
        {shots > 0 && <button type="button" className="link" onClick={() => onTab(SHOTS_TAB)}>{words.shots(shots)}</button>}
        <button type="button" className="link" onClick={() => onTab(DIAGRAMS_TAB)}>{words.diagrams}</button>
      </div>
      {pulls.length > 0 && <div className="ctx-chips">{pulls.map((pull) => <PullRefChip key={pull.id} pull={pull} label={`${pull.repo}#${pull.number}`} />)}</div>}
    </Part>
  );
}

export function TaskContext({ task, state, shots, onTab }: Props) {
  const t = useT();
  const words = t.taskContext;
  if (isEpic(task)) return null;
  const own = state.agents.find((one) => one.id === task.agent_id);
  const agent = own?.name ?? '';
  const stage = state.pipelines.find((one) => one.id === task.pipeline_id)?.stages.find((one) => one.id === task.stage_id);
  const skills = [...new Set([...parseSkills(task.skills), ...parseSkills(own?.skills), ...(stage?.skills ?? [])])];
  return (
    <div className="task-context">
      <Part item="worktree" title={words.workplace}>
        <Fact label={words.worktree} {...(task.worktree ? { title: task.worktree } : {})}>{task.worktree ? <code className="ctx-path">{tailOf(task.worktree)}</code> : <Text color="secondary">{words.noWorktree}</Text>}</Fact>
        {task.branch && <Fact label={words.branch} title={task.branch}><code className="ctx-path">{task.branch}</code></Fact>}
        {agent && <Fact label={words.agent}><Text maxLines={1}>{agent}</Text></Fact>}
        <Place task={task} state={state} />
      </Part>
      <Part item="route" title={words.route}><Route task={task} state={state} /></Part>
      <Part item="brief" title={words.briefSkills}>
        <div className="ctx-links"><button type="button" className="link" onClick={() => onTab(OVERVIEW_TAB)}>{words.openBrief}</button></div>
        {skills.length > 0 && <div className="ctx-chips">{skills.map((name) => <span key={name} className="ctx-tag"><Text type="supporting">{name}</Text></span>)}</div>}
      </Part>
      <Results task={task} shots={shots} onTab={onTab} />
    </div>
  );
}
