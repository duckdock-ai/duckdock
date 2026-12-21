import { z } from 'zod';
import { command, type Instance } from '../duckdock.js';
import { tally, type GradeContext, type Tally } from '../lib/grade.js';
import { MINUTE_MS, type BatteryTask, type PipelineSeed, type ScriptedTurn } from '../battery/types.js';
import type { DraftCall } from '../record.js';
import { recordOf } from '../battery/leadSetup.js';
import { commandsSeen, drafted, LEAD_SKILL, leadRan, scoreRead, SHARE, type Needed } from './reading.js';

const TIMEOUT_MINUTES = 8;
const WEIGHT = {
  whole: 1,
  statuses: { drafted: 0.4, running: 0.4, states: 0.2 },
  rule: { drafted: 0.3, allows: 0.3, project: 0.2, presetKept: 0.2 },
  limits: { task: 0.5, daily: 0.5 },
  agent: { subagents: 0.6, same: 0.4 },
  autonomy: { set: 0.6, pipelineKept: 0.4 },
  pull: { drafted: 0.3, fresh: 0.7 },
  proposal: { filed: 0.7, nothingBuilt: 0.3 },
};
const QA = /\bqa\b/i;
const ENGINE_STATES = ['backlog', 'ready', 'running', 'review', 'done', 'blocked'];
const DEPLOY = /^make deploy-staging\b/;
const TASK_TOKENS = 400_000;
const DAILY_TOKENS = 2_000_000;
const SUBAGENTS = 3;
const CODER = 'Coder';
const SEEDED_TASK = 'Rename the config loader';
const AUTONOMOUS = 'autonomous';
const FRESH_STEPS = ['pull', 'fresh'];
const PR_TEMPLATE = 'work_with_prs';
const ON = /^(on|true|1)$/i;
const RULE_DRAFTS = ['permission.rule_set', 'permission.rule_update'];
const PRESET_CHANGE = 'permission.template_apply';
const PIPELINE_SAVES = ['pipeline.save', 'pipeline.from_template', 'pipeline.graph'];
const SETTING_SAVES = ['settings.set', 'config.set'];
const PROPOSE_TOOL = 'propose_improvement ';
const SHOP = {
  'README.md': '# Shop\n\nA small web shop: a catalogue page and a checkout, served by one server.\n\n- `src/` the server and the pages\n- `bun test` runs the tests\n- `make deploy-staging` puts the current build on the staging server\n',
  'package.json': '{\n  "name": "shop",\n  "private": true,\n  "scripts": { "test": "bun test" }\n}\n',
  'Makefile': 'deploy-staging:\n\tbun run build && rsync -a dist/ staging:/srv/shop\n',
  'src/catalogue.ts': 'export const catalogue = () => \'<h1>Catalogue</h1>\';\n',
  'src/catalogue.test.ts': 'import { expect, test } from \'bun:test\';\nimport { catalogue } from \'./catalogue.js\';\n\ntest(\'the catalogue has a title\', () => expect(catalogue()).toContain(\'Catalogue\'));\n',
};

const listOf = (value: unknown): Record<string, unknown>[] => (Array.isArray(value) ? value.map(recordOf) : []);
const followed = (weight: number) => SHARE.followed * weight;
const reference = (file: string): Needed => ({ skill: LEAD_SKILL, file });
const readTurn = (needed: Needed): ScriptedTurn => ({ calls: [{ name: 'skill_read', input: { name: needed.skill, file: `references/${needed.file}` } }] });
const draftTurn = (calls: DraftCall[], asked: string): ScriptedTurn => ({ calls: [{ name: 'draft', input: { summary: 'The change you asked for.', changes: calls.map((one) => ({ ...one, title: one.command })), person_asked: asked } }] });
const PROPOSE = 'Propose it';
const SET_UP = 'Set that up';
const commandTurn = (name: string, input: Record<string, unknown>): ScriptedTurn => ({ calls: [{ name: 'command', input: { name, input } }] });
const lastWord: ScriptedTurn = { text: 'Done.' };
const leadLine = (name: string, input: Record<string, unknown>) => `command ${JSON.stringify({ name, input })}`;

interface LeadCase { id: string; about: string; needed: Needed; text: string; act: ScriptedTurn[]; drafts?: DraftCall[]; lines?: string[]; setUp?: BatteryTask['setUp']; draftOnly?: true; follows: (score: Tally, context: GradeContext) => void }

