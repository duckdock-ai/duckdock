import '../plugins/core/index.js';
import { byDock, byHuman, canTurnOff } from '../shapes/performers.shared.js';
import { openDatabase, type PipelineEdge, type Stage } from '../db.js';
import { MAX_LOOPS, PASS, START } from '../shapes/pipeline.shared.js';
import { END, stepType, stepTypes, type StepType } from '../flows/steps.js';
import { entryOf, flowProblems, moveBy, pastIdle, type Flow } from '../flows/route.js';
import { chainEdges } from '../flows/steps.js';
import { agentRoute } from '../flows/dispatcher.js';
import { SHIPPED_PIPELINES, type PipelineTemplate } from '../flows/shippedPipelines.js';
import { agentMaxLoops } from '../settings/config.js';
import { STEP } from '../shapes/steps.shared.js';
import { walkRuns } from './runWalk.js';
import { outcomesOf } from '../shapes/outcomes.shared.js';
import { BRANCH_STATE, JOIN_VERDICT, JOIN_WAITS, joinVerdict, type BranchEnd } from '../shapes/join.shared.js';

openDatabase();

const DEEP_STEPS = 3;
const MAX_STEPS = Number(process.argv[2]) || DEEP_STEPS;
const LOOP_LIMITS = [0, 1, 2];
const SHOWN = 3;
const RUN_WALK_EXTRA = 3;

const shapeOf = (t: StepType) => JSON.stringify([t.performer, t.readOnly === true, t.proves === true, t.needsProof === true, t.outcomes.map((o) => [o.id, o.rework === true])]);
const KINDS = [...new Map(stepTypes().map((t) => [shapeOf(t), t.id])).values()];
interface Kind { kind: string; settings?: Record<string, string> }
const JOIN_KINDS: Kind[] = stepTypes().filter((t) => t.joins).flatMap((t) => [{ kind: t.id }, { kind: t.id, settings: { returns: 'on' } }]);
const STAGE_KINDS: Kind[] = [...KINDS.filter((k) => !stepType(k)?.joins).map((kind) => ({ kind })), ...JOIN_KINDS];
const outcomeIds = (stage: Stage) => outcomesOf(stepType(stage.kind)?.outcomes, stage).map((o) => o.id);
const ids = (n: number) => Array.from({ length: n }, (_, i) => `s${i}`);

function* tuples<T>(options: T[], length: number): Generator<T[]> {
  if (length === 0) { yield []; return; }
  for (const rest of tuples(options, length - 1)) for (const o of options) yield [...rest, o];
}
function* flows(): Generator<Pick<Flow, 'stages' | 'edges'>> {
  for (let n = 1; n <= MAX_STEPS; n++) {
    const targets = [...ids(n), END];
    for (const kinds of tuples(STAGE_KINDS, n)) {
      const stages: Stage[] = kinds.map((k, i) => ({ id: `s${i}`, name: `${k.kind}${i}`, kind: k.kind, agent_id: '', ...(k.settings ? { settings: k.settings } : {}) }));
      const lines = stages.flatMap((s) => outcomeIds(s).map((on) => ({ from: s.id, on })));
      for (const to of tuples(targets, lines.length)) {
        const edges: PipelineEdge[] = [{ from: START, to: 's0', on: 'pass' }, ...lines.map((l, i) => ({ ...l, to: to[i] ?? END }))];
        yield { stages, edges };
      }
    }
  }
}

function* forkFlows(): Generator<Pick<Flow, 'stages' | 'edges'>> {
  const plain = [...new Map(STAGE_KINDS.filter((k) => !stepType(k.kind)?.joins).map((k) => [JSON.stringify([stepType(k.kind)?.performer, stepType(k.kind)?.outcomes.map((o) => [o.id, o.rework === true])]), k])).values()];
  const forking = [...new Map(plain.map((k) => [stepType(k.kind)?.performer, k])).values()];
  for (const f of forking) for (const [a, b] of tuples(plain, 2)) {
    if (!a || !b) continue;
    for (const j of JOIN_KINDS) {
      const stages: Stage[] = [{ id: 'f', name: 'fork', kind: f.kind, agent_id: '' }, { id: 'a', name: 'a', kind: a.kind, agent_id: '' }, { id: 'b', name: 'b', kind: b.kind, agent_id: '' }, { id: 'j', name: 'join', kind: j.kind, agent_id: '', ...(j.settings ? { settings: j.settings } : {}) }];
      const [fork, a1, b1, join] = stages;
      if (!fork || !a1 || !b1 || !join) continue;
      const [split, ...rest] = outcomeIds(fork);
      if (!split) continue;
      const fixed: PipelineEdge[] = [{ from: START, to: 'f', on: PASS }, { from: 'f', to: 'a', on: split }, { from: 'f', to: 'b', on: split }, ...rest.map((on) => ({ from: 'f', to: END, on }))];
      const free = [a1, b1, join].flatMap((s) => outcomeIds(s).map((on) => ({ from: s.id, on })));
      const choices = (from: string) => (from === 'j' ? [END, 'f'] : ['j', END, 'f']);
      const pick = (i: number, made: PipelineEdge[]): Generator<Pick<Flow, 'stages' | 'edges'>> => (function* walk() {
        const line = free[i];
        if (!line) { yield { stages, edges: [...fixed, ...made] }; return; }
        for (const to of choices(line.from)) yield* pick(i + 1, [...made, { ...line, to }]);
      })();
      yield* pick(0, []);
    }
  }
}

