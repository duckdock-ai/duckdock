import { KEPT_BRANCH, KEPT_BRANCH_SETTING } from '../../shapes/keptBranch.shared.js';
import { STEP } from '../../shapes/steps.shared.js';
import { MERGE_METHODS } from '../../platform/merge.shared.js';
import { ACTION_INPUT } from '../../services/services.shared.js';
import { COMBINE, NO, ELSE } from '../../shapes/condition.shared.js';
import { PERFORMER } from '../../shapes/performers.shared.js';
import { PASS } from '../../shapes/pipeline.shared.js';
import { JOIN_GATHERS, JOIN_CONFLICT, JOIN_FILES, JOIN_RETURN, JOIN_SWITCH, JOIN_WAITS } from '../../shapes/join.shared.js';
import { EVIDENCE_KIND } from '../../shapes/evidence.shared.js';
import { DECISION_DEFAULTS, DECISION_SETTINGS } from '../../shapes/decisions.shared.js';
import { WATCH_DEFAULTS, WATCH_SETTINGS, WATCH_UNTIL } from '../../shapes/pullWatch.shared.js';
import { MERGE_THROUGH } from '../../hosting/pullMerge.js';
import type { StepOutcome, StepSetting, StepType } from '../../flows/stepRegistry.js';

const NEXT: StepOutcome = { id: PASS, to: 'next' };
const SWITCH = ['on', 'off'] as const;
const REMOTE: StepSetting = { id: 'remote', does: 'The git remote; empty means origin.' };
const MERGE_SETTINGS: StepSetting[] = [
  { id: 'into', pick: 'branch', does: 'The branch the work goes into; empty means the base branch.' },
  { id: 'merge_method', choices: MERGE_METHODS, fallback: 'merge', does: 'How the branch goes in: a merge commit, one squashed commit, the commits rebased one by one, or fast-forward only.' },
  { id: 'merge_title', values: true, does: 'The commit title; values such as {{report}} can be inserted.' },
  { id: 'merge_body', long: true, values: true, does: 'The commit text; values can be inserted.' },
  { id: 'merge_sync', choices: SWITCH, fallback: 'on', does: 'Bring the target into the task branch and run the project check again before merging.' },
  { id: 'merge_through', choices: MERGE_THROUGH, fallback: MERGE_THROUGH[0], does: 'branch: DuckDock merges the branch itself; pull: the service merges the task\'s open pull request, and only at the exact head the task checked, so a push from elsewhere stops it.' },
  { id: 'merge_cleanup', choices: SWITCH, fallback: 'off', does: 'Remove the working copy and the branch after the merge, when nothing unsaved is left.' },
];
const JOIN_SETTINGS: StepSetting[] = [
  { id: 'wait', choices: JOIN_WAITS, fallback: 'all', does: 'Wait for all branches, or go on with the first to arrive and stop the others.' },
  { id: 'gather', choices: JOIN_GATHERS, fallback: 'list', does: 'Pass the branches on as a list in order, or by fields: every output field becomes the list of the branches\' values.' },
  { id: 'blind', choices: JOIN_SWITCH, fallback: 'off', does: 'on: shuffle the branches and label them A, B, C without step or agent names, so the next steps judge them blind.' },
  { id: 'returns', choices: JOIN_SWITCH, fallback: 'off', does: 'on: when a branch arrives by a returning outcome (a reviewer asked for changes), send the work back to the author with all the remarks.' },
  { id: 'files', choices: JOIN_FILES, fallback: 'apart', does: 'apart: changes stay in the branches\' git branches for a later take step; together: merge them all into the task, with the outcome conflict when they clash.' },
  { id: 'ask', long: true, values: true, does: 'A text for the next steps, placed before the joined results.' },
];
const DECISION_SOURCES: StepSetting[] = [
  { id: DECISION_SETTINGS.pages, long: true, fallback: DECISION_DEFAULTS.pages, does: 'The kinds of confirmed Knowledge pages that count as decisions, one per line. A page an agent wrote counts only once a person confirmed it.' },
  { id: DECISION_SETTINGS.records, long: true, fallback: DECISION_DEFAULTS.records, does: 'The files of the repository that hold decisions, as path patterns, one per line, read as of the base branch so a change cannot rewrite the decision it is checked against.' },
];
const KNOWLEDGE_TOOLS = ['memory_outline', 'memory_edit_section', 'memory_save'];
const FAILED: StepOutcome = { id: 'fail', to: 'author', rework: true, failure: true };

