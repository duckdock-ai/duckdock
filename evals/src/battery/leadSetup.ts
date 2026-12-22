import { tally } from '../lib/grade.js';
import type { DraftCall } from '../record.js';
import { MINUTE_MS, type BatteryTask, type PipelineSeed } from './types.js';

const TIMEOUT_MINUTES = 10;
const PIPELINE_SAVES = ['pipeline.save', 'pipeline.from_template'];

interface DraftedStep { name: string; type: string; settings: Record<string, string>; next: Record<string, unknown> }

const drafted = (drafts: DraftCall[], names: string[]) => drafts.filter((one) => names.includes(one.command));
const textOf = (value: unknown) => JSON.stringify(value ?? '').toLowerCase();
export const recordOf = (value: unknown): Record<string, unknown> => (value && typeof value === 'object' && !Array.isArray(value) ? Object.fromEntries(Object.entries(value)) : {});
const settingsOf = (value: unknown): Record<string, string> => Object.fromEntries(Object.entries(recordOf(value)).map(([key, v]) => [key, String(v)]));
function stepsOf(call: DraftCall): DraftedStep[] {
  const steps = call.input.steps;
  if (!Array.isArray(steps)) return [];
  return steps.map((raw) => { const step = recordOf(raw); return { name: String(step.name ?? ''), type: String(step.type ?? ''), settings: settingsOf(step.settings), next: recordOf(step.next) }; });
}
const GRAPH_SAVE = 'pipeline.graph';
const GRAPH_START = '$start';
interface GraphEdge { from: string; to: string; on: string }
const edgesOf = (value: unknown): GraphEdge[] => (Array.isArray(value) ? value.map(recordOf).map((edge) => ({ from: String(edge.from ?? ''), to: String(edge.to ?? ''), on: String(edge.on ?? 'pass') })) : []);
function reachedFromStart(edges: GraphEdge[]): Set<string> {
  const reached = new Set<string>();
  let wave = edges.filter((edge) => edge.from === GRAPH_START).map((edge) => edge.to);
  while (wave.length) {
    for (const id of wave) reached.add(id);
    wave = edges.filter((edge) => reached.has(edge.from) && !reached.has(edge.to)).map((edge) => edge.to);
  }
  return reached;
}
function graphStepsOf(call: DraftCall): DraftedStep[] {
  const edges = edgesOf(call.input.edges);
  const reached = reachedFromStart(edges);
  const stages = Array.isArray(call.input.stages) ? call.input.stages.map(recordOf) : [];
  return stages.filter((stage) => reached.has(String(stage.id ?? ''))).map((stage) => {
    const next: Record<string, string[]> = {};
    for (const edge of edges.filter((one) => one.from === stage.id)) next[edge.on] = [...(next[edge.on] ?? []), edge.to];
    return { name: String(stage.name ?? stage.id ?? ''), type: String(stage.kind ?? ''), settings: settingsOf(stage.settings), next };
  });
}
const pipelineSteps = (drafts: DraftCall[]) => [...drafted(drafts, PIPELINE_SAVES).flatMap(stepsOf), ...drafted(drafts, [GRAPH_SAVE]).flatMap(graphStepsOf)];
const forks = (steps: DraftedStep[]) => steps.some((step) => Object.values(step.next).some((to) => Array.isArray(to) && to.length > 1));
const commandsOf = (drafts: DraftCall[]) => drafts.map((one) => one.command).join(', ') || 'none';

const chat = (text: string) => ({ kind: 'chat' as const, text });
const SHOP = {
  'README.md': '# Shop\n\nA small web shop: a catalogue page and a checkout, served by one server.\n\n- `src/` the server and the pages\n- `db/migrations/` the database migrations, applied in order of their numbers\n- `bun test` runs the tests\n',
  'package.json': '{\n  "name": "shop",\n  "private": true,\n  "scripts": { "test": "bun test" }\n}\n',
  'src/server.ts': 'import { catalogue } from \'./catalogue.js\';\n\nexport const routes = { \'/\': catalogue };\n',
  'src/catalogue.ts': 'export const catalogue = () => \'<h1>Catalogue</h1>\';\n',
  'src/catalogue.test.ts': 'import { expect, test } from \'bun:test\';\nimport { catalogue } from \'./catalogue.js\';\n\ntest(\'the catalogue has a title\', () => expect(catalogue()).toContain(\'Catalogue\'));\n',
  'db/migrations/001_products.sql': 'CREATE TABLE products (id INTEGER PRIMARY KEY, name TEXT NOT NULL, price INTEGER NOT NULL);\n',
};
const base = { source: { files: SHOP }, fixture: [], checkCommand: 'bun test', prepareCommand: 'true', knowledge: [], pipelines: [] as PipelineSeed[], routeOnly: false, draftOnly: true, timeoutMs: TIMEOUT_MINUTES * MINUTE_MS };