const isPerson = (stage: Stage) => byHuman(stepType(stage.kind));

function personOnEveryPath(flow: Flow, line: string, join: string, idle: (stage: Stage) => boolean): boolean {
  const seen = new Set<string>();
  const open = (id: string): boolean => {
    if (id === END || id === join) return true;
    const stage = flow.stages.find((s) => s.id === id);
    if (!stage || isPerson(stage) || seen.has(id)) return false;
    seen.add(id);
    return flow.edges.some((e) => e.from === id && open(idle(stage) && e.on !== PASS ? '' : e.to));
  };
  return !open(line);
}

function strands(flow: Flow, idle: (stage: Stage) => boolean): string | null {
  const first = entryOf(flow, null);
  if (!first) return 'no first step';
  const done = new Set<string>();
  const onPath = new Set<string>();
  const branch = (line: string, join: Stage): string | null => {
    const { next } = pastIdle(flow, line, idle);
    if (!next || next.id === join.id) return null;
    return isPerson(next) ? visitPerson(next, join.id) : visit(next, 0, join.id);
  };
  const visit = (stage: Stage, loops: number, stopAt: string): string | null => {
    const key = `${stage.id}:${loops}:${stopAt}`;
    if (onPath.has(key)) return `runs in a circle through ${stage.name} with no person in it`;
    if (done.has(key)) return null;
    onPath.add(key);
    for (const outcome of outcomeIds(stage)) {
      const move = moveBy(flow, stage, outcome, isPerson(stage) ? 0 : loops, idle);
      if (move.kind === 'stuck' && move.why !== 'loopsExhausted') return `${stage.name} on ${outcome}: ${move.why}`;
      if (move.kind === 'done' || move.kind === 'stuck') continue;
      if (move.kind === 'step' && move.next.id === stopAt) continue;
      const found = move.kind === 'fork'
        ? move.lines.map((line) => branch(line, move.join)).find(Boolean) ?? afterFork(move.lines, move.join, move.loops, stopAt)
        : isPerson(move.next) ? visitPerson(move.next, stopAt) : visit(move.next, move.loops, stopAt);
      if (found) return found;
    }
    onPath.delete(key);
    done.add(key);
    return null;
  };
  const afterFork = (lines: string[], join: Stage, loops: number, stopAt: string): string | null => {
    if (join.id === stopAt) return null;
    return lines.every((line) => personOnEveryPath(flow, line, join.id, idle)) ? visitPerson(join, stopAt) : visit(join, loops, stopAt);
  };
  const visitPerson = (stage: Stage, stopAt: string): string | null => {
    const key = `${stage.id}:person:${stopAt}`;
    if (done.has(key)) return null;
    done.add(key);
    const kept = new Set(onPath);
    onPath.clear();
    const found = visit(stage, 0, stopAt);
    for (const k of kept) onPath.add(k);
    return found;
  };
  return isPerson(first) ? visitPerson(first, END) : visit(first, 0, END);
}

const drawn = (flow: Pick<Flow, 'stages' | 'edges'>) => flow.edges.map((e) => `${e.from} -${e.on}-> ${e.to}`).join(', ') + ' | ' + flow.stages.map((s) => `${s.id}=${s.kind}`).join(' ');