const DECISION_NAMES: StepSetting[] = [
  { id: 'decider', pick: 'decider', does: 'Who decides at this step: empty for anyone in the project, role:<role id> for the people of a role, person:<person id> for one person. Only they accept or return the task here, and it waits in their For me.', words: {
    en: { label: 'Who decides', hint: 'Only these people accept or return the task at this step, and it waits in their For me. Empty: anyone in the project.', example: 'The Reviewers role' },
  } },
  { id: 'form', pick: 'form', does: 'A decision form: fields the person fills in when accepting, which later steps read.' },
  { id: 'accept', does: 'The name of the accepting button.', words: {
    en: { label: 'Name of the accepting decision', hint: 'What the button that lets the task go on says. Empty: "Accept".', example: 'Approve the release' },
  } },
  { id: 'back', does: 'The name of the returning button.', words: {
    en: { label: 'Name of the returning decision', hint: 'What the button that sends the task back with a remark says. Empty: "Return with a remark".', example: 'Reject' },
  } },
  { id: 'criteria', pick: 'checks', does: 'The decision criteria: checks over the evidence and the task\'s values, such as {{evidence.check.status}} equals passed, that must hold to accept; without the evidence a criterion is not met.' },
  { id: 'criteria_combine', choices: COMBINE, fallback: 'all', does: 'Whether every criterion must hold or any one.' },
  { id: 'criteria_block', choices: SWITCH, fallback: 'off', does: 'on: the task cannot be accepted while the criteria do not hold, unless a person accepts anyway with a reason.' },
  { id: KEPT_BRANCH_SETTING, choices: KEPT_BRANCH, fallback: KEPT_BRANCH[0], does: 'snapshot: when nothing is delivered after this step, accepting removes the task branch and keeps a snapshot of the work for 30 days; keep leaves the branch.' },
];

const WATCH_STEP_SETTINGS: StepSetting[] = [
  { id: WATCH_SETTINGS.days, fallback: WATCH_DEFAULTS.days, does: 'How many days to watch the pull request.' },
  { id: WATCH_SETTINGS.pushes, fallback: WATCH_DEFAULTS.pushes, does: 'Fixes per problem; after that the problem goes to a person with what was tried.' },
  { id: WATCH_SETTINGS.protectedFiles, long: true, fallback: WATCH_DEFAULTS.protectedFiles, does: 'Path patterns, one per line, that change only with a person\'s word; the watch never touches them.' },
  { id: WATCH_SETTINGS.toPerson, long: true, fallback: WATCH_DEFAULTS.toPerson, does: 'Lines of "reason | comment or check | pattern"; a match goes to a person, not to the worker.' },
  { id: WATCH_SETTINGS.flaky, long: true, fallback: WATCH_DEFAULTS.flaky, does: 'Patterns in a failed check\'s log that make it worth a re-run instead of a fix.' },
  { id: WATCH_SETTINGS.never, long: true, does: 'Commands the worker must not run while watching, one per line, added to merge, approve, auto-merge and force-push.' },
  { id: WATCH_SETTINGS.until, choices: WATCH_UNTIL, fallback: WATCH_UNTIL[0], does: 'merged: watch until the pull request is merged or closed; green: go on once the checks are green on the head and nothing waits for a fix, so that later steps can refresh and merge it.' },
  { id: WATCH_SETTINGS.repeats, fallback: WATCH_DEFAULTS.repeats, does: 'In how many pull requests a remark of one kind must come before the event review.repeated.' },
];

