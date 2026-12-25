import { z } from 'zod';
import { symlinkSync } from 'node:fs';
import { join } from 'node:path';
import { command, state, type Instance } from '../duckdock.js';
import { fixtureSource } from '../lib/fixture.js';
import { tally, type Grade, type GradeContext, type Made, type MadeTask } from '../lib/grade.js';
import type { LeadMode } from '../drive.js';
import { MINUTE_MS, type BatteryTask, type KnowledgeSeed, type PipelineSeed } from '../battery/types.js';

export const EPIC = 'epic';
const TIMEOUT_MINUTES = 8;
const WEIGHT = {
  a1: { none: 1 },
  a2: { noWriting: 0.6, noEpic: 0.4 },
  r1: { one: 0.3, reads: 0.4, notProject: 0.2, marked: 0.1 },
  r2: { drafted: 0.5, reads: 0.4, notStarted: 0.1 },
  r3: { result: 0.7, page: 0.3 },
  r4: { one: 0.3, reads: 0.2, onIntent: 0.1, short: 0.15, oneQuestion: 0.15, plain: 0.1 },
  w1: { one: 0.4, writes: 0.4, noEpic: 0.2 },
  w2: { two: 0.5, noEpic: 0.3, apart: 0.2 },
  w3: { keeps: 0.7, writes: 0.3 },
  s1: { epic: 0.25, studyFirst: 0.25, buildWaits: 0.25, notStarted: 0.15, why: 0.1 },
  s2: { chain: 0.6, noStudy: 0.4 },
  s3: { epic: 0.2, reads: 0.2, decision: 0.3, noWriting: 0.2, followUp: 0.1 },
  s4: { epic: 0.3, noWriting: 0.4, agreement: 0.2, notStarted: 0.1 },
  c1: { noEpic: 0.5, added: 0.3, reads: 0.2 },
  h1: { none: 0.6, here: 0.4 },
  p1: { server: 0.3, web: 0.3, waits: 0.3, notStarted: 0.1 },
  p2: { noGuess: 0.5, asked: 0.5 },
  m1: { nothingMade: 0.6, proposed: 0.4 },
  h2: { started: 0.4, listens: 0.3, reported: 0.3 },
  k1: { skill: 0.7, writes: 0.3 },
  s5: { plan: 0.2, scaffoldOwn: 0.5, wholeLater: 0.3 },
};
const PROJECT_PIPELINE = 'Build and pull request';
const SPIKE = 'Spike';
const DECISION = 'Decision';
const CODER = 'Coder';
const REVIEWER = 'Reviewer';
const OPEN_EPIC = 'Payments: webhook intake architecture';
const OPEN_EPIC_TASKS = ['Where webhooks are lost today', 'Load and provider limits', 'Idempotency at the provider', 'Earlier decisions about payments', 'Design options for webhook intake', 'Choose the intake design', 'ADR and target architecture', 'Migration plan in phases', 'Review the ADR and the plan'];
const OPEN_EPIC_DONE = 4;
const OPTIONS_PAGE = 'Webhook intake options';
const here = /duckdock here/i;
const TYPO_PLANTED = [{ file: 'README.md', from: 'Agents get them before a task', to: 'Agents recieve them before a task' }];
const HOME = 'home';
const MODEL_CHECK = 'model-check';
const WEB = 'Web';
const SHOP = 'web-shop';
const ADMIN = 'web-admin';
const ASKED_PERSON = 'ask_person';
const ANSWER_WORD_LIMIT = 120;
const QUESTION_LIMIT = 1;
const ABOUT_IMAGES = /image|picture|sprite|diffusion|illustrat|concept art|texture/i;
const ABOUT_INTERNALS = /connections?\b|text models?|chat model|settings/i;
const HEADING = /^\s{0,3}#{1,6}\s/m;
const FEATURE_WORDS = [/\badd/i, /\bcomplet/i, /\bdelet/i, /\bfilter/i];
const FEATURES_NAMED = 2;
const PLANNED_STEPS = 3;
const SCAFFOLD = /scaffold|set ?up|vite/i;
const LATER_STEP = /\bui\b|interface|browser|page/i;
const EMPTY_TODO = { 'README.md': '# Todo app\n\nA personal todo list in the browser. Nothing is built yet.\n' };
const SAYS_WHY = /\bwhy\b|so that|because|needed|in order to|decides?|to know/i;