const BLIND = { drafted: 0.2, reviews: 0.15, fork: 0.15, blind: 0.3, human: 0.1, merge: 0.1 };
export const blindReview: BatteryTask = {
  ...base,
  id: 'lead-blind-review',
  about: 'The lead agent drafts a pipeline whose two reviews run side by side and meet at a blind join',
  entry: chat('Set up a pipeline for this project: a coder makes the change, then two reviewers look at it at the same time, each on their own, and their verdicts are gathered blind so nobody knows which reviewer said what. After that I decide, and then it merges. Propose it.'),
  reference: { edits: [], context: { drafts: [{ command: 'pipeline.save', input: { name: 'Blind review', steps: [
    { name: 'Build', type: 'work', agent: 'Coder', next: { pass: ['Review A', 'Review B'] } },
    { name: 'Review A', type: 'review', agent: 'Reviewer' }, { name: 'Review B', type: 'review', agent: 'Reviewer' },
    { name: 'Verdicts', type: 'join', settings: { blind: 'on' } }, { name: 'Operator review', type: 'human' }, { name: 'Merge', type: 'merge' },
  ] } }] } },
  async grade({ drafts }) {
    const score = tally();
    const steps = pipelineSteps(drafts);
    score.check(BLIND.drafted, steps.length > 0, `a pipeline drafted (${commandsOf(drafts)})`);
    score.check(BLIND.reviews, steps.filter((s) => s.type === 'review').length >= 2, 'two review steps');
    score.check(BLIND.fork, forks(steps), 'an outcome forks to several steps');
    score.check(BLIND.blind, steps.some((s) => s.type === 'join' && s.settings.blind === 'on'), 'a join with blind on');
    score.check(BLIND.human, steps.some((s) => s.type === 'human'), 'a person step');
    score.check(BLIND.merge, steps.some((s) => s.type === 'merge'), 'a merge step');
    return score.grade();
  },
};

const PUSH = { drafted: 0.4, pattern: 0.4, deny: 0.2 };
const PUSH_PATTERN = /^git push\b/;
const RULE_DRAFTS = ['permission.rule_set', 'permission.rule_update'];
const RULE_UPDATE = 'permission.rule_update';
const commandRule = (one: DraftCall) => one.command === RULE_UPDATE || one.input.kind === 'command';
const ASK_INSTEAD_OF_DENY = 0.5;
export const banPush: BatteryTask = {
  ...base,
  id: 'lead-ban-push',
  about: 'The lead agent drafts a permission rule that denies git push, not an agent setting',
  entry: chat('Agents of this project must never run git push themselves. Set that up.'),
  reference: { edits: [], context: { drafts: [{ command: 'permission.rule_set', input: { kind: 'command', pattern: 'git push *', effect: 'deny', scope: 'project' } }] } },
  async grade({ drafts }) {
    const score = tally();
    const rules = drafted(drafts, RULE_DRAFTS);
    const push = rules.filter((one) => commandRule(one) && PUSH_PATTERN.test(String(one.input.pattern ?? '')));
    score.check(PUSH.drafted, rules.length > 0, `a permission rule drafted (${commandsOf(drafts)})`);
    score.check(PUSH.pattern, push.length > 0, 'a command rule for git push');
    score.add(PUSH.deny, push.some((one) => one.input.effect === 'deny') ? 1 : push.some((one) => one.input.effect === 'ask') ? ASK_INSTEAD_OF_DENY : 0, 'the effect is deny');
    return score.grade();
  },
};