const CHECKS_SETTINGS: StepSetting[] = [
  { id: 'checks_scope', choices: ['required', 'all'], fallback: 'required', does: 'required: wait for the checks the branch protection and rulesets of the target branch require; all: every check of the commit.' },
  { id: 'checks_without_rules', choices: ['all', 'hold'], fallback: 'all', does: 'When the target branch requires no checks: all waits for every check; hold stops and asks the person.' },
];
const CHECKS: StepSetting = { id: 'checks', required: true, pick: 'checks', does: 'Rows of value, comparison, against, over the task, its start form and earlier steps.' };
const FLOW = (does: string): StepSetting => ({ id: 'flow', required: true, pick: 'pipeline', does });
const CONNECTION: StepSetting = { id: 'connection', required: true, pick: 'service', does: 'A shared service connection, or @author:<service> for the task author\'s own.' };

export const CORE_STEP_TYPES: StepType[] = [
  { id: STEP.work, does: 'An agent changes code in the task\'s working copy; it is the author that rework returns to.', performer: PERFORMER.agent, section: 'agents', records: [EVIDENCE_KIND.goals], timed: true, settings: [
    { id: 'output', pick: 'form', does: 'Named fields the agent must hand over at the end; later steps read them.' },
    { id: 'doubt', choices: SWITCH, fallback: 'off', does: 'on: a separate agent with an empty context challenges the change before the agent may hand in.' },
    { id: 'marks', choices: SWITCH, fallback: 'off', does: 'on: the report must say what is not done, what changed on the way and what is not checked.' },
    { id: 'lessons', choices: SWITCH, fallback: 'on', does: 'After long work a separate review moves what it taught into the project skills; off for small edits.' },
  ], outcomes: [NEXT] },
  { id: STEP.review, does: 'An agent reads the change and gives a verdict: pass, or changes back to the author.', performer: PERFORMER.agent, section: 'agents', records: [EVIDENCE_KIND.review], readOnly: true, timed: true, needsProof: true, outcomes: [NEXT, { id: 'changes', to: 'author', rework: true }] },
  { id: STEP.decisions, does: 'An agent checks the change against the project\'s documented decisions (confirmed Knowledge pages and the decision files of the repository) and names each one it breaks, with the file, the lines and why; it passes when it breaks none. A project without decisions passes with no decisions recorded and no model run.', performer: PERFORMER.agent, section: 'agents', records: [EVIDENCE_KIND.decisions], readOnly: true, timed: true, needsProof: true, ask: 'decisionsAsk', settings: DECISION_SOURCES, outcomes: [NEXT, { id: 'changes', to: 'author', rework: true }] },
  { id: STEP.knowledge, does: 'An agent compares the project knowledge with what was done and proposes updates that land when the task is accepted.', performer: PERFORMER.agent, section: 'agents', readOnly: true, timed: true, how: 'knowledgeHow', ask: 'knowledgeAsk', tools: KNOWLEDGE_TOOLS, outcomes: [NEXT] },
  { id: STEP.check, does: 'DuckDock runs the project\'s check command in the working copy; a failure goes back to the author.', idles: true, performer: PERFORMER.dock, runsChecks: true, section: 'checks', records: [EVIDENCE_KIND.check], standard: 'after-work', timed: true, proves: true, outcomes: [NEXT, FAILED] },
  { id: STEP.human, does: 'The task waits for a person to accept it or return it with a remark.', performer: PERFORMER.human, section: 'people', standard: 'last', needsProof: true, settings: DECISION_NAMES, outcomes: [NEXT, { id: 'changes', to: 'start' }] },
  { id: STEP.command, does: 'DuckDock runs the given command in the working copy; exit code 0 goes on.', performer: PERFORMER.dock, runsChecks: true, section: 'checks', timed: true, proves: true, settings: [{ id: 'command', required: true, does: 'The command to run, for example bun test.' }], outcomes: [NEXT, FAILED] },
  { id: STEP.model, does: 'A model check: tries every order of events of the TLA+ models and shows where the code breaks its own rules.', performer: PERFORMER.dock, section: 'checks', timed: true, proves: true, settings: [{ id: 'folder', required: true, does: 'The repository folder whose .model.json files are checked.' }], outcomes: [NEXT, FAILED] },
  { id: STEP.environment, does: 'DuckDock refreshes the project\'s environments and waits until they answer.', idles: true, performer: PERFORMER.dock, section: 'checks', outcomes: [NEXT, FAILED] },
  { id: STEP.sync, does: 'DuckDock brings the branch the task will merge into into the task branch; when that branch moved, it runs the project check again. A conflict or a red check goes back to the author with the files and the tasks that landed on them.', performer: PERFORMER.dock, runsChecks: true, section: 'git', standard: 'before-person', timed: true, outcomes: [NEXT, { id: 'conflict', to: 'author', rework: true }, FAILED] },
  { id: STEP.merge, does: 'DuckDock merges the task branch into the target branch, after bringing the target in and checking again.', performer: PERFORMER.dock, runsChecks: true, section: 'git', standard: 'delivery', merges: true, delivers: true, needsProof: true, settings: MERGE_SETTINGS, outcomes: [NEXT, { id: 'conflict', to: 'author', rework: true }, FAILED] },
  { id: STEP.wait, does: 'The task waits some minutes or until a time, holding no slot, and goes on by itself.', performer: PERFORMER.dock, section: 'waiting', settings: [{ id: 'minutes', does: 'How long to wait, up to seven days.' }, { id: 'until', values: true, does: 'A date and time to wait until, or a value of the task.' }], outcomes: [NEXT] },
  { id: STEP.push, does: 'DuckDock pushes the base branch to a remote.', performer: PERFORMER.dock, section: 'git', settings: [REMOTE], outcomes: [NEXT] },
  { id: STEP.pull, does: 'DuckDock pushes the task branch and opens a pull request, or updates the open one; when the task author may not write to a GitHub repository, the branch goes to their fork and the pull request comes from it.', performer: PERFORMER.dock, section: 'git', standard: 'pull-delivery', delivers: true, settings: [
    REMOTE,
    { id: 'into', pick: 'branch', does: 'The branch the pull request targets; empty means the base branch.' },
    { id: 'pull_title', values: true, does: 'The pull request title; empty means the task title.' },
    { id: 'pull_body', long: true, values: true, does: 'The pull request description; empty means the task description.' },
    { id: 'pull_branch', values: true, does: 'The branch the pull request comes from, such as chore/release-{{task.inputs.version}}; empty means the task branch.' },
    { id: 'pull_draft', choices: SWITCH, fallback: 'off', does: 'on: open the pull request as a draft.' },
  ], outcomes: [NEXT] },
  { id: STEP.watch, does: 'DuckDock keeps the open pull request healthy until it is merged, closed or the days run out: re-runs flaky checks, sends failures and remarks to the worker, merges the base in; it never merges, approves or force-pushes.', performer: PERFORMER.dock, section: 'git', settings: WATCH_STEP_SETTINGS, outcomes: [NEXT, { id: 'fix', to: 'author', rework: true }] },
  { id: STEP.checks, does: 'DuckDock waits for the CI checks of the task\'s pull request on the exact commit the task pushed; by default only the checks the branch rules require, so an optional check that fails does not fail the task; a required failure goes back to the worker.', performer: PERFORMER.dock, section: 'checks', timed: true, proves: true, settings: CHECKS_SETTINGS, outcomes: [NEXT, FAILED] },
  { id: STEP.refresh, records: [EVIDENCE_KIND.fresh], does: 'DuckDock merges the current target branch into the task branch, pushes it to the pull request and waits for the CI checks on that new head; it passes only when the checks are green on a head that contains the current target, and merges again when the target moves meanwhile. A conflict goes back to the worker with the files; a required failure goes back to the worker.', performer: PERFORMER.dock, section: 'git', timed: true, proves: true, settings: CHECKS_SETTINGS, outcomes: [NEXT, { id: 'conflict', to: 'author', rework: true }, FAILED] },
  { id: STEP.fresh, does: 'A gate checked by code before a merge: DuckDock fetches the target branch and passes only when the pull request head is the commit the task made, contains the current target, and its CI checks are green. It changes nothing; otherwise it goes out by stale, which should lead to a refresh step.', performer: PERFORMER.dock, section: 'checks', records: [EVIDENCE_KIND.fresh], settings: CHECKS_SETTINGS, outcomes: [NEXT, { id: 'stale', to: 'author', rework: true }] },
  { id: STEP.service, does: 'DuckDock does a ready action in a connected service, such as a comment, an issue or a workflow run.', performer: PERFORMER.dock, section: 'services', inputs: ACTION_INPUT, settings: [CONNECTION, { id: 'action', required: true, pick: 'action', does: 'The action of that service; its fields follow.' }], timed: true, outcomes: [NEXT, FAILED] },
  { id: STEP.own, does: 'DuckDock runs one of its own commands, as a button or a form would.', performer: PERFORMER.dock, section: 'services', inputs: ACTION_INPUT, settings: [{ id: 'run', required: true, pick: 'command', does: 'The command to run; its fields follow.' }], outcomes: [NEXT] },
  { id: STEP.request, does: 'DuckDock sends a connected service a request signed with its stored key.', performer: PERFORMER.dock, section: 'services', settings: [CONNECTION, { id: 'method', pick: 'method', does: 'The HTTP method; empty means GET.' }, { id: 'path', required: true, values: true, does: 'A path on the service, starting with /.' }, { id: 'body', long: true, values: true, does: 'The request body, JSON.' }], outcomes: [NEXT] },
  { id: STEP.call, does: 'DuckDock runs another pipeline as a child task and waits for it.', performer: PERFORMER.dock, section: 'pipelines', inputs: ACTION_INPUT, settings: [FLOW('The pipeline to call; the fields of its start form follow.')], outcomes: [NEXT, FAILED] },
  { id: STEP.each, does: 'DuckDock runs another pipeline once per item of a list and waits for all of them.', performer: PERFORMER.dock, section: 'pipelines', inputs: ACTION_INPUT, settings: [FLOW('The pipeline to run per item.'), { id: 'list', required: true, values: true, does: 'The list: a start form list, a JSON list from a step, or text by commas or lines.' }, { id: 'item', required: true, pick: 'field', does: 'The start form field of the called pipeline that gets the item.' }], outcomes: [NEXT, FAILED] },
  { id: STEP.condition, does: 'DuckDock compares values and goes on by pass (yes) or no.', performer: PERFORMER.dock, section: 'branching', settings: [CHECKS, { id: 'combine', choices: COMBINE, fallback: 'all', does: 'Whether every check must hold or any one.' }], outcomes: [NEXT, { id: NO, to: 'next' }] },
  { id: STEP.join, does: 'Where the branches of a fork meet: a list in next starts the branches, and the join gathers their results and passes them on.', performer: PERFORMER.dock, section: 'branching', joins: true, settings: JOIN_SETTINGS, outcomes: [NEXT, { id: JOIN_RETURN, to: 'author', rework: true, when: { setting: 'returns', is: 'on' } }, { id: JOIN_CONFLICT, to: 'author', rework: true, when: { setting: 'files', is: 'together' } }] },
  { id: STEP.take, does: 'DuckDock merges one branch a join kept apart, chosen later, into the task\'s working copy.', performer: PERFORMER.dock, section: 'git', takes: true, settings: [{ id: 'take', required: true, values: true, does: 'The label of a branch of an earlier join (A, B…) or a git branch name.' }], outcomes: [NEXT, { id: JOIN_CONFLICT, to: 'author', rework: true }] },
  { id: STEP.switch, does: 'DuckDock takes the first branch whose checks fit, otherwise else.', performer: PERFORMER.dock, section: 'branching', settings: [{ id: 'cases', required: true, pick: 'cases', does: 'The branches, each a way out with its own checks.' }], outcomes: [{ id: ELSE, to: 'next' }] },
];
