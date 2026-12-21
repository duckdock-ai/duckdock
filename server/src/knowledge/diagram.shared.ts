export const TONES = ['blue', 'orange', 'purple', 'yellow', 'teal', 'pink', 'good', 'warn', 'bad'] as const;
export type Tone = (typeof TONES)[number];
export const ITEM_KINDS = ['block', 'note', 'group', 'entry'] as const;
export type ItemKind = (typeof ITEM_KINDS)[number];
export const SHAPES = ['box', 'round', 'ellipse', 'diamond', 'hexagon', 'slant', 'cylinder', 'text'] as const;
export type Shape = (typeof SHAPES)[number];
export const PLAIN_SHAPE: Shape = 'box';
export interface DiagramItem { id: string; kind: ItemKind; title: string; tone?: Tone; shape?: Shape; group?: string }
const THIN = 1;
const MIDDLING = 2;
const THICK = 3;
export const WEIGHTS = [THIN, MIDDLING, THICK] as const;
export type Weight = (typeof WEIGHTS)[number];
export interface DiagramLink { from: string; to: string; label: string; tone?: Tone; weight?: Weight }
export interface DiagramMark { n: number; items: string[]; text: string }
export type DiagramKeys = Partial<Record<Tone, string>>;
export interface Diagram { items: DiagramItem[]; links: DiagramLink[]; marks: DiagramMark[]; keys: DiagramKeys }
export const EMPTY_DIAGRAM: Diagram = { items: [], links: [], marks: [], keys: {} };
export type DiagramOp =
  | { op: 'add'; kind: ItemKind; title?: string | undefined; id?: string | undefined; tone?: Tone | undefined; shape?: Shape | undefined; group?: string | undefined }
  | { op: 'change'; id: string; title?: string | undefined; tone?: Tone | null | undefined; shape?: Shape | null | undefined; group?: string | null | undefined }
  | { op: 'remove'; id: string }
  | { op: 'link'; from: string; to: string; label?: string | undefined; tone?: Tone | null | undefined; weight?: Weight | null | undefined }
  | { op: 'unlink'; from: string; to: string }
  | { op: 'mark'; n: number; text?: string | undefined; items?: string[] | undefined }
  | { op: 'unmark'; n: number }
  | { op: 'key'; tone: Tone; text: string | null };
export type DiagramFault =
  | { kind: 'unknown'; id: string }
  | { kind: 'taken'; id: string }
  | { kind: 'badId'; id: string }
  | { kind: 'noTitle'; id: string }
  | { kind: 'notGroup'; id: string }
  | { kind: 'tooDeep'; id: string; limit: number }
  | { kind: 'insideItself'; id: string }
  | { kind: 'linkToItself'; id: string }
  | { kind: 'intoEntry'; id: string }
  | { kind: 'full'; limit: number };
export class DiagramRefusal extends Error {
  readonly fault: DiagramFault;
  constructor(fault: DiagramFault) { super(fault.kind); this.fault = fault; }
}

export const MAX_ITEMS = 300;
export const MAX_LINKS = 600;
export const MAX_MARKS = 99;
export const MAX_TITLE_CHARS = 160;
export const MAX_ID_CHARS = 24;
export const MAX_DEPTH = 4;
const ID = /^[a-z0-9][a-z0-9_-]*$/;
const INDENT = '  ';
const ITEM_LINE = /^( *)(block|note|group|entry) \[([^\]]+)\](?: (.*))?$/;
const LINK_LINE = /^link (\S+) -> (\S+?)(?:: (.*))?$/;
const MARK_LINE = /^mark (\d+) \[([^\]]*)\]: (.*)$/;
const KEY_LINE = /^key \{([a-z]+)\}: (.*)$/;
const TONE_MARK = /\s*\{([a-z]+)\}$/;
const WEIGHT_MARK = /\s*\^(\d)$/;

