import { getAgent, getProject, listAgents, type Stage, type Task } from '../db.js';
import { STEP, TASK_AGENT, takesTaskAgent } from '../shapes/steps.shared.js';
import { flowOf } from './flow.js';
import { workBy } from './steps.js';

type Performing = Pick<Task, 'agent_id' | 'project_id'>;
const namedWork = (s: Stage): boolean => s.kind === STEP.work && s.agent_id !== TASK_AGENT;
const namesWriter = (s: Stage): boolean => namedWork(s) && getAgent(s.agent_id)?.read_only === 0;

function projectWriter(projectId: string): string | undefined {
  const pipelineId = getProject(projectId)?.pipeline_id ?? null;
  const flow = pipelineId ? flowOf({ pipeline_id: pipelineId, run_id: null }) : undefined;
  return flow?.stages.find(namesWriter)?.agent_id;
}

export const taskAgentOf = (task: Performing): string | undefined =>
  getAgent(task.agent_id)?.id ?? projectWriter(task.project_id) ?? listAgents().find((a) => a.read_only !== 1)?.id;

export const performedFor = <T extends { stages: Stage[] }>(flow: T, task: Performing): T => workBy(flow, taskAgentOf(task));

export const worksAStep = (flow: { stages: Stage[] }, agentId: string): boolean => flow.stages.some((s) => takesTaskAgent(s) || (namedWork(s) && s.agent_id === agentId));