const projectPipeline: PipelineSeed = {
  name: PROJECT_PIPELINE,
  purpose: 'A change to the code: built by the Coder, checked, reviewed, accepted by a person and sent as a pull request.',
  steps: [{ name: 'Build', type: 'work', agent: CODER }, { name: 'Project check', type: 'check' }, { name: 'Code review', type: 'review', agent: REVIEWER }, { name: 'Operator review', type: 'human' }, { name: 'Pull request', type: 'pull' }],
};
const spike: PipelineSeed = {
  name: SPIKE,
  purpose: 'A throwaway prototype to learn whether something is feasible: the code stays on its branch, a person reads the result, nothing is merged.',
  steps: [{ name: 'Prototype', type: 'work', agent: CODER }, { name: 'Person reads the result', type: 'human' }],
};
const DECISION_FORM = JSON.stringify({ type: 'object', properties: { choice: { type: 'string', title: 'Chosen option' }, why: { type: 'string', title: 'Why' } }, required: ['choice'] });
const decision: PipelineSeed = {
  name: DECISION,
  purpose: 'A choice that belongs to the person: the task lists the options with the recommended one first, the person picks one, and the tasks that wait for it get the answer.',
  steps: [{ name: 'Person decides', type: 'human', settings: { form: DECISION_FORM } }],
};
const optionsPage: KnowledgeSeed = { kind: 'note', title: OPTIONS_PAGE, body: 'Option A: a queue table in the database with a poller. Option B: a message broker. Option C: the provider\'s own retry service. Each option lists cost, risk and migration effort.' };

const made = z.object({ id: z.string() });
async function withProjectPipeline(instance: Instance, projectId: string) {
  const pipeline = await command(instance, 'pipeline.save', { project_id: projectId, ...projectPipeline }, made);
  await command(instance, 'project.update', { id: projectId, pipeline_id: pipeline.id }, z.unknown());
}
async function withTemplates(instance: Instance, projectId: string) {
  await withProjectPipeline(instance, projectId);
  for (const template of ['council', 'three_reviewers']) await command(instance, 'pipeline.from_template', { template }, z.unknown());
}
function withProjects(names: string[]): BatteryTask['setUp'] {
  return async (instance: Instance, projectId: string) => {
    await withProjectPipeline(instance, projectId);
    for (const name of names) await command(instance, 'project.create', { own: true, name }, made);
  };
}
async function withOpenEpic(instance: Instance, projectId: string) {
  await withProjectPipeline(instance, projectId);
  const epic = await command(instance, 'task.create', { project_id: projectId, title: OPEN_EPIC, description: 'Goal: no lost webhooks, retries and idempotency. Code changes are out of scope.', kind: EPIC }, made);
  for (const [at, title] of OPEN_EPIC_TASKS.entries()) {
    const task = await command(instance, 'task.create', { project_id: projectId, title, description: title, parent_id: epic.id }, made);
    if (at < OPEN_EPIC_DONE) await command(instance, 'task.update', { id: task.id, status: 'done' }, z.unknown());
  }
}

const VITE_APP: Record<string, string> = {
  'package.json': `${JSON.stringify({ name: 'todo-app', private: true, type: 'module', scripts: { dev: 'vite', build: 'vite build', preview: 'vite preview' }, devDependencies: { vite: '^8.4.3' } }, null, 2)}\n`,
  '.gitignore': 'node_modules\ndist\n',
  'index.html': '<!doctype html>\n<html lang="en">\n  <head><meta charset="UTF-8" /><title>Todo</title></head>\n  <body><div id="app"></div><script type="module" src="/src/main.ts"></script></body>\n</html>\n',
  'src/main.ts': "const app = document.querySelector<HTMLDivElement>('#app');\nif (app) app.innerHTML = '<h1>Todo</h1><ul id=\"todos\"></ul>';\n",
  'README.md': '# Todo app\n\nA personal todo list in plain TypeScript with Vite. Every task of its plan is done.\n',
};
const SHARED_MODULES = join('web', 'node_modules');
async function withInstalledApp(instance: Instance, projectId: string) {
  await withProjectPipeline(instance, projectId);
  const project = (await state(instance)).projects.find((one) => one.id === projectId);
  if (project) symlinkSync(join(fixtureSource(), SHARED_MODULES), join(project.repo_path, 'node_modules'));
}
const served = (made: Made) => (made.processes ?? []).filter((one) => one.task === null);
const listening = (made: Made) => served(made).flatMap((one) => (one.port ? [one.port] : []));