const ENDS: BranchEnd[] = [{ state: BRANCH_STATE.arrived, returned: false }, { state: BRANCH_STATE.arrived, returned: true }, { state: BRANCH_STATE.skipped }, { state: BRANCH_STATE.failed }, { state: BRANCH_STATE.stopped }, { state: BRANCH_STATE.live }];
const MAX_BRANCHES = 3;
function joinBreaks(ends: BranchEnd[], wait: (typeof JOIN_WAITS)[number], returns: boolean): string | null {
  const verdict = joinVerdict(ends, { wait, returns });
  const live = ends.some((end) => end.state === BRANCH_STATE.live);
  const arrived = ends.filter((end) => end.state === BRANCH_STATE.arrived);
  if (!live && verdict === JOIN_VERDICT.wait) return 'waits with no branch alive';
  if (wait === 'all' && live && verdict !== JOIN_VERDICT.wait) return `decides ${verdict} while a branch is alive`;
  if (wait === 'first' && arrived.length && verdict === JOIN_VERDICT.wait) return 'waits after a branch arrived';
  if (verdict === JOIN_VERDICT.return && !(returns && arrived.some((end) => end.state === BRANCH_STATE.arrived && end.returned))) return 'returns the work no branch returned';
  return null;
}
let joins = 0;
const badJoins: string[] = [];
const RULES = JOIN_WAITS.flatMap((wait) => [false, true].map((returns) => ({ wait, returns })));
for (let n = 1; n <= MAX_BRANCHES; n++) {
  for (const ends of tuples(ENDS, n)) {
    for (const { wait, returns } of RULES) {
      joins++;
      const found = joinBreaks(ends, wait, returns);
      if (found) badJoins.push(`${found}: ${wait}${returns ? ', returns' : ''} ${JSON.stringify(ends)}`);
    }
  }
}
console.log(`prove: ${joins} ways the branches of a join can end, ${badJoins.length} of them join wrongly`);
for (const line of badJoins.slice(0, SHOWN)) console.error(`  ${line}`);
if (badJoins.length) process.exit(1);

const IDLE_KINDS = [null, ...KINDS.filter((k) => byDock(stepType(k)) && (stepType(k)?.idles === true || canTurnOff(stepType(k))))];
function proved(what: string, graphs: Iterable<Pick<Flow, 'stages' | 'edges'>>): void {
  let all = 0;
  let accepted = 0;
  const broken: string[] = [];
  for (const graph of graphs) {
    all++;
    if (flowProblems(graph).length) continue;
    accepted++;
    for (const max_loops of LOOP_LIMITS) {
      const found = IDLE_KINDS.map((idleKind) => ({ idleKind, found: strands({ ...graph, max_loops }, (s) => s.kind === idleKind) })).find((one) => one.found);
      if (found) { broken.push(`${found.found} (limit ${max_loops}, idle ${found.idleKind ?? 'none'}): ${drawn(graph)}`); break; }
    }
  }
  console.log(`prove: ${all} ${what}, ${accepted} pass the publish check, ${broken.length} of those can strand a task`);
  for (const line of broken.slice(0, SHOWN)) console.error(`  ${line}`);
  if (broken.length) process.exit(1);
}
proved(`flows of up to ${MAX_STEPS} steps`, flows());
proved('flows with a fork into two branches and a join', forkFlows());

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

const CONFLICT = 'conflict';
function templateBreaks(template: PipelineTemplate): string[] {
  const stages: Stage[] = template.steps.map((one) => ({ id: one.id, name: one.id, kind: one.kind, agent_id: '', ...(one.settings ? { settings: one.settings } : {}), ...(one.limits ? { limits: one.limits } : {}) }));
  const flow: Flow = { stages, edges: template.lines.map((one) => ({ ...one })), max_loops: agentMaxLoops() };
  const problems = flowProblems(flow).map((problem) => `${template.key}: ${problem.kind}`);
  const found = strands(flow, () => false);
  const toPerson = stages.filter((stage) => outcomeIds(stage).includes(CONFLICT)).flatMap((stage) => {
    const move = moveBy(flow, stage, CONFLICT, 0, () => false);
    return move.kind === 'step' && !isPerson(move.next) ? [] : [`${template.key}: a conflict at ${stage.id} reaches a person before an agent`];
  });
  return [...problems, ...(found ? [`${template.key}: ${found}`] : []), ...toPerson];
}
const templateBroken = SHIPPED_PIPELINES.flatMap(templateBreaks);
console.log(`prove: ${SHIPPED_PIPELINES.length} shipped pipeline templates, ${templateBroken.length} of them fail the publish check, strand a task or hand a conflict to a person`);
for (const line of templateBroken.slice(0, SHOWN)) console.error(`  ${line}`);
if (templateBroken.length) process.exit(1);

const WALK_ACTS = MAX_STEPS + RUN_WALK_EXTRA;
const walked = walkRuns(WALK_ACTS);
console.log(`prove: ${walked.walks} orders of up to ${WALK_ACTS} claims, results, run ends and person moves on one task, ${walked.broken.length} let two runs hold it or a late result move it`);
for (const line of walked.broken.slice(0, SHOWN)) console.error(`  ${line}`);
if (walked.broken.length) process.exit(1);
