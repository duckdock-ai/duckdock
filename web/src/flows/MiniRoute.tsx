import { Blob, lookOf } from '../agents/Blob';
import { mainWay, stepType, type Agent, type PipelineGraph } from '../platform/api';
import { deciderWords, useDeciderNames } from '../platform/deciderNames';
import { useT } from '../platform/i18n';
import { NavIcon } from '../platform/icons';
import { DECIDER_SETTING, deciderWord } from '../../../server/src/shapes/decider.shared';
import { byHuman } from '../../../server/src/shapes/performers.shared';
import { stepIcon } from './Flow';
import type { RouteState } from './routeStates';

const MINI_BLOB = 16;

interface Props { flow: Pick<PipelineGraph, 'stages' | 'edges'>; agents: Agent[]; states?: Record<string, RouteState>; titles?: Record<string, string> }

export function MiniRoute({ flow, agents, states, titles }: Props) {
  const t = useT();
  const names = useDeciderNames();
  return (
    <span className="mini-route">
      {mainWay(flow).map((stage) => {
        const agent = agents.find((a) => a.id === stage.agent_id);
        const state = states?.[stage.id];
        const decider = byHuman(stepType(stage.kind)) ? deciderWord(deciderWords(t), stage.settings?.[DECIDER_SETTING], names) : '';
        return (
          <span key={stage.id} className={`mini-step${state ? ` step-${state.status}` : ''}`} title={titles?.[stage.id]}>
            {agent ? <Blob look={lookOf(agent)} size={MINI_BLOB} /> : <NavIcon name={stepIcon(stage.kind)} />}
            <span>{stage.name}</span>
            {decider && <span className="mini-step-who">{decider}</span>}
            {state && state.times > 1 && <span className="mini-step-times">×{state.times}</span>}
          </span>
        );
      })}
    </span>
  );
}
