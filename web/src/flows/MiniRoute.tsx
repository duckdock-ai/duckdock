import { Blob, lookOf } from '../agents/Blob';
import { mainWay, type Agent, type PipelineGraph } from '../platform/api';
import { NavIcon } from '../platform/icons';
import { stepIcon } from './Flow';

const MINI_BLOB = 16;

export function MiniRoute({ flow, agents }: { flow: Pick<PipelineGraph, 'stages' | 'edges'>; agents: Agent[] }) {
  return (
    <span className="mini-route">
      {mainWay(flow).map((stage) => {
        const agent = agents.find((a) => a.id === stage.agent_id);
        return (
          <span key={stage.id} className="mini-step">
            {agent ? <Blob look={lookOf(agent)} size={MINI_BLOB} /> : <NavIcon name={stepIcon(stage.kind)} />}
            <span>{stage.name}</span>
          </span>
        );
      })}
    </span>
  );
}
