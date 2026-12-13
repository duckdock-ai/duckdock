import { END, PASS, START } from '../platform/api';
import type { Dict } from '../platform/i18n';
import type { IconName } from '../platform/icons';
import { outcomeText, type LineMark, type RouteEdge, type StageNode, type StepMark } from './Flow';
import { stageIn, type Diagram, type FlowChanges } from './flowGraph';

const NAMES_LISTED = 3;

export interface Drawn { diagram: Diagram; marks: Record<string, StepMark>; lineMarks: Record<string, LineMark> }
export interface DiffItem { key: string; of: 'step' | 'line'; icon: IconName; tone: 'added' | 'changed' | 'removed'; text: string; detail?: string | undefined; before: string[]; after: string[] }

export function drawnSide(side: 'before' | 'after', diagram: Diagram, changes: FlowChanges, t: Dict): Drawn {
  const changed = changes.changed.map(({ step }) => step);
  const steps: [StageNode[], StepMark['tone']][] = side === 'before' ? [[changes.removed, 'removed'], [changed, 'changed']] : [[changes.added, 'added'], [changed, 'changed']];
  const lines: [RouteEdge[], LineMark['tone']][] = side === 'before' ? [[changes.linesRemoved, 'removed'], [changes.linesMoved, 'removed']] : [[changes.linesAdded, 'added'], [changes.linesMoved, 'moved']];
  const marks: Record<string, StepMark> = Object.fromEntries(steps.flatMap(([list, tone]) => list.map((step) => [step.id, { tone, label: t.canvas.tones[tone] }])));
  const lineMarks: Record<string, LineMark> = Object.fromEntries(lines.flatMap(([list, tone]) => list.map((line) => [line.id, { tone }])));
  return { diagram, marks, lineMarks };
}

function nameIn(t: Dict, d: Diagram, id: string): string {
  if (id === START) return t.flow.start;
  if (id === END) return t.steps.end;
  return stageIn(d.nodes, id)?.data.name ?? id;
}

export function diffItems(t: Dict, changes: FlowChanges, from: Diagram, to: Diagram): DiffItem[] {
  const line = (e: RouteEdge, d: Diagram) => `${nameIn(t, d, e.source)} → ${nameIn(t, d, e.target)}`;
  const outcome = (e: RouteEdge) => ((e.data?.on ?? PASS) === PASS ? undefined : outcomeText(t, e.data?.on ?? PASS));
  const ends = (e: RouteEdge) => [e.source, e.target];
  return [
    ...changes.added.map((s): DiffItem => ({ key: `+${s.id}`, of: 'step', icon: 'plus', tone: 'added', text: s.data.name, detail: t.canvas.tones.added, before: [], after: [s.id] })),
    ...changes.changed.map(({ step, fields }): DiffItem => ({ key: `~${step.id}`, of: 'step', icon: 'edit', tone: 'changed', text: step.data.name, detail: fields.map((f) => t.canvas.fields[f] ?? f).join(', '), before: [step.id], after: [step.id] })),
    ...changes.removed.map((s): DiffItem => ({ key: `-${s.id}`, of: 'step', icon: 'trash', tone: 'removed', text: s.data.name, detail: t.canvas.tones.removed, before: [s.id], after: [] })),
    ...changes.linesAdded.map((e): DiffItem => ({ key: `+${e.id}`, of: 'line', icon: 'plus', tone: 'added', text: line(e, to), detail: outcome(e), before: [], after: ends(e) })),
    ...changes.linesMoved.map((e): DiffItem => {
      const was = from.edges.find((old) => old.id === e.id);
      return { key: `~${e.id}`, of: 'line', icon: 'move', tone: 'changed', text: line(e, to), detail: t.canvas.lineWas(nameIn(t, from, was?.target ?? '')), before: was ? ends(was) : [], after: ends(e) };
    }),
    ...changes.linesRemoved.map((e): DiffItem => ({ key: `-${e.id}`, of: 'line', icon: 'trash', tone: 'removed', text: line(e, from), detail: outcome(e), before: ends(e), after: [] })),
  ];
}

export function changesText(t: Dict, changes: FlowChanges): string {
  const names = (steps: { data: { name: string } }[]) => { const shown = steps.slice(0, NAMES_LISTED).map((s) => s.data.name).join(', '); return steps.length > NAMES_LISTED ? t.canvas.andMore(shown, steps.length - NAMES_LISTED) : shown; };
  const lines = changes.linesAdded.length + changes.linesMoved.length + changes.linesRemoved.length;
  return [
    changes.added.length ? t.canvas.summaryAdded(names(changes.added)) : '',
    changes.changed.length ? t.canvas.summaryChanged(names(changes.changed.map((c) => c.step))) : '',
    changes.removed.length ? t.canvas.summaryRemoved(names(changes.removed)) : '',
    lines ? t.canvas.summaryLines(lines) : '',
  ].filter(Boolean).join('\n');
}