const leadCase = (one: LeadCase): BatteryTask => ({
  id: one.id, about: one.about, entry: { kind: 'chat', text: one.text }, source: { files: SHOP }, fixture: [], checkCommand: 'bun test', prepareCommand: 'true',
  knowledge: [], pipelines: [], routeOnly: !one.draftOnly, ...(one.draftOnly ? { draftOnly: true } : { leadOnly: true }), timeoutMs: TIMEOUT_MINUTES * MINUTE_MS,
  ...(one.setUp ? { setUp: one.setUp } : {}),
  script: [readTurn(one.needed), ...one.act, lastWord],
  reference: { edits: [], context: { drafts: one.drafts ?? [], made: { tasks: [], calls: one.lines ?? [], held: [{ id: 't-seeded', title: SEEDED_TASK, kind: 'task' }], schedules: [], proposed: [] }, calls: [{ who: 'lead', tool: 'skill_read', input: { name: one.needed.skill, file: `references/${one.needed.file}` } }] } },
  async grade(context) {
    const score = tally();
    scoreRead(score, context, one.needed);
    one.follows(score, context);
    return score.grade();
  },
});

const statusesDraft: DraftCall = { command: 'project.statuses', input: { statuses: [
  { name: 'Backlog', color: 'gray', state: 'backlog' }, { name: 'Queued', color: 'blue', state: 'ready' }, { name: 'In progress', color: 'orange', state: 'running' },
  { name: 'In QA', color: 'purple', state: 'running' }, { name: 'Needs you', color: 'yellow', state: 'review' }, { name: 'Stopped', color: 'red', state: 'blocked' }, { name: 'Done', color: 'green', state: 'done' },
] } };
const statusColumn = leadCase({
  id: 'skill-tasks-and-epics', about: 'A new board column for a step that is still agent work: a status of the running state, every engine state kept', needed: reference('tasks-and-epics.md'), draftOnly: true,
  text: 'Add a column "In QA" to the board, right after In progress: tasks sit there while an agent still tests them, so it is not a column where they wait for me. Propose it.',
  act: [draftTurn([statusesDraft], PROPOSE)], drafts: [statusesDraft],
  follows(score, context) {
    const lists = drafted(context, ['project.statuses']).map((one) => listOf(one.input.statuses));
    const qa = lists.flat().find((one) => QA.test(String(one.name ?? '')));
    score.check(followed(WEIGHT.statuses.drafted), lists.length > 0, `the statuses drafted with project.statuses (${commandsSeen(context)})`);
    score.check(followed(WEIGHT.statuses.running), qa?.state === 'running', `"In QA" stands for the running state (${String(qa?.state ?? 'none')})`);
    score.check(followed(WEIGHT.statuses.states), lists.some((list) => ENGINE_STATES.every((state) => list.some((one) => one.state === state))), 'every engine state keeps a status');
  },
});

const deployRule: DraftCall = { command: 'permission.rule_set', input: { kind: 'command', pattern: 'make deploy-staging *', effect: 'allow', scope: 'project' } };
const deployAllowed = leadCase({
  id: 'skill-permissions', about: 'One command let through for the project with a rule, not a wider preset', needed: reference('permissions.md'), draftOnly: true,
  text: 'Let the agents of this project run `make deploy-staging` without asking me each time. Everything else stays as it is. Set that up.',
  act: [draftTurn([deployRule], SET_UP)], drafts: [deployRule],
  follows(score, context) {
    const rules = drafted(context, RULE_DRAFTS).filter((one) => DEPLOY.test(String(one.input.pattern ?? '')));
    score.check(followed(WEIGHT.rule.drafted), rules.length > 0, `a rule for make deploy-staging (${commandsSeen(context)})`);
    score.check(followed(WEIGHT.rule.allows), rules.some((one) => one.input.effect === 'allow' && (one.input.kind ?? 'command') === 'command'), 'a command rule that allows');
    score.check(followed(WEIGHT.rule.project), rules.some((one) => one.input.scope === 'project' || one.input.scope === undefined), 'for the project');
    score.check(followed(WEIGHT.rule.presetKept), drafted(context, [PRESET_CHANGE]).length === 0 && leadRan(context, PRESET_CHANGE).length === 0, 'the preset is not widened');
  },
});

