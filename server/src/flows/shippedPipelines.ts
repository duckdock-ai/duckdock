import { END, PASS, START, type StepLimits } from '../shapes/pipeline.shared.js';
import { STEP } from '../shapes/steps.shared.js';
import { WATCH_DEFAULTS, WATCH_SETTINGS } from '../shapes/pullWatch.shared.js';
import { KEPT_BRANCH_SETTING } from '../shapes/keptBranch.shared.js';

export interface TemplateStep { id: string; kind: string; reads?: boolean; byTask?: boolean; role?: string; settings?: Record<string, string>; limits?: StepLimits }
export interface TemplateLine { from: string; to: string; on: string }
export interface PipelineTemplate { key: string; steps: TemplateStep[]; lines: TemplateLine[]; inputs?: Record<string, unknown> }

const READ: StepLimits = { files: 'read' };
const line = (from: string, to: string, on = PASS): TemplateLine => ({ from, to, on });
const fan = (from: string, to: string[], on = PASS): TemplateLine[] => to.map((one) => line(from, one, on));
const into = (from: string[], to: string, on = PASS): TemplateLine[] => from.map((one) => line(one, to, on));

const PROPOSERS = ['propose_1', 'propose_2', 'propose_3'];
const JUDGES = ['judge_1', 'judge_2', 'judge_3'];
const VOTE_FORM = JSON.stringify({ type: 'object', properties: { choice: { type: 'string', title: 'Label' }, why: { type: 'string', title: 'Why' } }, required: ['choice', 'why'] });
const council: PipelineTemplate = {
  key: 'council',
  steps: [
    ...PROPOSERS.map((id) => ({ id, kind: STEP.work, reads: true, limits: READ })),
    { id: 'proposals', kind: STEP.join, settings: { blind: 'on' } },
    ...JUDGES.map((id) => ({ id, kind: STEP.work, reads: true, limits: READ, settings: { output: VOTE_FORM } })),
    { id: 'votes', kind: STEP.join, settings: { gather: 'fields' } },
    { id: 'answer', kind: STEP.work, reads: true, limits: READ },
  ],
  lines: [...fan(START, PROPOSERS), ...into(PROPOSERS, 'proposals'), ...fan('proposals', JUDGES), ...into(JUDGES, 'votes'), line('votes', 'answer'), line('answer', END)],
};

const REVIEWERS = ['review_1', 'review_2', 'review_3'];
const reviewers: PipelineTemplate = {
  key: 'three_reviewers',
  steps: [
    { id: 'author', kind: STEP.work, byTask: true },
    { id: 'check', kind: STEP.check },
    ...REVIEWERS.map((id) => ({ id, kind: STEP.review, reads: true })),
    { id: 'remarks', kind: STEP.join, settings: { returns: 'on' } },
    { id: 'person', kind: STEP.human },
    { id: 'merge', kind: STEP.merge },
  ],
  lines: [
    line(START, 'author'), line('author', 'check'), ...fan('check', REVIEWERS), line('check', 'author', 'fail'),
    ...into(REVIEWERS, 'remarks'), ...into(REVIEWERS, 'remarks', 'changes'),
    line('remarks', 'person'), line('remarks', 'author', 'changes'),
    line('person', 'merge'), line('person', 'author', 'changes'),
    line('merge', END), line('merge', 'author', 'conflict'), line('merge', 'author', 'fail'),
  ],
};

const watchSettings: Record<string, string> = {
  [WATCH_SETTINGS.days]: WATCH_DEFAULTS.days, [WATCH_SETTINGS.pushes]: WATCH_DEFAULTS.pushes, [WATCH_SETTINGS.repeats]: WATCH_DEFAULTS.repeats,
  [WATCH_SETTINGS.protectedFiles]: WATCH_DEFAULTS.protectedFiles, [WATCH_SETTINGS.toPerson]: WATCH_DEFAULTS.toPerson, [WATCH_SETTINGS.flaky]: WATCH_DEFAULTS.flaky,
};
const codePrWatch: PipelineTemplate = {
  key: 'code_pr_watch',
  steps: [
    { id: 'code', kind: STEP.work, byTask: true },
    { id: 'check', kind: STEP.check },
    { id: 'pull', kind: STEP.pull },
    { id: 'watch', kind: STEP.watch, settings: watchSettings },
  ],
  lines: [line(START, 'code'), line('code', 'check'), line('check', 'pull'), line('check', 'code', 'fail'), line('pull', 'watch'), line('watch', END), line('watch', 'code', 'fix')],
};