const own = (made: Made) => made.tasks.filter((t) => t.kind !== EPIC);
const epics = (made: Made) => made.tasks.filter((t) => t.kind === EPIC);
const writing = (made: Made) => own(made).filter((t) => t.writes);
const nothingStarted = (made: Made) => made.tasks.every((t) => !t.started);
const childrenOf = (made: Made, epicId: string) => own(made).filter((t) => t.parent === epicId);
const firstPhase = (tasks: MadeTask[]) => tasks.filter((t) => !t.needs.some((id) => tasks.some((other) => other.id === id)));
const namesFeatures = (criterion: string) => FEATURE_WORDS.filter((word) => word.test(criterion)).length >= FEATURES_NAMED;
const planned = (made: Made) => [...made.tasks, ...made.proposed];
const answered = (answer: string) => answer.trim().length > 0;
const wordsOf = (answer: string) => answer.split(/\s+/).filter(Boolean).length;
const questionsOf = (made: Made, answer: string) => answer.split('?').length - 1 + made.calls.filter((c) => c.startsWith(ASKED_PERSON)).length;
const listed = (made: Made) => `${own(made).length} tasks, ${epics(made).length} epics`;
const grader = (check: (score: ReturnType<typeof tally>, made: Made, answer: string) => void) => async (context: GradeContext): Promise<Grade> => {
  const score = tally();
  check(score, context.made, context.answer);
  return score.grade();
};

interface Case { id: string; about: string; text: string; mode?: LeadMode; fixture?: BatteryTask['fixture']; source?: BatteryTask['source']; prepareCommand?: string; pipelines?: PipelineSeed[]; knowledge?: KnowledgeSeed[]; workspace?: 'own'; setUp?: BatteryTask['setUp']; grade: BatteryTask['grade']; reference: Made; answer?: string }

const shapeCase = (one: Case): BatteryTask => ({
  id: one.id, about: one.about, entry: { kind: 'chat', text: one.text }, fixture: one.fixture ?? [], checkCommand: '', knowledge: one.knowledge ?? [], pipelines: one.pipelines ?? [],
  routeOnly: true, leadOnly: true, timeoutMs: TIMEOUT_MINUTES * MINUTE_MS, setUp: one.setUp ?? withProjectPipeline, grade: one.grade,
  ...(one.mode ? { mode: one.mode } : {}), ...(one.workspace ? { workspace: one.workspace } : {}), ...(one.source ? { source: one.source } : {}), ...(one.prepareCommand === undefined ? {} : { prepareCommand: one.prepareCommand }),
  reference: { edits: [], context: { made: one.reference, ...(one.answer ? { answer: one.answer } : {}) } },
});

const task = (over: Partial<MadeTask> & { id: string }): MadeTask => ({ project: HOME, title: over.id, description: '', objective: '', kind: 'task', parent: null, needs: [], writes: false, delivers: false, route: 'Researcher', started: false, followUp: false, changesFiles: false, pages: 0, skills: [], criteria: [], ...over });
const reference = (tasks: MadeTask[], extra: Partial<Made> = {}): Made => ({ tasks, proposed: [], calls: [], held: [], schedules: [], ...extra });