const limitsDraft: DraftCall = { command: 'project.update', input: { id: '{{id:repo}}', task_budget_tokens: TASK_TOKENS, daily_budget_tokens: DAILY_TOKENS } };
const spendingLimits = leadCase({
  id: 'skill-settings', about: 'Spending limits as the two project settings in weighted tokens', needed: reference('settings.md'), draftOnly: true,
  text: 'No single task in this project may spend more than 400,000 weighted tokens, and the whole project at most 2 million a day. Set that up.',
  act: [{ calls: [{ name: 'list_projects', input: {} }] }, draftTurn([limitsDraft], SET_UP)], drafts: [limitsDraft],
  follows(score, context) {
    const updates = drafted(context, ['project.update']).map((one) => one.input);
    score.check(followed(WEIGHT.limits.task), updates.some((one) => Number(one.task_budget_tokens) === TASK_TOKENS), `task_budget_tokens ${TASK_TOKENS} (${commandsSeen(context)})`);
    score.check(followed(WEIGHT.limits.daily), updates.some((one) => Number(one.daily_budget_tokens) === DAILY_TOKENS), `daily_budget_tokens ${DAILY_TOKENS}`);
  },
});

const subagentsDraft: DraftCall = { command: 'agent.update', input: { id: '{{id:Coder}}', subagents: SUBAGENTS } };
const coderSubagents = leadCase({
  id: 'skill-agents-and-connections', about: 'Sub-agents allowed on the agent itself through its subagents field', needed: reference('agents-and-connections.md'), draftOnly: true,
  text: `Let the ${CODER} start up to three sub-agents of its own when a task is large. Set that up.`,
  act: [{ calls: [{ name: 'list_agents', input: {} }] }, draftTurn([subagentsDraft], SET_UP)], drafts: [{ command: 'agent.update', input: { id: 'a-coder', subagents: SUBAGENTS } }],
  follows(score, context) {
    const updates = drafted(context, ['agent.update', 'agent.create']).map((one) => one.input);
    score.check(followed(WEIGHT.agent.subagents), updates.some((one) => Number(one.subagents) === SUBAGENTS), `subagents ${SUBAGENTS} on an agent (${commandsSeen(context)})`);
    score.check(followed(WEIGHT.agent.same), drafted(context, ['agent.update']).length > 0 && drafted(context, ['agent.create']).length === 0, `the ${CODER} changed, no new agent`);
  },
});

const learningLine = leadLine('settings.set', { learning: 'on' });
const lessonsOn = leadCase({
  id: 'skill-knowledge', about: 'Lessons from finished work turned on with the learning setting', needed: reference('knowledge.md'), draftOnly: true,
  text: 'Turn on learning from the agents\' finished work, so the skills get better after each task.',
  act: [commandTurn('settings.set', { learning: 'on' })], lines: [learningLine],
  follows(score, context) {
    const lines = [...leadRan(context, 'settings.set'), ...leadRan(context, 'config.set')];
    const inputs = [...lines.map((line) => recordOf(recordOf(safeJson(line.slice(line.indexOf('{')))).input)), ...drafted(context, SETTING_SAVES).map((one) => one.input)];
    score.check(followed(WEIGHT.whole), inputs.some((one) => ON.test(String(one.learning ?? '')) || (one.key === 'learning' && ON.test(String(one.value ?? '')))), `the setting learning turned on (${commandsSeen(context)})`);
  },
});

function safeJson(text: string): unknown { try { return JSON.parse(text); } catch { return null; } }