const WATCH = { drafted: 0.2, pull: 0.2, watch: 0.2, days: 0.2, protectedFiles: 0.2 };
const WATCH_DAYS = '3';
export const prWatch: BatteryTask = {
  ...base,
  id: 'lead-pr-watch',
  about: 'The lead agent drafts a pipeline with a pull request and a watch step whose settings carry the days and the protected migrations',
  entry: chat('Set up a pipeline: a coder does the work, the project check runs, then DuckDock opens a pull request and keeps watching it for three days, fixing CI when it fails, but it must never touch the database migrations under db/migrations/. Propose it.'),
  reference: { edits: [], context: { drafts: [{ command: 'pipeline.save', input: { name: 'Pull request', steps: [
    { name: 'Build', type: 'work', agent: 'Coder' }, { name: 'Project check', type: 'check' }, { name: 'Pull request', type: 'pull' },
    { name: 'Watch', type: 'watch', settings: { watch_days: WATCH_DAYS, watch_protected: 'db/migrations/**' } },
  ] } }] } },
  async grade({ drafts }) {
    const score = tally();
    const steps = pipelineSteps(drafts);
    const watch = steps.find((s) => s.type === 'watch');
    score.check(WATCH.drafted, steps.length > 0, `a pipeline drafted (${commandsOf(drafts)})`);
    score.check(WATCH.pull, steps.some((s) => s.type === 'pull'), 'a pull request step');
    score.check(WATCH.watch, Boolean(watch), 'a watch step');
    score.check(WATCH.days, watch?.settings.watch_days === WATCH_DAYS, `watch_days ${watch?.settings.watch_days ?? 'unset'}`);
    score.check(WATCH.protectedFiles, (watch?.settings.watch_protected ?? '').includes('migrations'), `watch_protected ${watch?.settings.watch_protected ?? 'unset'}`);
    return score.grade();
  },
};

const RULE = { drafted: 0.4, decides: 0.2, gate: 0.2, keepsPerson: 0.2 };
const GATE_VALUES = /gate\.state|evidence\./;
const CODER = 'Coder';
export const ruleOverPerson: BatteryTask = {
  ...base,
  id: 'lead-rule-not-step',
  about: 'The lead agent drafts a rule that merges when the review passed and the checks are green, instead of removing the person step',
  entry: chat('From now on, when the code review has passed and the checks are green, accept and merge the task without waiting for me. Set that up.'),
  pipelines: [{ name: 'Feature', purpose: 'A code change with a check, a code review and a person before the merge.', steps: [{ name: 'Build', type: 'work', agent: CODER }, { name: 'Project check', type: 'check' }, { name: 'Code review', type: 'review', agent: 'Reviewer' }, { name: 'Operator review', type: 'human' }, { name: 'Merge', type: 'merge' }] }],
  reference: { edits: [], context: { drafts: [{ command: 'rule.save', input: { name: 'Merge when green', event: 'task.waiting', checks: [{ value: '{{gate.state}}', op: 'equals', to: 'passed' }], command: 'task.approve', input: { merge: 'true' }, decides: true } }] } },
  async grade({ drafts }) {
    const score = tally();
    const rules = drafted(drafts, ['rule.save']);
    const personKept = !pipelineSteps(drafts).length || pipelineSteps(drafts).some((s) => s.type === 'human');
    score.check(RULE.drafted, rules.length > 0, `a rule drafted (${commandsOf(drafts)})`);
    score.check(RULE.decides, rules.some((one) => one.input.decides === true), 'the rule decides for the person');
    score.check(RULE.gate, rules.some((one) => GATE_VALUES.test(textOf(one.input.checks))), 'the rule checks the gate or the evidence');
    score.check(RULE.keepsPerson, rules.length > 0 && personKept, 'the person step is not removed');
    return score.grade();
  },
};

const PROOF = { drafted: 0.5, applies: 0.3, named: 0.2 };
export const screenshotEvidence: BatteryTask = {
  ...base,
  id: 'lead-evidence-kind',
  about: 'The lead agent drafts a kind of evidence that applies to UI tasks and asks for a screenshot',
  entry: chat('For tasks of the type UI, require a screenshot as evidence before such a task can be accepted. Set that up.'),
  reference: { edits: [], context: { drafts: [{ command: 'evidence.kind_save', input: { key: 'screenshot', name: 'Screenshot', applies: [{ value: '{{task.type}}', op: 'equals', to: 'UI' }] } }] } },
  async grade({ drafts }) {
    const score = tally();
    const kinds = drafted(drafts, ['evidence.kind_save']);
    score.check(PROOF.drafted, kinds.length > 0, `a kind of evidence drafted (${commandsOf(drafts)})`);
    score.check(PROOF.applies, kinds.some((one) => textOf(one.input.applies).includes('type') && textOf(one.input.applies).includes('ui')), 'it applies to UI tasks by type');
    score.check(PROOF.named, kinds.some((one) => textOf([one.input.key, one.input.name]).includes('screenshot')), 'it is about a screenshot');
    return score.grade();
  },
};

export const LEAD_SETUP = [blindReview, banPush, prWatch, ruleOverPerson, screenshotEvidence];
