import { existsSync, readFileSync } from 'node:fs';
import { join } from 'node:path';
import { driftOf, findModels, readModel, rulesIn, withoutRules, type Dropped, type Drift, type Manifest, type Model } from './manifest.js';
import { graphOfTraces, statechart } from './statechart.js';
import type { Statechart } from '../shapes/statechart.shared.js';
import { CHECKER, runChecker, type Tool } from './tool.js';
import { INITIAL, type Broken, type StateGraph, type TraceStep } from './tlcOutput.js';

export interface ModelRun { path: string; title: string; passed: boolean; command: string; output: string; chart: Statechart | null }
export const NEEDS_TOOL = 'needsTool';
type Needs = typeof NEEDS_TOOL;

const MAX_BUGS = 12;
const DEADLOCK = 'Deadlock';
const DEADLOCK_SENTENCE = 'The system never reaches a state from which nothing more can happen.';
const WHY: Record<Drift['why'], string> = {
  missing: 'the file is gone',
  unconfirmed: 'nobody has confirmed that the model describes this file',
  changed: 'the file changed after the model was last confirmed against it',
};

const sentenceOf = (manifest: Manifest, broken: Broken) => manifest.rules[broken.rule || DEADLOCK] ?? (broken.kind === 'deadlock' ? DEADLOCK_SENTENCE : broken.rule || 'A property over time does not hold.');

function changed(step: TraceStep, before: TraceStep | undefined): string {
  if (!before) return Object.entries(step.vars).map(([name, value]) => `${name} = ${value}`).join(', ');
  const moved = Object.entries(step.vars).filter(([name, value]) => before.vars[name] !== value);
  return moved.length ? moved.map(([name, value]) => `${name} = ${value}`).join(', ') : 'nothing changes';
}

function brokenText(manifest: Manifest, broken: Broken): string {
  const name = broken.rule || (broken.kind === 'deadlock' ? DEADLOCK : 'a property over time');
  const lines = broken.trace.map((step, i) => `${step.n}. ${step.action === INITIAL ? 'start' : `${manifest.steps[step.action] ?? step.action} (${step.action})`}: ${changed(step, broken.trace[i - 1])}`);
  return [
    `Rule broken: ${name} — ${sentenceOf(manifest, broken)}`,
    `The shortest path to it, ${broken.trace.length} states:`,
    ...lines,
    ...(broken.backTo ? [`Then the system goes back to state ${broken.backTo} and can go round for ever.`] : []),
    ...(broken.stutters ? ['Then nothing more happens although something still has to.'] : []),
    'Replay this path against the real code, one step per line. If a step cannot happen in the code, the model is wrong: fix the model and say what was wrong. If every step can happen, it is a bug in the code. Never weaken the rule to make it pass.',
  ].join('\n');
}

function passedText(manifest: Manifest, verdict: { distinct: number }, rules: string[], drawn: boolean): string {
  return [
    `${rules.length} rules hold over ${verdict.distinct} distinct states of the model, within the bounds its config sets:`,
    ...rules.map((rule) => `- ${rule}: ${manifest.rules[rule] ?? ''}`),
    `The model describes: ${manifest.covers.join(', ')}.`,
    ...(drawn ? [] : ['No chart was drawn: a region has too many states; name them more coarsely in "view".']),
  ].join('\n');
}

