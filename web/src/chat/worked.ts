export interface PartLine { id: number }
export type PartOf<L extends PartLine> = { kind: 'text' | 'thinking' | 'plan' | 'action' | 'proposal'; line: L } | { kind: 'steps'; id: number; lines: L[] };
export const keyOf = <L extends PartLine>(part: PartOf<L>) => (part.kind === 'steps' ? `steps:${part.id}` : `${part.kind}:${part.line.id}`);

export interface WorkGroup<L extends PartLine> { kind: 'work'; key: string; parts: PartOf<L>[]; cards: PartOf<L>[] }
export type Shown<L extends PartLine> = { kind: 'one'; part: PartOf<L> } | WorkGroup<L>;
const WORK_KINDS = new Set<PartOf<PartLine>['kind']>(['steps', 'thinking', 'action']);

export function shownOf<L extends PartLine>(parts: PartOf<L>[]): Shown<L>[] {
  const shown: Shown<L>[] = [];
  for (const part of parts) {
    if (!WORK_KINDS.has(part.kind)) { shown.push({ kind: 'one', part }); continue; }
    const last = shown.at(-1);
    const group: WorkGroup<L> = last?.kind === 'work' ? last : { kind: 'work', key: `work:${keyOf(part)}`, parts: [], cards: [] };
    if (group !== last) shown.push(group);
    (part.kind === 'action' ? group.cards : group.parts).push(part);
  }
  return shown;
}
