import type { Check, Combine } from '../shapes/condition.shared.js';
import { m } from '../platform/i18n.js';
import type { TaskEventName } from '../shapes/taskEvents.shared.js';
import { ACCOUNT_FAILURES } from '../agents/connections.js';
import { DEFAULT_FAILURE_MINUTES, sameFailuresPlace } from '../shapes/stepValues.shared.js';

export interface RuleTemplate { key: string; event: TaskEventName; checks: Check[]; combine: Combine; command: string; input: Record<string, string>; decides: boolean }
export interface SetTemplate { key: string; rules: RuleTemplate[]; onByDefault?: true }

const TASK = '{{task.id}}';
const criteriaMet: Check = { left: '{{gate.state}}', operator: 'equals', right: 'satisfied' };
const touchesNothing: Check = { left: '{{evidence.risk.status}}', operator: 'equals', right: 'passed' };
const fewFiles: Check = { left: '{{evidence.risk.data.files}}', operator: 'less', right: '11' };
const fewLines: Check = { left: '{{evidence.risk.data.lines}}', operator: 'less', right: '401' };
const deliversNothing: Check = { left: '{{task.delivers}}', operator: 'equals', right: 'no' };
const delivers: Check = { left: '{{task.delivers}}', operator: 'equals', right: 'yes' };
const checkPassed: Check = { left: '{{evidence.check.status}}', operator: 'equals', right: 'passed' };

const assessRisk: RuleTemplate = { key: 'assess_risk', event: 'task.waits', checks: [], combine: 'all', command: 'evidence.assess_risk', input: { task_id: TASK }, decides: false };
const reassessRisk: RuleTemplate = { ...assessRisk, key: 'reassess_risk', event: 'evidence.outdated', checks: [{ left: '{{evidence.risk.status}}', operator: 'equals', right: 'outdated' }] };
const holdUnmet: RuleTemplate = {
  key: 'hold_unmet', event: 'task.waits', combine: 'any', command: 'decision.hold', input: { task_id: TASK }, decides: false,
  checks: [{ left: '{{gate.state}}', operator: 'equals', right: 'unsatisfied' }, { left: '{{evidence.risk.status}}', operator: 'matches', right: '^(missing|outdated)$' }, { left: '{{evidence.risk.data.places}}', operator: 'contains', right: 'high' }],
};
const acceptSmall: RuleTemplate = { key: 'accept_small', event: 'task.waits', combine: 'all', command: 'task.approve', input: { id: TASK }, decides: true, checks: [criteriaMet, touchesNothing, fewFiles, fewLines, deliversNothing] };
const mergeSmall: RuleTemplate = { ...acceptSmall, key: 'merge_small', checks: [criteriaMet, touchesNothing, fewFiles, fewLines, checkPassed, delivers] };
const acceptGreen: RuleTemplate = { ...acceptSmall, key: 'accept_green', checks: [criteriaMet, touchesNothing] };

const comesBack: Check = { left: '{{event.seen}}', operator: 'greater', right: '1' };
const lessonCheck = (): RuleTemplate => ({
  key: 'make_check', event: 'lesson.kept', checks: [comesBack], combine: 'all', command: 'task.create', decides: false,
  input: { project_id: '{{task.project}}', title: m().makeCheckTitle('{{event.title}}'), description: m().makeCheckBrief('{{event.source}}', '{{event.place}}', '{{event.seen}}', '{{event.text}}', TASK) },
});
const reviewCheck = (): RuleTemplate => ({
  key: 'review_check', event: 'review.repeated', checks: [], combine: 'all', command: 'task.create', decides: false,
  input: { project_id: '{{task.project}}', title: m().makeItACheckTitle, description: m().makeItACheckAbout },
});

const SAME_FAILURE_TASKS = 3;
const sharedFailure: Check = { left: sameFailuresPlace(DEFAULT_FAILURE_MINUTES), operator: 'greater', right: String(SAME_FAILURE_TASKS - 1) };
const accountFailure = (): Check => ({ left: '{{event.failure}}', operator: 'matches', right: `^(${[...ACCOUNT_FAILURES].join('|')})$` });
const holdShared = (): RuleTemplate => ({ key: 'hold_shared_failure', event: 'run.failed', checks: [sharedFailure, accountFailure()], combine: 'any', command: 'problem.hold_tasks', input: { task_id: TASK, minutes: String(DEFAULT_FAILURE_MINUTES) }, decides: false });

const waitsForPerson: Check = { left: '{{task.status}}', operator: 'equals', right: 'review' };
const closedByPeople: Check = { left: '{{task.open}}', operator: 'equals', right: 'no' };
const hasBaseStep: Check = { left: '{{event.step}}', operator: 'matches', right: '.+' };
const refreshOnLanding: RuleTemplate = { key: 'refresh_on_landing', event: 'base.moved', checks: [hasBaseStep, waitsForPerson, closedByPeople], combine: 'all', command: 'task.runFrom', input: { id: TASK, step: '{{event.step}}' }, decides: false };

const SHIPPED_SETS: SetTemplate[] = [
  { key: 'solo', rules: [assessRisk, acceptGreen] },
  { key: 'team', rules: [assessRisk, holdUnmet, acceptSmall, mergeSmall] },
  { key: 'many_projects', rules: [assessRisk, reassessRisk, holdUnmet, acceptSmall] },
];

export const shippedSets = (): SetTemplate[] => [
  ...SHIPPED_SETS,
  { key: 'make_it_a_check', rules: [lessonCheck(), reviewCheck()] },
  { key: 'system_problems', rules: [holdShared()], onByDefault: true },
  { key: 'keep_fresh', rules: [refreshOnLanding], onByDefault: true },
];
