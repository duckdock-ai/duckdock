import { Blob, lookOf } from '../agents/Blob';
import { mainWay, type Agent, type PipelineGraph } from '../platform/api';
import { NavIcon } from '../platform/icons';
import { stepIcon } from './Flow';
import type { RouteState } from './routeStates';

const MINI_BLOB = 16;

interface Props { flow: Pick<PipelineGraph, 'stages' | 'edges'>; agents: Agent[]; states?: Record<string, RouteState>; titles?: Record<string, string> }

export function MiniRoute({ flow, agents, states, titles }: Props) {
  return (
    <span className="mini-route">
      {mainWay(flow).map((stage) => {
        const agent = agents.find((a) => a.id === stage.agent_id);
        const state = states?.[stage.id];
        return (
          <span key={stage.id} className={`mini-step${state ? ` step-${state.status}` : ''}`} title={titles?.[stage.id]}>
            {agent ? <Blob look={lookOf(agent)} size={MINI_BLOB} /> : <NavIcon name={stepIcon(stage.kind)} />}
            <span>{stage.name}</span>
            {state && state.times > 1 && <span className="mini-step-times">×{state.times}</span>}
          </span>
        );
      })}
    </span>
  );
}
