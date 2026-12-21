import { Text } from '@astryxdesign/core/Text';
import { mainWay, projectFlow, statusesOf, stepType, type Agent, type Project, type ProjectStatus, type State, type Status } from './api';
import { useT, type Dict } from './i18n';
import { stepStatus } from '../../../server/src/shapes/taskStates.shared';
import { TASK_AGENT } from '../../../server/src/shapes/steps.shared';
import { DECIDER_SETTING, deciderForViewer, deciderWord, NO_DECIDER_NAMES, type DeciderNames } from '../../../server/src/shapes/decider.shared';
import { deciderWords } from './deciderNames';

interface RouteStep { id: string; name: string; kind: string; status?: string; agent_id?: string; settings?: Record<string, string> }

const idleIn = (project: Pick<Project, 'idle_steps'>) => (step: RouteStep) => !project.idle_steps?.includes(step.kind);
export const agentSteps = (agent: Agent | undefined, project: Pick<Project, 'idle_steps'>): RouteStep[] => (agent?.route ?? []).filter(idleIn(project));

function projectSteps(project: Project, state: State): RouteStep[] {
  const flow = projectFlow(project, state);
  if (flow) return mainWay(flow).filter(idleIn(project));
  return agentSteps(state.agents[0], project);
}

const performerOf = (step: RouteStep) => stepType(step.kind)?.performer;

export interface Viewer { me: string | null }
export function stepWord(t: Dict, step: RouteStep, agents: Agent[], names: DeciderNames, viewer?: Viewer): string {
  const performer = performerOf(step);
  if (performer === 'human' && viewer) return deciderForViewer(deciderWords(t), step.settings?.[DECIDER_SETTING], names, viewer.me);
  if (performer === 'human') return deciderWord(deciderWords(t), step.settings?.[DECIDER_SETTING], names);
  if (performer === 'agent') return agents.find((a) => a.id === step.agent_id)?.name ?? (step.agent_id === TASK_AGENT ? t.steps.taskAgent : step.name);
  return step.name;
}
export const routeText = (t: Dict, steps: RouteStep[], agents: Agent[], names: DeciderNames, viewer?: Viewer) => steps.map((step) => stepWord(t, step, agents, names, viewer)).join(' → ');

const named = (statuses: ProjectStatus[], state: Status, t: Dict) => statuses.find((s) => s.state === state)?.name ?? t.status[state].title;
function stepStatusName(statuses: ProjectStatus[], step: RouteStep, t: Dict): string {
  return stepStatus(statuses, step)?.name ?? named(statuses, performerOf(step) === 'human' ? 'review' : 'running', t);
}

export function ruleSentences(t: Dict, project: Project, state: State): string[] {
  const statuses = statusesOf(project);
  const name = (s: Status) => named(statuses, s, t);
  const steps = projectSteps(project, state).map((step) => {
    const performer = performerOf(step);
    const status = stepStatusName(statuses, step, t);
    if (performer === 'human') return t.moves.rulePerson(step.name, status);
    if (performer === 'agent') return t.moves.ruleAgent(step.name, stepWord(t, step, state.agents, NO_DECIDER_NAMES), status);
    return t.moves.ruleDock(step.name, status);
  });
  return [t.moves.ruleStart(name('ready'), name('running')), ...steps, t.moves.ruleDone(name('done')), t.moves.ruleAsk(name('review')), t.moves.ruleFail(name('blocked')), t.moves.ruleYou(name('backlog'), name('ready'), name('blocked'), name('done'))];
}

export function StatusRules({ project, state }: { project: Project; state: State }) {
  const t = useT();
  return (
    <section className="status-rules" aria-label={t.moves.rulesTitle}>
      <Text type="label">{t.moves.rulesTitle}</Text>
      <ul>{ruleSentences(t, project, state).map((line) => <li key={line}><Text type="supporting">{line}</Text></li>)}</ul>
    </section>
  );
}

export function HowStatuses({ project, state }: { project: Project; state: State }) {
  const t = useT();
  return (
    <div className="status-how">
      <Text weight="medium">{t.moves.howTitle}</Text>
      <Text type="supporting" color="secondary">{t.moves.how}</Text>
      <StatusRules project={project} state={state} />
    </div>
  );
}
