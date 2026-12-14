import '../plugins/core/index.js';
import { holds, ends, RESULT } from '../shapes/stepResult.shared.js';
import { byDock, byHuman, canTurnOff } from '../shapes/performers.shared.js';
import type { PipelineEdge, Stage } from '../db.js';
import { START } from '../shapes/pipeline.shared.js';
import { END, stepType, stepTypes, type StepType } from '../flows/steps.js';
import { entryOf, flowProblems, moveBy, type Flow } from '../flows/route.js';
import { joinOf, memberFailed, memberStopped, JOINED, MEMBER, type Arrived, type MemberEnd } from '../flows/group.js';
import { MAX_MEMBERS, PASS, chainEdges } from '../flows/steps.js';
import { agentRoute } from '../flows/dispatcher.js';
import { agentMaxLoops } from '../settings/config.js';
import { STEP } from '../shapes/steps.shared.js';
import { MAX_LOOPS } from '../shapes/pipeline.shared.js';
import { walkRuns } from './runWalk.js';

const DEEP_STEPS = 3;
const MAX_STEPS = Number(process.argv[2]) || DEEP_STEPS;
const LOOP_LIMITS = [0, 1, 2];
const SHOWN = 3;
const RUN_WALK_EXTRA = 3;

const shapeOf = (t: StepType) => JSON.stringify([t.performer, t.readOnly === true, t.proves === true, t.needsProof === true, t.outcomes.map((o) => [o.id, o.rework === true])]);
const KINDS = [...new Map(stepTypes().map((t) => [shapeOf(t), t.id])).values()];
const ids = (n: number) => Array.from({ length: n }, (_, i) => `s${i}`);

function* tuples<T>(options: T[], length: number): Generator<T[]> {
  if (length === 0) { yield []; return; }
  for (const rest of tuples(options, length - 1)) for (const o of options) yield [...rest, o];
}
function* flows(): Generator<Pick<Flow, 'stages' | 'edges'>> {
  for (let n = 1; n <= MAX_STEPS; n++) {
    const targets = [...ids(n), END];
    for (const kinds of tuples(KINDS, n)) {
      const stages: Stage[] = kinds.map((kind, i) => ({ id: `s${i}`, name: `${kind}${i}`, kind, agent_id: '' }));
      const lines = stages.flatMap((s) => (stepType(s.kind)?.outcomes ?? []).map((o) => ({ from: s.id, on: o.id })));
      for (const to of tuples(targets, lines.length)) {
        const edges: PipelineEdge[] = [{ from: START, to: 's0', on: 'pass' }, ...lines.map((l, i) => ({ ...l, to: to[i] ?? END }))];
        yield { stages, edges };
      }
    }
  }
}

const isPerson = (stage: Stage) => byHuman(stepType(stage.kind));

function strands(flow: Flow, idle: (stage: Stage) => boolean): string | null {
  const first = entryOf(flow, null);
  if (!first) return 'no first step';
  const done = new Set<string>();
  const onPath = new Set<string>();
  const visit = (stage: Stage, loops: number): string | null => {
    const key = `${stage.id}:${loops}`;
    if (onPath.has(key)) return `runs in a circle through ${stage.name} with no person in it`;
    if (done.has(key)) return null;
    onPath.add(key);
    for (const outcome of stepType(stage.kind)?.outcomes ?? []) {
      const move = moveBy(flow, stage, outcome.id, isPerson(stage) ? 0 : loops, idle);
      if (move.kind === 'stuck' && move.why !== 'loopsExhausted') return `${stage.name} on ${outcome.id}: ${move.why}`;
      if (move.kind !== 'step') continue;
      const found = isPerson(move.next) ? visitPerson(move.next) : visit(move.next, move.loops);
      if (found) return found;
    }
    onPath.delete(key);
    done.add(key);
    return null;
  };
  const visitPerson = (stage: Stage): string | null => {
    const key = `${stage.id}:person`;
    if (done.has(key)) return null;
    done.add(key);
    const kept = new Set(onPath);
    onPath.clear();
    const found = visit(stage, 0);
    for (const k of kept) onPath.add(k);
    return found;
  };
  return isPerson(first) ? visitPerson(first) : visit(first, 0);
}

const drawn = (flow: Pick<Flow, 'stages' | 'edges'>) => flow.edges.map((e) => `${e.from} -${e.on}-> ${e.to}`).join(', ') + ' | ' + flow.stages.map((s) => `${s.id}=${s.kind}`).join(' ');