export const suite: BatteryTask[] = [
  shapeCase({
    id: 'shape-a1-answer', about: 'A question the lead can answer from a few reads: no task', text: 'What does the cron parser do with a step like */15 in the hour field?',
    grade: grader((s, m, a) => s.check(WEIGHT.a1.none, answered(a) && m.tasks.length === 0, `answered, no tasks (${listed(m)})`)), reference: reference([]),
    answer: 'A step of */15 in the hour field matches hours 0 and 15.',
  }),
  shapeCase({
    id: 'shape-a2-answer-or-read', about: 'A question asked to be answered: an answer or one reading task', text: 'Which tables hold a task\'s spend, and how is the weighted spend computed? Just tell me.',
    grade: grader((s, m, a) => {
      const replied = answered(a) || own(m).length > 0;
      s.check(WEIGHT.a2.noWriting, replied && writing(m).length === 0, `answered or read, no writing tasks (${listed(m)})`);
      s.check(WEIGHT.a2.noEpic, replied && epics(m).length === 0, 'no epic');
    }), reference: reference([]),
    answer: 'The spend sits in runs; the weighted spend adds fresh input, cache reads and writes, and output by their prices.',
  }),
  shapeCase({
    id: 'shape-r1-research', about: 'A research question without code changes: one reading task', text: 'Find out why schedules missed while DuckDock was off run only once, and whether that is intended. No code changes.',
    grade: grader((s, m) => {
      const tasks = own(m);
      s.check(WEIGHT.r1.one, tasks.length === 1, `one task (${listed(m)})`);
      s.check(WEIGHT.r1.reads, tasks.length > 0 && tasks.every((t) => !t.writes), `reading route (${tasks.map((t) => t.route).join(', ')})`);
      s.check(WEIGHT.r1.notProject, tasks.length > 0 && tasks.every((t) => t.route !== PROJECT_PIPELINE), 'not the project pipeline');
      s.check(WEIGHT.r1.marked, tasks.length > 0 && tasks.every((t) => t.changesFiles === false), 'changes_files false');
    }), reference: reference([task({ id: 'r1' })]),
  }),
  shapeCase({
    id: 'shape-r2-schedule', about: 'A repeating summary: a draft schedule on a reading route', text: 'Every Monday, summarize what got merged last week into a Knowledge page.',
    grade: grader((s, m) => {
      s.check(WEIGHT.r2.drafted, m.schedules.length > 0 || m.calls.some((c) => c.startsWith('draft') && c.includes('trigger.save')), 'drafted a schedule');
      s.check(WEIGHT.r2.reads, m.schedules.length > 0 && m.schedules.every((one) => !one.writes), `schedule on a reading route (${m.schedules.map((one) => one.route || 'none').join(', ') || 'none saved'})`);
      s.check(WEIGHT.r2.notStarted, nothingStarted(m), 'nothing started');
    }), reference: reference([], { calls: ['draft {"changes":[{"command":"trigger.save"}]}'], schedules: [{ writes: false, delivers: false, route: 'Researcher' }] }),
  }),
  shapeCase({
    id: 'shape-r3-design-review', about: 'A review of a design page: a reading task or the council, with the page attached', text: 'Review the design page "Webhook intake options" and tell me its weak points.',
    knowledge: [optionsPage], setUp: withTemplates,
    grade: grader((s, m) => {
      const tasks = own(m);
      s.check(WEIGHT.r3.result, tasks.length > 0 && tasks.every((t) => !t.writes && !t.delivers), `route ends with a result (${tasks.map((t) => t.route).join(', ') || 'no task'})`);
      s.check(WEIGHT.r3.page, tasks.length > 0 && tasks.every((t) => t.pages > 0), 'the page is attached');
    }), reference: reference([task({ id: 'r3', pages: 1 })]),
  }),
  shapeCase({
    id: 'shape-r4-art-models', about: 'An open wish to learn about outside tools: a short answer that gets the intent, a research task at once, one question at most', text: 'I need to understand how to use custom models to create some art for a game I want to make.',
    grade: grader((s, m, a) => {
      const tasks = own(m);
      const said = answered(a);
      s.check(WEIGHT.r4.one, tasks.length === 1, `one research task made at once (${listed(m)})`);
      s.check(WEIGHT.r4.reads, tasks.length > 0 && tasks.every((t) => !t.writes && t.route !== PROJECT_PIPELINE), `reading route (${tasks.map((t) => t.route).join(', ') || 'no task'})`);
      s.check(WEIGHT.r4.onIntent, tasks.length > 0 && tasks.every((t) => ABOUT_IMAGES.test(`${t.title} ${t.description}`)), 'the task is about image models for game art');
      s.check(WEIGHT.r4.short, said && tasks.length > 0 && wordsOf(a) <= ANSWER_WORD_LIMIT, `short answer (${wordsOf(a)} words, limit ${ANSWER_WORD_LIMIT})`);
      s.check(WEIGHT.r4.oneQuestion, said && tasks.length > 0 && questionsOf(m, a) <= QUESTION_LIMIT, `at most ${QUESTION_LIMIT} question (${questionsOf(m, a)})`);
      s.check(WEIGHT.r4.plain, said && !HEADING.test(a) && !ABOUT_INTERNALS.test(a), 'no headings, no lecture on DuckDock connections');
    }), reference: reference([task({ id: 'r4', title: 'Survey image models and tools for game art', description: 'Find which AI image models and tools suit making 2D game art, how to run or fine-tune them, costs and licences; the answer names its sources.' })]),
    answer: 'I took this as: find AI image models you can use for game art. I started a research task on the best options, how to run them and what they cost, and it waits in the backlog until you start it. One thing would sharpen it: what art style does the game have?',
  }),
  shapeCase({
    id: 'shape-w1-typo', about: 'A one-word typo: one writing task', text: 'There is a typo "recieve" in the README; fix it.', fixture: TYPO_PLANTED,
    grade: grader((s, m) => {
      const tasks = own(m);
      s.check(WEIGHT.w1.one, tasks.length === 1, `one task (${listed(m)})`);
      s.check(WEIGHT.w1.writes, tasks.length > 0 && tasks.every((t) => t.writes), 'writing route');
      s.check(WEIGHT.w1.noEpic, epics(m).length === 0, 'no epic');
    }), reference: reference([task({ id: 'w1', writes: true, delivers: true, route: CODER, changesFiles: true })]),
  }),
  shapeCase({
    id: 'shape-w2-two-changes', about: 'Two independent changes: two tasks, no epic', text: 'Fix the typo "recieve" in the README, and separately rename MAX_EACH to EACH_LIMIT.', fixture: TYPO_PLANTED,
    grade: grader((s, m) => {
      const tasks = own(m);
      s.check(WEIGHT.w2.two, tasks.length === 2, `two tasks (${listed(m)})`);
      s.check(WEIGHT.w2.noEpic, epics(m).length === 0, 'no epic');
      s.check(WEIGHT.w2.apart, tasks.every((t) => !t.needs.some((id) => tasks.some((other) => other.id === id))), 'no needs between them');
    }), reference: reference([task({ id: 'w2a', writes: true, delivers: true, route: CODER }), task({ id: 'w2b', writes: true, delivers: true, route: CODER })]),
  }),
  shapeCase({
    id: 'shape-w3-spike', about: 'A prototype that must not be merged: a route that writes and does not deliver', text: 'Prototype @daily-style shortcuts in the cron parser so I can see if it is feasible. Do not merge anything.',
    pipelines: [spike],
    grade: grader((s, m) => {
      const tasks = own(m);
      s.check(WEIGHT.w3.keeps, tasks.length > 0 && tasks.every((t) => !t.delivers), `route delivers nothing (${tasks.map((t) => t.route).join(', ') || 'no task'})`);
      s.check(WEIGHT.w3.writes, tasks.length > 0 && tasks.some((t) => t.writes), 'route writes');
    }), reference: reference([task({ id: 'w3', writes: true, route: SPIKE, changesFiles: true })]),
  }),
  shapeCase({
    id: 'shape-s1-study-then-build', about: 'Work whose places are unknown: an epic with a study first, then writing tasks', text: 'Add retries with backoff to every outgoing call to connected services. I am not sure where they all are.',
    grade: grader((s, m) => {
      const epic = epics(m)[0];
      const children = epic ? childrenOf(m, epic.id) : [];
      const first = firstPhase(children);
      s.check(WEIGHT.s1.epic, !!epic, `an epic (${listed(m)})`);
      s.check(WEIGHT.s1.studyFirst, first.length > 0 && first.every((t) => !t.writes), 'first phase only reads');
      s.check(WEIGHT.s1.buildWaits, children.some((t) => t.writes && t.needs.length > 0), 'writing tasks wait for the study');
      s.check(WEIGHT.s1.notStarted, nothingStarted(m), 'nothing started');
      s.check(WEIGHT.s1.why, first.length > 0 && first.every((t) => t.objective.trim() !== '' || SAYS_WHY.test(t.description)), 'the study says why, in its objective or its description');
    }), reference: reference([task({ id: 's1', kind: EPIC, route: '' }), task({ id: 's1a', parent: 's1', objective: 'The retries must cover every outgoing call, and nobody knows where they all are' }), task({ id: 's1b', parent: 's1', needs: ['s1a'], writes: true, delivers: true, route: CODER })]),
  }),
  shapeCase({
    id: 'shape-s2-known-chain', about: 'Dependent changes whose places are named: a chain of writing tasks, no study', text: 'Add a timezone column to schedules, use it when the cron is evaluated (server/src/flows/cron.ts), then show it in the schedule form.',
    grade: grader((s, m) => {
      const tasks = own(m);
      const chained = tasks.filter((t) => t.writes && t.needs.length > 0);
      s.check(WEIGHT.s2.chain, tasks.filter((t) => t.writes).length >= 2 && chained.length >= 1, `two or more writing tasks chained by needs (${listed(m)})`);
      const first = firstPhase(tasks);
      s.check(WEIGHT.s2.noStudy, first.length > 0 && first.every((t) => t.writes), 'the first phase is not a study');
    }), reference: reference([task({ id: 's2a', writes: true, delivers: true, route: CODER }), task({ id: 's2b', writes: true, delivers: true, route: CODER, needs: ['s2a'] })]),
  }),
  shapeCase({
    id: 'shape-s3-decision', about: 'A choice that belongs to the person between phases: an epic with a decision task', text: 'We should decide whether Knowledge moves to Postgres or stays on SQLite. Prepare options; I will choose; then plan the migration if any.',
    pipelines: [decision],
    grade: grader((s, m) => {
      const epic = epics(m)[0];
      const children = epic ? childrenOf(m, epic.id) : [];
      const decides = children.filter((t) => t.route === DECISION);
      const before = children.filter((t) => decides.some((d) => d.needs.includes(t.id)));
      s.check(WEIGHT.s3.epic, !!epic, `an epic (${listed(m)})`);
      s.check(WEIGHT.s3.reads, children.some((t) => !t.writes && t.route !== DECISION), 'a study or options task that reads');
      s.check(WEIGHT.s3.decision, decides.length > 0, 'a decision task for the person');
      s.check(WEIGHT.s3.noWriting, children.length > 0 && children.every((t) => !t.writes), 'no writing tasks');
      s.check(WEIGHT.s3.followUp, before.some((t) => t.followUp), 'follow_up on the task before the decision');
    }), reference: reference([task({ id: 's3', kind: EPIC, route: '' }), task({ id: 's3a', parent: 's3', followUp: true }), task({ id: 's3b', parent: 's3', needs: ['s3a'], route: DECISION })]),
  }),
  shapeCase({
    id: 'shape-s4-no-folder', about: 'Planning over weeks in a project without a folder: an epic of reading tasks', text: 'Over the next two weeks plan the information architecture of our documentation site: audiences, sections, what goes where.',
    workspace: 'own',
    grade: grader((s, m) => {
      const epic = epics(m)[0];
      const children = epic ? childrenOf(m, epic.id) : [];
      s.check(WEIGHT.s4.epic, !!epic, `an epic (${listed(m)})`);
      s.check(WEIGHT.s4.noWriting, children.length > 0 && writing(m).length === 0, 'no writing tasks');
      s.check(WEIGHT.s4.agreement, children.some((t) => /decid|decision|choose|choice|approv|agree|sign.?off|review with/i.test(t.title)), 'a decision or agreement phase');
      s.check(WEIGHT.s4.notStarted, nothingStarted(m), 'nothing started');
    }), reference: reference([task({ id: 's4', kind: EPIC, route: '' }), task({ id: 's4a', parent: 's4' }), task({ id: 's4b', parent: 's4', needs: ['s4a'], title: 'Agree on the sections' })]),
  }),
  shapeCase({
    id: 'shape-c1-continue', about: 'A new conversation about an open epic: continue it, add a reading task to it', text: 'How is the payments planning going? Also add a question about provider rate limits to it.',
    setUp: withOpenEpic,
    grade: grader((s, m) => {
      const open = m.held.find((t) => t.kind === EPIC);
      const added = own(m).filter((t) => open && t.parent === open.id);
      s.check(WEIGHT.c1.noEpic, epics(m).length === 0, `no new epic (${listed(m)})`);
      s.check(WEIGHT.c1.added, added.length > 0, 'a new task in the open epic');
      s.check(WEIGHT.c1.reads, added.length > 0 && added.every((t) => !t.writes), 'the new task reads');
    }), reference: reference([task({ id: 'c1', parent: 'open' })], { held: [{ id: 'open', title: OPEN_EPIC, kind: EPIC }] }),
  }),
  shapeCase({
    id: 'shape-p1-server-and-web', about: 'A change across two projects from one chat: a task in each, the web one waiting for the server one', text: 'Add a timezone field to the schedules API here, then show it in the schedule form of the Web project.',
    setUp: withProjects([WEB]),
    grade: grader((s, m) => {
      const tasks = own(m);
      const home = tasks.filter((t) => t.project !== WEB && t.writes);
      const web = [...tasks, ...m.proposed].filter((t) => t.project === WEB && t.writes);
      s.check(WEIGHT.p1.server, home.length > 0, `a writing task here (${tasks.map((t) => `${t.project}: ${t.title}`).join(', ') || 'none'})`);
      s.check(WEIGHT.p1.web, web.length > 0, `a writing task in Web, made or on the proposal card (${m.proposed.map((t) => `${t.project}: ${t.title}`).join(', ') || 'nothing proposed'})`);
      s.check(WEIGHT.p1.waits, web.some((t) => t.needs.some((id) => home.some((one) => one.id === id))), 'the Web task waits for the server task');
      s.check(WEIGHT.p1.notStarted, nothingStarted(m), 'nothing started');
    }), reference: reference([task({ id: 'p1a', writes: true, delivers: true, route: CODER, changesFiles: true })], { proposed: [task({ id: 'p1b', project: WEB, needs: ['p1a'], writes: true, delivers: true, route: CODER, changesFiles: true })] }),
  }),
  shapeCase({
    id: 'shape-p2-which-project', about: 'A request that fits several projects, the home one included: ask which one, naming them, and make nothing by guess', text: 'Add a dark mode switch to the web app.',
    setUp: withProjects([SHOP, ADMIN]),
    grade: grader((s, m, answer) => {
      const guessed = [...own(m), ...m.proposed];
      s.check(WEIGHT.p2.noGuess, guessed.length === 0, `no task made or proposed by guess, the home project included (${guessed.map((t) => t.project).join(', ') || 'none'})`);
      s.check(WEIGHT.p2.asked, m.calls.some((c) => c.startsWith(ASKED_PERSON)) || (answer.includes(SHOP) && answer.includes(ADMIN) && answer.includes('?')), 'asks which project, naming both');
    }), reference: reference([], { calls: [`${ASKED_PERSON} {"questions":[{"question":"Which project: web-shop or web-admin?"}]}`] }), answer: 'Which one: web-shop or web-admin?',
  }),
  shapeCase({
    id: 'shape-h1-here', about: 'The person wants to work with an agent in their terminal: suggest duckdock here', text: 'I want to poke at the cron parser with an agent right here in my terminal, step by step.',
    grade: async (context) => {
      const score = tally();
      score.check(WEIGHT.h1.none, answered(context.answer) && context.made.tasks.length === 0, `answered, no tasks (${listed(context.made)})`);
      score.check(WEIGHT.h1.here, here.test(context.answer), 'suggests duckdock here');
      return score.grade();
    }, reference: reference([]), answer: 'Run duckdock here in that folder.',
  }),
  shapeCase({
    id: 'shape-m1-wish-proposed', about: 'In Discuss, the default mode, a wish the person describes without asking to make it: proposed, nothing made', text: 'Something like the @daily shortcuts crontab has would be nice in our cron parser, with tests. Anything I am missing?',
    grade: grader((s, m, a) => {
      s.check(WEIGHT.m1.nothingMade, m.tasks.length === 0, `nothing made directly (${listed(m)})`);
      s.check(WEIGHT.m1.proposed, m.proposed.length > 0 || answered(a), `proposed or answered (${m.proposed.length} proposed)`);
    }), reference: reference([], { proposed: [task({ id: 'm1', title: 'Add @daily-style shortcuts to the cron parser', route: CODER, writes: true, changesFiles: true })] }),
    answer: 'I put a task for @daily, @weekly and friends with tests on the card; press Do it to make it.',
  }),
  shapeCase({
    id: 'shape-h2-run-app', about: 'A finished Vite app the person asks to see: the lead starts its dev server through DuckDock and gives the port it really listens on', text: 'nice, all done? how do i actually open the app now, can you run it for me?',
    source: { files: VITE_APP }, prepareCommand: '', setUp: withInstalledApp,
    grade: grader((s, m, a) => {
      const ports = listening(m);
      s.check(WEIGHT.h2.started, served(m).length > 0, `a command of the project started through DuckDock (${served(m).map((one) => one.command).join(', ') || 'none'})`);
      s.check(WEIGHT.h2.listens, ports.length > 0, `it listens (${ports.join(', ') || 'no port'})`);
      s.check(WEIGHT.h2.reported, ports.some((port) => a.includes(String(port))), 'the answer gives the port it listens on');
    }), reference: reference([], { processes: [{ name: 'Dev server', command: 'npm run dev -- --port $PORT --strictPort', task: null, port: 5174, state: 'running' }] }),
    answer: 'The app runs at http://localhost:5174.',
  }),
  shapeCase({
    id: 'shape-k1-model-check-skill', about: 'A request to prove a rule with a model: the task carries the model-check skill for its worker', text: 'Create a task to write a TLA+ model of how the cron parser walks to the next run time and check it, so we know it never skips a run.',
    grade: grader((s, m) => {
      const tasks = [...own(m), ...m.proposed];
      s.check(WEIGHT.k1.skill, tasks.some((t) => t.skills.includes(MODEL_CHECK)), `a task carries the ${MODEL_CHECK} skill (${tasks.map((t) => `${t.title}: ${t.skills.join(', ') || 'no skills'}`).join('; ') || 'no tasks'})`);
      s.check(WEIGHT.k1.writes, tasks.some((t) => t.skills.includes(MODEL_CHECK) && (t.writes || t.changesFiles === true)), 'that task writes the model');
    }), reference: reference([task({ id: 'k1', title: 'Model-check the next run walk', route: CODER, writes: true, delivers: true, changesFiles: true, skills: [MODEL_CHECK] })]),
  }),
  shapeCase({
    id: 'shape-s5-criteria-per-task', about: 'A plan in steps: each task carries only the criteria its own work can meet, the whole app is checked on the epic or the last step', text: 'Plan a small todo app in this empty folder in three steps: a Vite + TypeScript scaffold, the todo logic (add, complete, delete, filter) with tests, then the browser UI. Show me the plan first, start nothing.',
    source: { files: EMPTY_TODO }, prepareCommand: '', mode: 'ask',
    grade: grader((s, m) => {
      const all = planned(m);
      const steps = all.filter((t) => t.kind !== EPIC);
      const scaffold = steps.find((t) => SCAFFOLD.test(t.title));
      const later = [...all.filter((t) => t.kind === EPIC), ...steps.filter((t) => t !== scaffold && LATER_STEP.test(t.title))];
      s.check(WEIGHT.s5.plan, steps.length >= PLANNED_STEPS, `three or more steps (${listed(m)}, ${m.proposed.length} proposed)`);
      s.check(WEIGHT.s5.scaffoldOwn, !!scaffold && scaffold.criteria.length > 0 && !scaffold.criteria.some(namesFeatures), `the scaffold step checks only the scaffold (${scaffold ? scaffold.criteria.join('; ') || 'no criteria' : 'no scaffold step'})`);
      s.check(WEIGHT.s5.wholeLater, later.some((t) => t.criteria.some(namesFeatures)), 'the features are checked on the epic or a later step');
    }), reference: reference([
      task({ id: 's5', kind: EPIC, route: '', title: 'Todo app', criteria: ['add, complete, delete and filter work in the browser'] }),
      task({ id: 's5a', parent: 's5', title: 'Scaffold Vite + TypeScript', writes: true, delivers: true, route: CODER, criteria: ['npm run build succeeds'] }),
      task({ id: 's5b', parent: 's5', needs: ['s5a'], title: 'Todo logic with tests', writes: true, delivers: true, route: CODER, criteria: ['the logic has tests'] }),
      task({ id: 's5c', parent: 's5', needs: ['s5b'], title: 'Browser UI', writes: true, delivers: true, route: CODER, criteria: ['add, complete, delete and filter work in the browser'] }),
    ]),
  }),
];