const isTone = (word: string | undefined): word is Tone => TONES.some((t) => t === word);
const SHAPE_MARK = /\s*<([a-z]+)>$/;
const isShape = (word: string | undefined): word is Shape => SHAPES.some((s) => s === word);
const shapeOf = (kind: ItemKind, shape: Shape | null | undefined): { shape?: Shape } => (kind === 'block' && shape && shape !== PLAIN_SHAPE ? { shape } : {});
const isKind = (word: string | undefined): word is ItemKind => ITEM_KINDS.some((k) => k === word);
const oneLine = (text: string) => text.replace(/\s+/g, ' ').trim().slice(0, MAX_TITLE_CHARS);
const itemIn = (diagram: Diagram, id: string) => diagram.items.find((i) => i.id === id);

function toned(text: string): { text: string; tone?: Tone } {
  const mark = TONE_MARK.exec(text)?.[1];
  return isTone(mark) ? { text: text.replace(TONE_MARK, ''), tone: mark } : { text };
}

function itemOf(line: string, open: string[]): DiagramItem | undefined {
  const found = ITEM_LINE.exec(line);
  const kind = found?.[2];
  const id = found?.[3];
  if (!found || !id || !isKind(kind)) return undefined;
  const depth = Math.min(Math.floor((found[1]?.length ?? 0) / INDENT.length), open.length);
  open.length = depth;
  const group = open[depth - 1];
  const { text: shaped, tone } = toned(found[4] ?? '');
  const drawn = SHAPE_MARK.exec(shaped)?.[1];
  const text = isShape(drawn) ? shaped.replace(SHAPE_MARK, '') : shaped;
  if (kind === 'group') open.push(id);
  return { id, kind, title: text, ...(tone ? { tone } : {}), ...shapeOf(kind, isShape(drawn) ? drawn : undefined), ...(group ? { group } : {}) };
}

function linkOf(line: string): DiagramLink | undefined {
  const found = LINK_LINE.exec(line);
  const from = found?.[1];
  const to = found?.[2];
  if (!from || !to) return undefined;
  const tail = found?.[3] ?? '';
  const weight = WEIGHTS.find((one) => String(one) === WEIGHT_MARK.exec(tail)?.[1]);
  const { text, tone } = toned(tail.replace(WEIGHT_MARK, ''));
  return { from, to, label: text, ...(tone ? { tone } : {}), ...(weight ? { weight } : {}) };
}

function markOf(line: string): DiagramMark | undefined {
  const found = MARK_LINE.exec(line);
  if (!found) return undefined;
  return { n: Number(found[1]), items: (found[2] ?? '').split(',').map((id) => id.trim()).filter(Boolean), text: found[3] ?? '' };
}

export function parseDiagram(body: string): Diagram {
  const items: DiagramItem[] = [];
  const links: DiagramLink[] = [];
  const marks: DiagramMark[] = [];
  const keys: DiagramKeys = {};
  const open: string[] = [];
  for (const line of body.split('\n')) {
    const item = itemOf(line, open);
    if (item) { items.push(item); continue; }
    const link = linkOf(line);
    if (link) { links.push(link); continue; }
    const mark = markOf(line);
    if (mark) { marks.push(mark); continue; }
    const key = KEY_LINE.exec(line);
    const tone = key?.[1];
    if (key && isTone(tone)) keys[tone] = key[2] ?? '';
  }
  const known = new Set(items.map((i) => i.id));
  return { items, keys, links: links.filter((l) => known.has(l.from) && known.has(l.to)), marks: marks.map((k) => ({ ...k, items: k.items.filter((id) => known.has(id)) })) };
}

const suffix = (tone: Tone | undefined) => (tone ? ` {${tone}}` : '');

export function printDiagram(diagram: Diagram): string {
  const lines: string[] = [];
  const under = (group: string | undefined, indent: string) => {
    for (const i of diagram.items) {
      if (i.group !== group) continue;
      lines.push(`${indent}${i.kind} [${i.id}]${i.title ? ` ${i.title}` : ''}${i.shape ? ` <${i.shape}>` : ''}${suffix(i.tone)}`);
      if (i.kind === 'group') under(i.id, indent + INDENT);
    }
  };
  under(undefined, '');
  for (const l of diagram.links) {
    const tail = `${l.label}${suffix(l.tone)}${l.weight ? ` ^${l.weight}` : ''}`.trim();
    lines.push(`link ${l.from} -> ${l.to}${tail ? `: ${tail}` : ''}`);
  }
  for (const k of [...diagram.marks].sort((a, b) => a.n - b.n)) lines.push(`mark ${k.n} [${k.items.join(', ')}]: ${k.text}`);
  for (const tone of TONES) { const text = diagram.keys[tone]; if (text) lines.push(`key {${tone}}: ${text}`); }
  return lines.join('\n');
}

