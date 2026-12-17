export const TOUR = ['steps', 'agent', 'outcomes', 'person', 'nested'] as const;
export type TourStop = (typeof TOUR)[number];
export interface TourLine { from: string; to: string; on: string }
export type TourTarget = { node: string } | { line: TourLine } | null;
interface TourStage { id: string; kind: string; agent_id: string }
interface TourGraph { stages: TourStage[]; edges: TourLine[] }

const PASSED = 'pass';
const WORKS = 'work';
const PERSON = 'human';
const NESTED = 'call';

const nodeOf = (stage: TourStage | undefined): TourTarget => (stage ? { node: stage.id } : null);

export function tourTargets(graph: TourGraph): Record<TourStop, TourTarget> {
  const ids = new Set(graph.stages.map((one) => one.id));
  const worker = graph.stages.find((one) => one.kind === WORKS);
  const agented = graph.stages.filter((one) => one.agent_id);
  const line = graph.edges.find((one) => one.on !== PASSED && ids.has(one.from) && ids.has(one.to));
  return {
    steps: nodeOf(worker),
    agent: nodeOf(agented.find((one) => one !== worker) ?? agented[0]),
    outcomes: line ? { line: { from: line.from, to: line.to, on: line.on } } : null,
    person: nodeOf(graph.stages.find((one) => one.kind === PERSON)),
    nested: nodeOf(graph.stages.find((one) => one.kind === NESTED)),
  };
}
