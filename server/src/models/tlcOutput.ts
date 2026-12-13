export type Vars = Record<string, string>;
export interface TraceStep { n: number; action: string; vars: Vars }
export interface Broken { kind: 'invariant' | 'deadlock' | 'property'; rule: string; trace: TraceStep[]; backTo: number | null; stutters: boolean }
export type Verdict =
  | { kind: 'passed'; states: number; distinct: number }
  | { kind: 'broken'; states: number; distinct: number; broken: Broken }
  | { kind: 'error'; text: string };

export const INITIAL = 'Init';
const MESSAGE = /@!@!@STARTMSG (\d+):(\d+) @!@!@\r?\n([\s\S]*?)\r?\n?@!@!@ENDMSG \1 @!@!@/g;
const ERROR_CLASS = '1';
const STATE_HEAD = /^(\d+): <(.+)>$/;
const BACK = /^(\d+): Back to state/;
const STUTTER = /^(\d+): Stuttering/;
const COUNTS = /(\d+) states generated, (\d+) distinct states found/;
const INVARIANT = /^Invariant (\S+) is violated/;
const ACTION_PROPERTY = /^Action property (\S+) is violated/;
const DEADLOCK = /^Deadlock reached/;
const TEMPORAL = /^Temporal properties were violated/;
const SUCCESS = /No error has been found/;
const CONJUNCT = /^\/\\ /;
const MAX_ERROR_CHARS = 4000;

export function varsOf(text: string): Vars {
  const vars: Vars = {};
  let name = '';
  for (const line of text.split(/\r?\n/)) {
    const head = /^(?:\/\\ )?([A-Za-z_][A-Za-z0-9_]*) = (.*)$/.exec(line);
    const opens = head && (CONJUNCT.test(line) || !name);
    if (opens && head[1] !== undefined) { name = head[1]; vars[name] = head[2] ?? ''; }
    else if (name) vars[name] = `${vars[name] ?? ''}\n${line}`;
  }
  return Object.fromEntries(Object.entries(vars).map(([key, value]) => [key, value.replace(/\s+/g, ' ').trim()]));
}

const actionOf = (head: string) => (head.startsWith('Initial predicate') ? INITIAL : /^([A-Za-z_][A-Za-z0-9_]*)/.exec(head)?.[1] ?? head);

interface Reading { states: number; distinct: number; passed: boolean; broken: Broken | null; errors: string[] }

function ruleOf(body: string): Pick<Broken, 'kind' | 'rule'> | null {
  const invariant = INVARIANT.exec(body)?.[1];
  if (invariant) return { kind: 'invariant', rule: invariant };
  const property = ACTION_PROPERTY.exec(body)?.[1];
  if (property) return { kind: 'property', rule: property };
  if (DEADLOCK.test(body)) return { kind: 'deadlock', rule: '' };
  if (TEMPORAL.test(body)) return { kind: 'property', rule: '' };
  return null;
}

function traceLine(body: string, broken: Broken): boolean {
  const first = body.split(/\r?\n/, 1)[0] ?? '';
  const state = STATE_HEAD.exec(first);
  if (state) { broken.trace.push({ n: Number(state[1]), action: actionOf(state[2] ?? ''), vars: varsOf(body.slice(first.length + 1)) }); return true; }
  const back = BACK.exec(first);
  if (back) { broken.backTo = Number(/Back to state (\d+)/.exec(first)?.[1] ?? back[1]); return true; }
  if (STUTTER.test(first)) { broken.stutters = true; return true; }
  return false;
}

function take(read: Reading, level: string, body: string): void {
  const counts = COUNTS.exec(body);
  if (counts) { read.states = Number(counts[1]); read.distinct = Number(counts[2]); return; }
  if (SUCCESS.test(body)) { read.passed = true; return; }
  const rule = ruleOf(body);
  if (rule && !read.broken) { read.broken = { ...rule, trace: [], backTo: null, stutters: false }; return; }
  if (read.broken && traceLine(body, read.broken)) return;
  if (level === ERROR_CLASS && !rule) read.errors.push(body.trim());
}

export function readTlc(output: string): Verdict {
  const read: Reading = { states: 0, distinct: 0, passed: false, broken: null, errors: [] };
  for (const found of output.matchAll(MESSAGE)) take(read, found[2] ?? '', found[3] ?? '');
  if (read.broken) return { kind: 'broken', states: read.states, distinct: read.distinct, broken: read.broken };
  if (read.passed && !read.errors.length) return { kind: 'passed', states: read.states, distinct: read.distinct };
  return { kind: 'error', text: (read.errors.join('\n\n') || output.trim()).slice(0, MAX_ERROR_CHARS) };
}

export interface GraphState { id: string; vars: Vars; initial: boolean }
export interface GraphStep { from: string; to: string; action: string }
export interface StateGraph { states: GraphState[]; steps: GraphStep[] }

const NODE = /^(-?\d+) \[label="((?:[^"\\]|\\.)*)"(.*)\];?$/;
const EDGE = /^(-?\d+) -> (-?\d+)(?: \[label="((?:[^"\\]|\\.)*)".*\])?;?$/;
const unescaped = (label: string) => label.replace(/\\(n|\\|")/g, (_, c: string) => (c === 'n' ? '\n' : c));

export function readGraph(dot: string): StateGraph {
  const states: GraphState[] = [];
  const steps: GraphStep[] = [];
  for (const raw of dot.split(/\r?\n/)) {
    const line = raw.trim();
    const node = NODE.exec(line);
    if (node?.[1]) { states.push({ id: node[1], vars: varsOf(unescaped(node[2] ?? '')), initial: /filled/.test(node[3] ?? '') }); continue; }
    const edge = EDGE.exec(line);
    if (edge?.[1] && edge[2]) steps.push({ from: edge[1], to: edge[2], action: unescaped(edge[3] ?? '') });
  }
  return { states, steps };
}