export const driftText = (drift: Drift[]): string => ['The model may no longer describe the code:', ...drift.map((d) => `- ${d.file}: ${WHY[d.why]}`), 'Read each of these files, bring the model in line with them, then confirm with model_confirm. A pass on a model that describes old code proves nothing.'].join('\n');
export function faults(root: string, model: Model): string[] {
  const { manifest, dir } = model;
  const out: string[] = [];
  for (const name of [manifest.spec, manifest.config]) if (!existsSync(join(dir, name))) out.push(`There is no file ${name} beside ${model.path}.`);
  if (out.length) return out;
  const checked = rulesIn(readFileSync(join(dir, manifest.config), 'utf8'));
  if (!checked.length) out.push(`${manifest.config} checks no rule: name at least one INVARIANT or PROPERTY.`);
  for (const rule of checked) if (!manifest.rules[rule]) out.push(`Rule ${rule} is checked but "rules" has no plain sentence for it.`);
  for (const rule of Object.keys(manifest.rules)) if (rule !== DEADLOCK && !checked.includes(rule)) out.push(`"rules" describes ${rule}, but ${manifest.config} does not check it.`);
  const drift = driftOf(root, manifest);
  if (drift.length) out.push(driftText(drift));
  return out;
}

const droppedBy = (found: Broken[]): Dropped => ({
  rules: found.map((b) => b.rule).filter(Boolean),
  properties: found.some((b) => b.kind === 'property' && !b.rule),
  deadlock: found.some((b) => b.kind === 'deadlock'),
});

interface Explored { broken: Broken[]; graph: StateGraph | null; distinct: number; error: string; command: string }
async function explore(model: Model, tool: Extract<Tool, { ready: true }>, timeoutMs: number): Promise<Explored> {
  const { manifest, dir } = model;
  const written = readFileSync(join(dir, manifest.config), 'utf8');
  const at = { dir, spec: manifest.spec, config: manifest.config };
  const broken: Broken[] = [];
  let run = await runChecker(tool, at, timeoutMs);
  const { command } = run;
  while (run.verdict.kind === 'broken' && broken.length < MAX_BUGS) {
    broken.push(run.verdict.broken);
    const rest = withoutRules(written, droppedBy(broken));
    if (broken.length > 1 && rest === withoutRules(written, droppedBy(broken.slice(0, -1)))) break;
    run = await runChecker(tool, { ...at, configText: rest }, timeoutMs);
  }
  const { verdict } = run;
  if (verdict.kind === 'error') return { broken, graph: null, distinct: 0, error: broken.length ? '' : verdict.text, command };
  return { broken, graph: verdict.kind === 'passed' ? run.graph : null, distinct: verdict.distinct, error: '', command };
}

export async function checkModel(root: string, path: string, tool: Tool, timeoutMs: number): Promise<ModelRun | Needs> {
  const model = readModel(root, path);
  if ('fault' in model) return { path, title: path, passed: false, command: `${CHECKER.name} ${path}`, output: model.fault, chart: null };
  const { manifest } = model;
  const base = { path, title: manifest.title };
  const wrong = faults(root, model);
  if (wrong.length) return { ...base, passed: false, command: `${CHECKER.name} ${manifest.spec} (${manifest.config})`, output: wrong.join('\n'), chart: null };
  if (!tool.ready) return NEEDS_TOOL;
  const found = await explore(model, tool, timeoutMs);
  if (found.error) return { ...base, passed: false, command: found.command, output: found.error, chart: null };
  const chart = statechart(manifest, { graph: found.graph ?? graphOfTraces(found.broken), whole: found.graph !== null, distinct: found.distinct, broken: found.broken, sentence: (broken) => sentenceOf(manifest, broken) });
  if (found.broken.length) return { ...base, passed: false, command: found.command, output: found.broken.map((broken) => brokenText(manifest, broken)).join('\n\n'), chart };
  const rules = rulesIn(readFileSync(join(model.dir, manifest.config), 'utf8'));
  return { ...base, passed: true, command: found.command, output: passedText(manifest, { distinct: found.distinct }, rules, chart !== null), chart };
}

export async function checkModels(root: string, folder: string, tool: Tool, timeoutMs: number): Promise<{ runs: ModelRun[]; needsTool: boolean }> {
  const runs: ModelRun[] = [];
  let needsTool = false;
  for (const path of findModels(root, folder)) {
    const run = await checkModel(root, path, tool, timeoutMs);
    if (run === NEEDS_TOOL) needsTool = true; else runs.push(run);
  }
  return { runs, needsTool };
}