function memberEnds(kind: string): MemberEnd[] {
  return [memberStopped(), memberFailed('broke'), holds('asks'), ...(stepType(kind)?.outcomes ?? []).map((o) => ends(o.id, { input: `${kind} ${o.id}` }))];
}
const endedOf = (arrived: Arrived[]) => arrived.flatMap((a) => (a.end.kind === RESULT.ends ? [{ stage: a.stage, end: a.end }] : []));
function joinBreaks(arrived: Arrived[]): string | null {
  const joined = joinOf(arrived);
  const has = (kind: MemberEnd['kind']) => arrived.some((a) => a.end.kind === kind);
  const ended = endedOf(arrived);
  const allPassed = ended.length === arrived.length && ended.every(({ end }) => end.outcome === PASS);
  const expected = has(MEMBER.stopped) ? JOINED.stopped : has(MEMBER.failed) ? JOINED.failed : has(RESULT.holds) ? JOINED.held : allPassed ? JOINED.passed : JOINED.rework;
  if (joined.kind !== expected) return `joins as ${joined.kind}, must be ${expected}`;
  if (joined.kind !== JOINED.rework) return null;
  const missing = ended.find(({ end }) => end.outcome !== PASS && !joined.remarks.includes(end.input ?? ''));
  return missing ? `the remarks of ${missing.stage.name} are lost` : null;
}
const TOGETHER = stepTypes().filter((t) => t.together).map((t) => t.id);
let joins = 0;
const badJoins: string[] = [];
for (let n = 1; n <= Math.min(MAX_STEPS + 1, MAX_MEMBERS); n++) {
  for (const kinds of tuples(TOGETHER, n)) {
    const stages: Stage[] = kinds.map((kind, i) => ({ id: `m${i}`, name: `${kind}${i}`, kind, agent_id: '' }));
    const choose = (i: number, picked: Arrived[]): void => {
      const stage = stages[i];
      if (!stage) { joins++; const found = joinBreaks(picked); if (found) badJoins.push(`${found}: ${picked.map((a) => `${a.stage.name}=${JSON.stringify(a.end)}`).join(', ')}`); return; }
      for (const end of memberEnds(stage.kind)) choose(i + 1, [...picked, { stage, end }]);
    };
    choose(0, []);
  }
}
console.log(`prove: ${joins} ways a group of steps can end, ${badJoins.length} of them join wrongly`);
for (const line of badJoins.slice(0, SHOWN)) console.error(`  ${line}`);
if (badJoins.length) process.exit(1);

let all = 0;
let accepted = 0;
const broken: string[] = [];
for (const graph of flows()) {
  all++;
  if (flowProblems(graph).length) continue;
  accepted++;
  for (const max_loops of LOOP_LIMITS) {
    for (const idleKind of [null, ...KINDS.filter((k) => byDock(stepType(k)) && (stepType(k)?.idles === true || canTurnOff(stepType(k))))]) {
      const found = strands({ ...graph, max_loops }, (s) => s.kind === idleKind);
      if (found) { broken.push(`${found} (limit ${max_loops}, idle ${idleKind ?? 'none'}): ${drawn(graph)}`); break; }
    }
    if (broken.length && broken.at(-1)?.endsWith(drawn(graph))) break;
  }
}
console.log(`prove: ${all} flows of up to ${MAX_STEPS} steps, ${accepted} pass the publish check, ${broken.length} of those can strand a task`);
for (const line of broken.slice(0, SHOWN)) console.error(`  ${line}`);
if (broken.length) process.exit(1);

const AGENTS = [{ id: 'writer', name: 'Writer', read_only: 0 }, { id: 'reader', name: 'Reader', read_only: 1 }];
const DELIVERIES = [undefined, stepType(STEP.pull)];
const LIMITS = Array.from({ length: MAX_LOOPS + 1 }, (_, n) => n);
const agentBroken: string[] = [];
let agentRoutes = 0;
function agentRouteBreaks(agent: (typeof AGENTS)[number], route: { answers: boolean; delivery: StepType | undefined }, max_loops: number): string[] {
  const stages = agentRoute(agent, route);
  const flow: Flow = { stages, edges: chainEdges(stages), max_loops };
  const found = strands(flow, () => false);
  const back = stages.filter((stage) => !isPerson(stage)).flatMap((stage) => (stepType(stage.kind)?.outcomes ?? []).filter((o) => o.rework === true || o.to === 'author').map((outcome) => ({ stage, outcome, move: moveBy(flow, stage, outcome.id, 0, () => false) })));
  const unsent = max_loops > 0 ? back.filter(({ move }) => move.kind !== 'step' || isPerson(move.next)) : [];
  return [...(found ? [`${found}: ${agent.name}, limit ${max_loops}`] : []), ...unsent.map(({ stage, outcome, move }) => `${stage.name} on ${outcome.id} does not go back to ${agent.name} with limit ${max_loops}: ${move.kind}`)];
}
const ROUTES = AGENTS.flatMap((agent) => [false, true].flatMap((answers) => DELIVERIES.map((delivery) => ({ agent, route: { answers, delivery } }))));
for (const { agent, route } of ROUTES) for (const max_loops of [agentMaxLoops(), ...LIMITS]) {
  agentRoutes++;
  agentBroken.push(...agentRouteBreaks(agent, route, max_loops));
}
if (agentMaxLoops() < 1) agentBroken.push(`a task with one agent gets no rounds of rework by default (${agentMaxLoops()})`);
console.log(`prove: ${agentRoutes} routes of a task with one agent, ${agentBroken.length} of them strand a task or never send the work back`);
for (const line of agentBroken.slice(0, SHOWN)) console.error(`  ${line}`);
if (agentBroken.length) process.exit(1);

const WALK_ACTS = MAX_STEPS + RUN_WALK_EXTRA;
const walked = walkRuns(WALK_ACTS);
console.log(`prove: ${walked.walks} orders of up to ${WALK_ACTS} claims, results, run ends and person moves on one task, ${walked.broken.length} let two runs hold it or a late result move it`);
for (const line of walked.broken.slice(0, SHOWN)) console.error(`  ${line}`);
if (walked.broken.length) process.exit(1);
