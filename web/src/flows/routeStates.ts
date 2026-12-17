export interface PassedStep { node_id: string; status: string; performer: string }
export interface RouteState { status: string; times: number }

const HUMAN = 'human';
const HELD = 'held';
const RUNNING = 'running';

export function routeStates(way: { id: string }[], steps: PassedStep[]): Record<string, RouteState> {
  return Object.fromEntries(way.map((stage, i) => {
    const passes = steps.filter((s) => s.node_id === stage.id);
    const last = passes.at(-1);
    const reached = way.slice(i + 1).some((later) => steps.some((s) => s.node_id === later.id));
    const status = last ? (last.status === RUNNING && last.performer === HUMAN ? HELD : last.status) : reached ? 'skipped' : 'pending';
    return [stage.id, { status, times: passes.length }];
  }));
}
