import { outcomesOf } from '../shapes/outcomes.shared.js';
import { byHuman } from '../shapes/performers.shared.js';
import type { Stage } from '../db.js';
import { applyOps, EMPTY_DIAGRAM, type Diagram, type DiagramOp, type Tone } from '../knowledge/diagram.shared.js';
import { entryOf, moveBy, type Flow, type Move } from './route.js';
import { stepType } from './steps.js';

export interface ChartWords {
  start: string; end: string; made: string;
  outcome: (id: string) => string;
  counted: (outcome: string, max: number) => string;
  held: (step: string, max: number) => string;
  stranded: (step: string) => string;
}

const START = 'start';
const END = 'end';
const PERSON: Tone = 'purple';
const isPerson = (stage: Stage) => byHuman(stepType(stage.kind));
const never = () => false;

interface Arrow { from: string; to: string; labels: string[]; tone?: Tone }

export function flowChart(flow: Flow, words: ChartWords): Diagram {
  const first = entryOf(flow, null);
  const idOf = new Map(flow.stages.map((s, i) => [s.id, `s${i + 1}`]));
  const ops: DiagramOp[] = [{ op: 'add', kind: 'entry', id: START, title: words.start }];
  const arrows = new Map<string, Arrow>();
  const sides = new Map<string, string>();
  const draw = (from: string, to: string, label: string, tone?: Tone) => {
    const arrow = arrows.get(`${from} ${to}`) ?? { from, to, labels: [], ...(tone ? { tone } : {}) };
    if (!arrow.labels.includes(label)) arrow.labels.push(label);
    arrows.set(`${from} ${to}`, arrow);
  };
  const side = (key: string, letter: string, title: string, tone: Tone) => {
    const known = sides.get(key);
    if (known) return known;
    const id = `${letter}${sides.size + 1}`;
    sides.set(key, id);
    ops.push({ op: 'add', kind: 'block', id, title, tone });
    return id;
  };
  const seen = new Set<string>();
  const drawn = new Set<string>();
  let ends = false;
  const follow = (stage: Stage, outcome: string, move: Move, from: string) => {
    const label = words.outcome(outcome);
    if (move.kind === 'done') { ends = true; draw(from, END, label, 'good'); return; }
    if (move.kind === 'stuck' && move.why === 'loopsExhausted') { draw(from, side(`held ${stage.id}`, 'h', words.held(stage.name, flow.max_loops), 'warn'), label, 'warn'); return; }
    if (move.kind === 'stuck') { draw(from, side(`stranded ${stage.id}`, 'x', words.stranded(stage.name), 'bad'), label, 'bad'); return; }
    const nexts = move.kind === 'fork' ? move.lines.flatMap((id) => flow.stages.find((s) => s.id === id) ?? []) : [move.next];
    for (const next of nexts) {
      const to = idOf.get(next.id);
      if (to && to !== from) draw(from, to, move.rework ? words.counted(label, flow.max_loops) : label);
      visit(next, isPerson(next) ? 0 : move.loops);
    }
  };
  const visit = (stage: Stage, loops: number) => {
    const from = idOf.get(stage.id);
    if (!from || seen.has(`${stage.id} ${loops}`)) return;
    seen.add(`${stage.id} ${loops}`);
    if (!drawn.has(stage.id)) { drawn.add(stage.id); ops.push({ op: 'add', kind: 'block', id: from, title: stage.name, ...(isPerson(stage) ? { tone: PERSON } : {}) }); }
    for (const outcome of outcomesOf(stepType(stage.kind)?.outcomes, stage)) follow(stage, outcome.id, moveBy(flow, stage, outcome.id, loops, never), from);
  };
  if (first) { visit(first, 0); draw(START, idOf.get(first.id) ?? END, ''); }
  if (ends) ops.push({ op: 'add', kind: 'block', id: END, title: words.end, tone: 'good' });
  ops.push({ op: 'add', kind: 'note', id: 'made', title: words.made });
  const links: DiagramOp[] = [...arrows.values()].filter((a) => a.to !== END || ends).map((a) => ({ op: 'link', from: a.from, to: a.to, label: a.labels.filter(Boolean).join(' / '), ...(a.tone && a.tone !== 'good' ? { tone: a.tone } : {}) }));
  return applyOps(EMPTY_DIAGRAM, [...ops, ...links]);
}