function freeId(diagram: Diagram, kind: ItemKind): string {
  const taken = new Set(diagram.items.map((i) => i.id));
  for (let n = diagram.items.length + 1; ; n++) {
    const id = `${kind.charAt(0)}${n}`;
    if (!taken.has(id)) return id;
  }
}

export function depthOf(diagram: Diagram, id: string | undefined): number {
  let depth = 0;
  for (let at = id ? itemIn(diagram, id) : undefined; at && depth <= MAX_ITEMS; at = at.group ? itemIn(diagram, at.group) : undefined) depth++;
  return depth;
}
const below = (diagram: Diagram, id: string): number => Math.max(0, ...diagram.items.filter((i) => i.group === id).map((i) => 1 + below(diagram, i.id)));
export const liesIn = (diagram: Diagram, id: string | undefined, group: string): boolean => { const at = id ? itemIn(diagram, id) : undefined; return !!at && (at.id === group || liesIn(diagram, at.group, group)); };

function groupFor(diagram: Diagram, id: string, group: string | null | undefined): string | undefined {
  if (!group) return undefined;
  const target = itemIn(diagram, group);
  if (!target) throw new DiagramRefusal({ kind: 'unknown', id: group });
  if (target.kind !== 'group') throw new DiagramRefusal({ kind: 'notGroup', id: group });
  if (liesIn(diagram, group, id)) throw new DiagramRefusal({ kind: 'insideItself', id });
  if (depthOf(diagram, group) + 1 + below(diagram, id) > MAX_DEPTH) throw new DiagramRefusal({ kind: 'tooDeep', id, limit: MAX_DEPTH });
  return group;
}

function added(diagram: Diagram, op: Extract<DiagramOp, { op: 'add' }>): Diagram {
  if (diagram.items.length >= MAX_ITEMS) throw new DiagramRefusal({ kind: 'full', limit: MAX_ITEMS });
  const id = op.id ?? freeId(diagram, op.kind);
  if (id.length > MAX_ID_CHARS || !ID.test(id)) throw new DiagramRefusal({ kind: 'badId', id });
  if (itemIn(diagram, id)) throw new DiagramRefusal({ kind: 'taken', id });
  const title = oneLine(op.title ?? '');
  if (!title && op.kind !== 'entry') throw new DiagramRefusal({ kind: 'noTitle', id });
  const group = groupFor(diagram, id, op.group);
  return { ...diagram, items: [...diagram.items, { id, kind: op.kind, title, ...(op.tone ? { tone: op.tone } : {}), ...shapeOf(op.kind, op.shape), ...(group ? { group } : {}) }] };
}

function changed(diagram: Diagram, op: Extract<DiagramOp, { op: 'change' }>): Diagram {
  const old = itemIn(diagram, op.id);
  if (!old) throw new DiagramRefusal({ kind: 'unknown', id: op.id });
  const tone = op.tone === undefined ? old.tone : op.tone ?? undefined;
  const group = op.group === undefined ? old.group : groupFor(diagram, old.id, op.group);
  const title = op.title === undefined ? old.title : oneLine(op.title);
  if (!title && old.kind !== 'entry') throw new DiagramRefusal({ kind: 'noTitle', id: old.id });
  const next: DiagramItem = { id: old.id, kind: old.kind, title, ...(tone ? { tone } : {}), ...shapeOf(old.kind, op.shape === undefined ? old.shape : op.shape), ...(group ? { group } : {}) };
  return { ...diagram, items: diagram.items.map((i) => (i.id === old.id ? next : i)) };
}