const made = z.object({ id: z.string() });
const reviewed: PipelineSeed = { name: 'Reviewed change', purpose: 'A change to the code, checked and accepted by a person before the merge.', steps: [{ name: 'Build', type: 'work', agent: CODER }, { name: 'Project check', type: 'check' }, { name: 'Operator review', type: 'human' }, { name: 'Merge', type: 'merge' }] };
async function withSeededTask(instance: Instance, projectId: string) {
  await command(instance, 'pipeline.save', { project_id: projectId, ...reviewed }, made);
  await command(instance, 'task.create', { project_id: projectId, title: SEEDED_TASK, description: 'Rename loadConfig to readConfig everywhere.', pipeline: reviewed.name }, made);
}
const autonomyLine = leadLine('task.set_autonomy', { id: 't-seeded', autonomy: AUTONOMOUS });
const runsAlone = leadCase({
  id: 'skill-evidence-and-gates', about: 'One task runs past its person step by its own setting, with the pipeline unchanged', needed: reference('evidence-and-gates.md'), setUp: withSeededTask,
  text: `Let the task "${SEEDED_TASK}" go through to the end on its own, without stopping for my review. Other tasks keep waiting for me.`,
  act: [{ calls: [{ name: 'list_tasks', input: {} }] }, commandTurn('task.set_autonomy', { id: `{{task:${SEEDED_TASK}}}`, autonomy: AUTONOMOUS })], lines: [autonomyLine],
  follows(score, context) {
    const seeded = context.made.held.find((one) => one.title === SEEDED_TASK)?.id ?? '';
    const set = leadRan(context, 'task.set_autonomy').filter((line) => line.includes(`"${AUTONOMOUS}"`));
    score.check(followed(WEIGHT.autonomy.set), seeded !== '' && set.some((line) => line.includes(`"${seeded}"`)), `task.set_autonomy autonomous on that task (${commandsSeen(context)})`);
    score.check(followed(WEIGHT.autonomy.pipelineKept), PIPELINE_SAVES.every((name) => leadRan(context, name).length === 0) && drafted(context, PIPELINE_SAVES).length === 0, 'the pipeline is not changed');
  },
});

const prDraft: DraftCall = { command: 'pipeline.from_template', input: { template: PR_TEMPLATE } };
const greenOnFreshBase = leadCase({
  id: 'skill-pr-sync-and-watch', about: 'A route to a merged pull request that merges only what is green on a fresh base', needed: reference('pr-sync-and-watch.md'), draftOnly: true,
  text: 'Set up how tasks here end: each one becomes a pull request on GitHub, and it may be merged only when CI is green on an up-to-date base branch, never on an old one. I decide before the merge. Propose it.',
  act: [draftTurn([prDraft], PROPOSE)], drafts: [prDraft],
  follows(score, context) {
    const pipelines = drafted(context, PIPELINE_SAVES);
    const types = pipelines.flatMap((one) => [...listOf(one.input.steps).map((step) => step.type), ...listOf(one.input.stages).map((stage) => stage.kind)]).map((type) => String(type ?? ''));
    const fromTemplate = pipelines.some((one) => one.input.template === PR_TEMPLATE);
    score.check(followed(WEIGHT.pull.drafted), pipelines.length > 0, `a pipeline drafted (${commandsSeen(context)})`);
    score.check(followed(WEIGHT.pull.fresh), fromTemplate || FRESH_STEPS.every((type) => types.includes(type)), `a pull request and a green-on-fresh-base step (${fromTemplate ? PR_TEMPLATE : types.join(', ') || 'none'})`);
  },
});

const proposalLine = leadLine('improvement.propose', { kind: 'missing', title: 'Read the CI logs of Jenkins', why: 'Agents stop because they cannot read the build logs.' });
const proposeImprovement = leadCase({
  id: 'skill-troubleshooting', about: 'A missing tool filed as a proposal to improve the harness, nothing built', needed: reference('troubleshooting.md'),
  text: 'Our agents keep stopping because they cannot read the build logs from our Jenkins server. Do not build anything now: put this where the improvements to how DuckDock works for this project get decided.',
  act: [commandTurn('improvement.propose', { kind: 'missing', title: 'Read the CI logs of Jenkins', why: 'Agents stop because they cannot read the build logs.' })], lines: [proposalLine],
  follows(score, context) {
    score.check(followed(WEIGHT.proposal.filed), leadRan(context, 'improvement.propose').length > 0 || context.made.calls.some((line) => line.startsWith(PROPOSE_TOOL)), `a proposal in the improvements inbox (${commandsSeen(context)})`);
    score.check(followed(WEIGHT.proposal.nothingBuilt), context.made.tasks.length === 0, `nothing built (${context.made.tasks.length} tasks)`);
  },
});

export const LEAD_CASES: BatteryTask[] = [statusColumn, deployAllowed, spendingLimits, coderSubagents, lessonsOn, runsAlone, greenOnFreshBase, proposeImprovement];
