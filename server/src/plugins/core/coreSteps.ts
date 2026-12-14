import { STEP } from '../../shapes/steps.shared.js';
import { MERGE_METHODS } from '../../platform/merge.shared.js';
import { ACTION_INPUT } from '../../services/services.shared.js';
import { COMBINE, NO, ELSE } from '../../shapes/condition.shared.js';
import { PERFORMER } from '../../shapes/performers.shared.js';
import { PASS } from '../../shapes/pipeline.shared.js';
import { JOIN_GATHERS, JOIN_CONFLICT, JOIN_FILES, JOIN_RETURN, JOIN_SWITCH, JOIN_WAITS } from '../../shapes/join.shared.js';
import { definePlugin } from '../plugin.js';
import { EVIDENCE_KIND } from '../../flows/evidence.js';
import { WATCH_DEFAULTS, WATCH_SETTINGS } from '../../shapes/pullWatch.shared.js';
import type { StepOutcome, StepSetting, StepType } from '../../flows/stepRegistry.js';

const NEXT: StepOutcome = { id: PASS, to: 'next' };
const SWITCH = ['on', 'off'] as const;
const MERGE_SETTINGS: StepSetting[] = [
  { id: 'into', pick: 'branch' }, { id: 'merge_method', choices: MERGE_METHODS, fallback: 'merge' }, { id: 'merge_title', values: true }, { id: 'merge_body', long: true, values: true },
  { id: 'merge_sync', choices: SWITCH, fallback: 'on' }, { id: 'merge_cleanup', choices: SWITCH, fallback: 'off' },
];
const JOIN_SETTINGS: StepSetting[] = [
  { id: 'wait', choices: JOIN_WAITS, fallback: 'all' }, { id: 'gather', choices: JOIN_GATHERS, fallback: 'list' }, { id: 'blind', choices: JOIN_SWITCH, fallback: 'off' },
  { id: 'returns', choices: JOIN_SWITCH, fallback: 'off' }, { id: 'files', choices: JOIN_FILES, fallback: 'apart' }, { id: 'ask', long: true, values: true },
];
const KNOWLEDGE_TOOLS = ['memory_outline', 'memory_edit_section', 'memory_save'];
const FAILED: StepOutcome = { id: 'fail', to: 'author', rework: true, failure: true };

const DECISION_NAMES: StepSetting[] = [
  { id: 'form', pick: 'form' },
  { id: 'accept', words: {
    ru: { label: 'Название решения «принять»', hint: 'Что написано на кнопке, которой человек пропускает задачу дальше. Пусто: «Принять».', example: 'Одобрить релиз' },
    en: { label: 'Name of the accepting decision', hint: 'What the button that lets the task go on says. Empty: "Accept".', example: 'Approve the release' },
  } },
  { id: 'back', words: {
    ru: { label: 'Название решения «вернуть»', hint: 'Что написано на кнопке, которой человек возвращает задачу с замечанием. Пусто: «Вернуть с замечанием».', example: 'Отклонить' },
    en: { label: 'Name of the returning decision', hint: 'What the button that sends the task back with a remark says. Empty: "Return with a remark".', example: 'Reject' },
  } },
  { id: 'criteria', pick: 'checks' }, { id: 'criteria_combine', choices: COMBINE, fallback: 'all' }, { id: 'criteria_block', choices: SWITCH, fallback: 'off' },
];

const WATCH_STEP_SETTINGS: StepSetting[] = [
  { id: WATCH_SETTINGS.days, fallback: WATCH_DEFAULTS.days }, { id: WATCH_SETTINGS.pushes, fallback: WATCH_DEFAULTS.pushes },
  { id: WATCH_SETTINGS.protectedFiles, long: true, fallback: WATCH_DEFAULTS.protectedFiles }, { id: WATCH_SETTINGS.toPerson, long: true, fallback: WATCH_DEFAULTS.toPerson },
  { id: WATCH_SETTINGS.flaky, long: true, fallback: WATCH_DEFAULTS.flaky }, { id: WATCH_SETTINGS.never, long: true }, { id: WATCH_SETTINGS.repeats, fallback: WATCH_DEFAULTS.repeats },
];

