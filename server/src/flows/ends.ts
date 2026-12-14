import { getAgent, type Agent, type Pipeline, type Stage } from '../db.js';
import { changesFilesAt, endsOf, isAuthor, workBy, writesWork, type Ends } from './steps.js';
import { flowOf } from './flow.js';

export const stageWrites = (s: Stage): boolean => writesWork(s) && !(isAuthor(s) && getAgent(s.agent_id)?.read_only === 1);
export const pipelineEnds = (pipeline: Pick<Pipeline, 'id'>, agentId?: string | null): Ends => endsOf(workBy(flowOf({ pipeline_id: pipeline.id, run_id: null }) ?? { stages: [] }, agentId).stages, stageWrites);
export const agentEnds = (agent: Pick<Agent, 'read_only'>): Ends => (agent.read_only === 1 ? 'result' : 'delivers');
export const routeChangesFiles = (route: { pipeline?: Pick<Pipeline, 'id'> | undefined; agent?: Pick<Agent, 'id' | 'read_only'> | undefined }): boolean | undefined => {
  if (route.pipeline) return changesFilesAt(pipelineEnds(route.pipeline, route.agent?.id));
  return route.agent ? changesFilesAt(agentEnds(route.agent)) : undefined;
};
export const ENDS_SAID: Record<Ends, string> = { delivers: 'delivers a change', keeps: 'keeps a branch, delivers nothing', result: 'result only, changes no files' };