function removed(diagram: Diagram, id: string): Diagram {
  const gone = itemIn(diagram, id);
  if (!gone) throw new DiagramRefusal({ kind: 'unknown', id });
  const lifted = (i: DiagramItem): DiagramItem => { if (i.group !== id) return i; const { group: _left, ...loose } = i; return gone.group ? { ...loose, group: gone.group } : loose; };
  return {
    ...diagram,
    items: diagram.items.filter((i) => i.id !== id).map(lifted),
    links: diagram.links.filter((l) => l.from !== id && l.to !== id),
    marks: diagram.marks.map((k) => ({ ...k, items: k.items.filter((item) => item !== id) })),
  };
}

function linked(diagram: Diagram, op: Extract<DiagramOp, { op: 'link' }>): Diagram {
  if (op.from === op.to) throw new DiagramRefusal({ kind: 'linkToItself', id: op.from });
  for (const id of [op.from, op.to]) if (!itemIn(diagram, id)) throw new DiagramRefusal({ kind: 'unknown', id });
  if (itemIn(diagram, op.to)?.kind === 'entry') throw new DiagramRefusal({ kind: 'intoEntry', id: op.to });
  const old = diagram.links.find((l) => l.from === op.from && l.to === op.to);
  if (!old && diagram.links.length >= MAX_LINKS) throw new DiagramRefusal({ kind: 'full', limit: MAX_LINKS });
  const tone = op.tone === undefined ? old?.tone : op.tone ?? undefined;
  const weight = op.weight === undefined ? old?.weight : op.weight ?? undefined;
  const next: DiagramLink = { from: op.from, to: op.to, label: op.label === undefined ? old?.label ?? '' : oneLine(op.label), ...(tone ? { tone } : {}), ...(weight ? { weight } : {}) };
  return { ...diagram, links: old ? diagram.links.map((l) => (l === old ? next : l)) : [...diagram.links, next] };
}

function unlinked(diagram: Diagram, op: Extract<DiagramOp, { op: 'unlink' }>): Diagram {
  if (!diagram.links.some((l) => l.from === op.from && l.to === op.to)) throw new DiagramRefusal({ kind: 'unknown', id: `${op.from} -> ${op.to}` });
  return { ...diagram, links: diagram.links.filter((l) => l.from !== op.from || l.to !== op.to) };
}

function marked(diagram: Diagram, op: Extract<DiagramOp, { op: 'mark' }>): Diagram {
  const old = diagram.marks.find((k) => k.n === op.n);
  for (const id of op.items ?? []) if (!itemIn(diagram, id)) throw new DiagramRefusal({ kind: 'unknown', id });
  const text = op.text === undefined ? old?.text ?? '' : oneLine(op.text);
  if (!text) throw new DiagramRefusal({ kind: 'noTitle', id: `mark ${op.n}` });
  const next: DiagramMark = { n: op.n, text, items: op.items ? [...new Set(op.items)] : old?.items ?? [] };
  return { ...diagram, marks: old ? diagram.marks.map((k) => (k === old ? next : k)) : [...diagram.marks, next] };
}

function keyed(diagram: Diagram, op: Extract<DiagramOp, { op: 'key' }>): Diagram {
  const { [op.tone]: _old, ...rest } = diagram.keys;
  const text = op.text === null ? '' : oneLine(op.text);
  return { ...diagram, keys: text ? { ...rest, [op.tone]: text } : rest };
}

const APPLY: { [K in DiagramOp['op']]: (diagram: Diagram, op: Extract<DiagramOp, { op: K }>) => Diagram } = {
  add: added,
  change: changed,
  remove: (diagram, op) => removed(diagram, op.id),
  link: linked,
  unlink: unlinked,
  mark: marked,
  unmark: (diagram, op) => { if (!diagram.marks.some((k) => k.n === op.n)) throw new DiagramRefusal({ kind: 'unknown', id: `mark ${op.n}` }); return { ...diagram, marks: diagram.marks.filter((k) => k.n !== op.n) }; },
  key: keyed,
};
export const applyOp = <K extends DiagramOp['op']>(diagram: Diagram, op: Extract<DiagramOp, { op: K }>): Diagram => APPLY[op.op as K](diagram, op);
export const applyOps = (diagram: Diagram, ops: DiagramOp[]): Diagram => ops.reduce((b: Diagram, op) => applyOp(b, op), diagram);