const CORE_STEP_TYPES: StepType[] = [
  { id: STEP.work, performer: PERFORMER.agent, section: 'agents', records: [EVIDENCE_KIND.goals], timed: true, settings: [{ id: 'output', pick: 'form' }, { id: 'doubt', choices: SWITCH, fallback: 'off' }, { id: 'marks', choices: SWITCH, fallback: 'off' }, { id: 'lessons', choices: SWITCH, fallback: 'on' }], outcomes: [NEXT] },
  { id: STEP.review, performer: PERFORMER.agent, section: 'agents', records: [EVIDENCE_KIND.review], readOnly: true, timed: true, needsProof: true, outcomes: [NEXT, { id: 'changes', to: 'author', rework: true }] },
  { id: STEP.knowledge, performer: PERFORMER.agent, section: 'agents', readOnly: true, timed: true, how: 'knowledgeHow', ask: 'knowledgeAsk', tools: KNOWLEDGE_TOOLS, outcomes: [NEXT] },
  { id: STEP.check, idles: true, performer: PERFORMER.dock, section: 'checks', records: [EVIDENCE_KIND.check], standard: 'after-work', timed: true, proves: true, outcomes: [NEXT, FAILED] },
  { id: STEP.human, performer: PERFORMER.human, section: 'people', standard: 'last', needsProof: true, settings: DECISION_NAMES, outcomes: [NEXT, { id: 'changes', to: 'start' }] },
  { id: STEP.command, performer: PERFORMER.dock, section: 'checks', timed: true, proves: true, settings: [{ id: 'command', required: true }], outcomes: [NEXT, FAILED] },
  { id: STEP.model, performer: PERFORMER.dock, section: 'checks', timed: true, proves: true, settings: [{ id: 'folder', required: true }], outcomes: [NEXT, FAILED] },
  { id: STEP.environment, idles: true, performer: PERFORMER.dock, section: 'checks', outcomes: [NEXT, FAILED] },
  { id: STEP.merge, performer: PERFORMER.dock, section: 'git', standard: 'delivery', merges: true, delivers: true, needsProof: true, settings: MERGE_SETTINGS, outcomes: [NEXT, { id: 'conflict', to: 'author', rework: true }, FAILED] },
  { id: STEP.wait, performer: PERFORMER.dock, section: 'waiting', settings: [{ id: 'minutes' }, { id: 'until', values: true }], outcomes: [NEXT] },
  { id: STEP.push, performer: PERFORMER.dock, section: 'git', settings: [{ id: 'remote' }], outcomes: [NEXT] },
  { id: STEP.pull, performer: PERFORMER.dock, section: 'git', standard: 'pull-delivery', delivers: true, settings: [{ id: 'remote' }, { id: 'into', pick: 'branch' }, { id: 'pull_title', values: true }, { id: 'pull_body', long: true, values: true }, { id: 'pull_draft', choices: SWITCH, fallback: 'off' }], outcomes: [NEXT] },
  { id: STEP.watch, performer: PERFORMER.dock, section: 'git', settings: WATCH_STEP_SETTINGS, outcomes: [NEXT, { id: 'fix', to: 'author', rework: true }] },
  { id: STEP.checks, performer: PERFORMER.dock, section: 'checks', timed: true, proves: true, outcomes: [NEXT, FAILED] },
  { id: STEP.service, performer: PERFORMER.dock, section: 'services', inputs: ACTION_INPUT, settings: [{ id: 'connection', required: true, pick: 'service' }, { id: 'action', required: true, pick: 'action' }], timed: true, outcomes: [NEXT, FAILED] },
  { id: STEP.own, performer: PERFORMER.dock, section: 'services', inputs: ACTION_INPUT, settings: [{ id: 'run', required: true, pick: 'command' }], outcomes: [NEXT] },
  { id: STEP.request, performer: PERFORMER.dock, section: 'services', settings: [{ id: 'connection', required: true, pick: 'service' }, { id: 'method', pick: 'method' }, { id: 'path', required: true, values: true }, { id: 'body', long: true, values: true }], outcomes: [NEXT] },
  { id: STEP.call, performer: PERFORMER.dock, section: 'pipelines', inputs: ACTION_INPUT, settings: [{ id: 'flow', required: true, pick: 'pipeline' }], outcomes: [NEXT, FAILED] },
  { id: STEP.each, performer: PERFORMER.dock, section: 'pipelines', inputs: ACTION_INPUT, settings: [{ id: 'flow', required: true, pick: 'pipeline' }, { id: 'list', required: true, values: true }, { id: 'item', required: true, pick: 'field' }], outcomes: [NEXT, FAILED] },
  { id: STEP.condition, performer: PERFORMER.dock, section: 'branching', settings: [{ id: 'checks', required: true, pick: 'checks' }, { id: 'combine', choices: COMBINE, fallback: 'all' }], outcomes: [NEXT, { id: NO, to: 'next' }] },
  { id: STEP.join, performer: PERFORMER.dock, section: 'branching', joins: true, settings: JOIN_SETTINGS, outcomes: [NEXT, { id: JOIN_RETURN, to: 'author', rework: true, when: { setting: 'returns', is: 'on' } }, { id: JOIN_CONFLICT, to: 'author', rework: true, when: { setting: 'files', is: 'together' } }] },
  { id: STEP.take, performer: PERFORMER.dock, section: 'git', takes: true, settings: [{ id: 'take', required: true, values: true }], outcomes: [NEXT, { id: JOIN_CONFLICT, to: 'author', rework: true }] },
  { id: STEP.switch, performer: PERFORMER.dock, section: 'branching', settings: [{ id: 'cases', required: true, pick: 'cases' }], outcomes: [{ id: ELSE, to: 'next' }] },
];

export const coreSteps = definePlugin({
  id: 'duckdock.steps',
  name: 'Step types',
  register(api) { for (const type of CORE_STEP_TYPES) api.step(type); },
});