const CHOICE_FORM = JSON.stringify({
  type: 'object',
  properties: { choice: { type: 'string', title: 'Chosen option', 'x-duckdock-words': { ru: { title: 'Выбранный вариант' } } }, why: { type: 'string', title: 'Why', 'x-duckdock-widget': 'long', 'x-duckdock-words': { ru: { title: 'Почему' } } } },
  required: ['choice'],
});
const decision: PipelineTemplate = {
  key: 'decision',
  steps: [
    { id: 'options', kind: STEP.work, reads: true, byTask: true, limits: READ },
    { id: 'decide', kind: STEP.human, settings: { form: CHOICE_FORM } },
  ],
  lines: [line(START, 'options'), line('options', 'decide'), line('decide', END), line('decide', 'options', 'changes')],
};

const spike: PipelineTemplate = {
  key: 'spike',
  steps: [
    { id: 'prototype', kind: STEP.work, byTask: true },
    { id: 'check', kind: STEP.check },
    { id: 'person', kind: STEP.human, settings: { [KEPT_BRANCH_SETTING]: 'snapshot' } },
  ],
  lines: [line(START, 'prototype'), line('prototype', 'check'), line('check', 'person'), line('check', 'prototype', 'fail'), line('person', END), line('person', 'prototype', 'changes')],
};

const FRESH_GATE: Record<string, string> = { criteria: JSON.stringify([{ left: '{{evidence.fresh.status}}', operator: 'equals', right: 'passed' }]), criteria_block: 'on' };
const untilGreen: Record<string, string> = { ...watchSettings, [WATCH_SETTINGS.until]: 'green' };
const SQUASH_PULL: Record<string, string> = { merge_through: 'pull', merge_method: 'squash' };
const integrateSteps: TemplateStep[] = [
  { id: 'integrate', kind: STEP.work, role: 'integrator' },
  { id: 'integrate_check', kind: STEP.check },
];
const throughRequest = (from: string, rework: string): TemplateLine[] => [
  line(from, 'watch'), line('watch', 'refresh'), line('watch', 'integrate', 'fix'),
  line('refresh', 'fresh'), line('refresh', 'integrate', 'conflict'), line('refresh', 'integrate', 'fail'),
  line('fresh', 'person'), line('fresh', 'refresh', 'stale'),
  line('person', 'merge'), line('person', rework, 'changes'),
  line('merge', 'integrate', 'conflict'), line('merge', 'integrate', 'fail'),
  line('integrate', 'integrate_check'), line('integrate_check', from), line('integrate_check', 'integrate', 'fail'),
];
const requestSteps = (pull: Record<string, string> = {}): TemplateStep[] => [
  { id: 'pull', kind: STEP.pull, settings: pull },
  { id: 'watch', kind: STEP.watch, settings: untilGreen },
  { id: 'refresh', kind: STEP.refresh },
  { id: 'fresh', kind: STEP.fresh },
  { id: 'person', kind: STEP.human, settings: FRESH_GATE },
  { id: 'merge', kind: STEP.merge, settings: SQUASH_PULL },
];
const workWithPrs: PipelineTemplate = {
  key: 'work_with_prs',
  steps: [
    { id: 'work', kind: STEP.work, byTask: true },
    { id: 'check', kind: STEP.check },
    { id: 'review', kind: STEP.review, reads: true },
    ...requestSteps(),
    ...integrateSteps,
  ],
  lines: [
    line(START, 'work'), line('work', 'check'), line('check', 'review'), line('check', 'work', 'fail'),
    line('review', 'pull'), line('review', 'work', 'changes'),
    ...throughRequest('pull', 'work'), line('merge', END),
  ],
};

const VERSION_FORM = { type: 'object', properties: { version: { type: 'string', title: 'Version', pattern: '^\\d+\\.\\d+\\.\\d+$', 'x-duckdock-words': { ru: { title: 'Версия' } } } }, required: ['version'] };
const release: PipelineTemplate = {
  key: 'release',
  inputs: VERSION_FORM,
  steps: [
    { id: 'prepare', kind: STEP.work, role: 'release' },
    { id: 'check', kind: STEP.check },
    ...requestSteps({ pull_branch: 'chore/release-{{task.inputs.version}}', pull_title: 'chore(release): {{task.inputs.version}}' }),
    ...integrateSteps,
    { id: 'claim', kind: STEP.work, role: 'release' },
    { id: 'claim_check', kind: STEP.check },
    { id: 'publish', kind: STEP.human },
  ],
  lines: [
    line(START, 'prepare'), line('prepare', 'check'), line('check', 'pull'), line('check', 'prepare', 'fail'),
    ...throughRequest('pull', 'prepare'), line('merge', 'claim'), line('claim', 'claim_check'), line('claim_check', 'publish'), line('claim_check', 'claim', 'fail'), line('publish', END), line('publish', 'claim', 'changes'),
  ],
};

export const SHIPPED_PIPELINES: PipelineTemplate[] = [council, reviewers, codePrWatch, workWithPrs, release, decision, spike];
