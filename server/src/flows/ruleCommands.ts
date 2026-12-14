import { z } from 'zod';
import { addRule, addRuleSet, clearSetRules, decisionsSince, getProject, getRule, getRuleSet, removeRule, removeRuleSet, removeRulesFromSet, ruleSetList, rulesOf, rulesOfSet, setRule, setRuleSet, shippedSet, type Decision, type Rule, type RuleSet } from '../db.js';
import { commandNamed, commands, CommandError, define, isPerson, mayManage, type Actor } from '../platform/command.js';
import { m } from '../platform/i18n.js';
import { DAY_MS } from '../platform/units.js';
import { readJson } from '../platform/stored.js';
import { checksOf, COMBINE, OPERATORS } from '../shapes/condition.shared.js';
import { eventFields, isTaskEvent, TASK_EVENT_NAMES, TASK_EVENTS } from '../shapes/taskEvents.shared.js';
import { EVENT_VALUE } from '../shapes/stepValues.shared.js';
import { knownPlace } from './stepText.js';
import { ruleInput } from './rules.js';
import { shippedSets, type RuleTemplate } from './shippedRuleSets.js';
import { ON_BY_DEFAULT } from '../shapes/ruleDefaults.shared.js';

const REPORT_DAYS = 30;
const REPORT_DAYS_MAX = 365;
const NAME_CHARS = 80;
const ABOUT_CHARS = 400;
const RULES_MAX = 40;
const SETS_MAX = 40;
const CHECKS_MAX = 12;
const PLACES = /\{\{([^{}]+)\}\}/g;
const checkShape = z.object({ left: z.string(), operator: z.enum(OPERATORS), right: z.string() });
const wouldShape = z.array(z.string());
const eventShape = z.string().refine(isTaskEvent, { message: 'not an event of rule.events' });

function personOnly(actor: Actor): string {
  if (!isPerson(actor) || !mayManage(actor)) throw new CommandError('forbidden', m().rulesPersonOnly);
  return actor.kind === 'operator' ? actor.person?.name ?? m().operator : actor.name;
}
function personOrLead(actor: Actor): string {
  if (actor.kind === 'lead' && actor.behalf) return actor.behalf.name;
  return personOnly(actor);
}

export const shownRule = (rule: Rule) => ({ ...rule, name: rule.name || m().shippedRuleName(rule.shipped), checks: checksOf(rule.checks), input: ruleInput(rule), decides: rule.decides === 1, off: rule.off === 1 });
export const shownSet = (set: RuleSet) => ({ ...set, name: set.name || m().shippedSetName(set.shipped), about: set.about || m().shippedSetAbout(set.shipped), shipped: set.shipped, rules: rulesOfSet(set.id).map(shownRule) });

interface RuleDraft { name: string; event: string; checks: { left: string; operator: string; right: string }[]; combine: string; command: string; input: Record<string, string>; decides: boolean }
function placesOf(draft: RuleDraft): string[] {
  const texts = [...draft.checks.flatMap((check) => [check.left, check.right]), ...Object.values(draft.input)];
  return texts.flatMap((text) => [...text.matchAll(PLACES)].map((found) => (found[1] ?? '').trim()));
}
const knownFor = (event: string) => (key: string): boolean => (key.startsWith(`${EVENT_VALUE}.`) ? eventFields(event).includes(key.slice(EVENT_VALUE.length + 1)) : knownPlace(key));

export function ruleProblem(draft: RuleDraft): string | null {
  const named = commandNamed(draft.command);
  if (!named || named.rules === 'never') return m().ruleCommandRefused(draft.command);
  if (named.rules === 'decides' && !draft.decides) return m().ruleMustDecide(draft.command);
  const unknown = placesOf(draft).find((key) => !knownFor(draft.event)(key));
  return unknown ? m().rulePlaceUnknown(unknown) : null;
}

const rowOf = (draft: RuleDraft, position: number) => ({ name: draft.name, event: draft.event, checks: JSON.stringify(draft.checks), combine: draft.combine, command: draft.command, input: JSON.stringify(draft.input), decides: draft.decides ? 1 : 0, position });
const draftOf = (rule: Rule): RuleDraft => ({ name: rule.name, event: rule.event, checks: checksOf(rule.checks), combine: rule.combine, command: rule.command, input: ruleInput(rule), decides: rule.decides === 1 });
const templateDraft = (template: RuleTemplate): RuleDraft => ({ ...template, name: '' });

export function seedRuleSets(): void {
  for (const template of shippedSets()) {
    const set = shippedSet(template.key) ?? addRuleSet({ shipped: template.key, name: '', about: '' });
    clearSetRules(set.id);
    template.rules.forEach((rule, position) => addRule({ project_id: null, set_id: set.id, from_set: '', shipped: rule.key, off: 0, turned_on_by: '', ...rowOf(templateDraft(rule), position) }));
  }
}

export const ruleEvents = define({
  name: 'rule.events',
  effect: 'read',
  description: 'The events a rule can start on, each with the fields it carries, read in conditions and inputs as {{event.<field>}}.',
  input: z.object({}),
  run: () => TASK_EVENT_NAMES.map((name) => ({ name, fields: [...TASK_EVENTS[name]] })),
});

export const ruleCommands = define({
  name: 'rule.commands',
  effect: 'read',
  description: 'The commands a rule may run: every command that says so for itself, the ones of plugins too. "decides" marks a decision that is a person\'s: a rule runs it only when the rule explicitly allows decisions.',
  input: z.object({}),
  run: () => commands().filter((one) => one.rules !== 'never').map(({ name, description, rules }) => ({ name, description, decides: rules === 'decides' })),
});

export const ruleList = define({
  name: 'rule.list',
  effect: 'read',
  description: 'The rules of a project, or of a set of rules (set_id), in the order they run: when (the event), the conditions, the command the rule runs as itself with its input, whether it may decide for a person, and who turned it on.',
  input: z.object({ project_id: z.string().optional(), set_id: z.string().optional() }),
  run: ({ project_id, set_id }) => {
    if (set_id) return rulesOfSet(set_id).map(shownRule);
    if (!project_id) throw new CommandError('invalid', m().ruleNeedsOwner);
    return rulesOf(project_id).map(shownRule);
  },
});

const ownerOf = (given: { project_id?: string | undefined; set_id?: string | undefined }): { project_id: string | null; set_id: string | null } => {
  if (given.project_id) { if (!getProject(given.project_id)) throw new CommandError('not_found', m().projectMissing); return { project_id: given.project_id, set_id: null }; }
  const set = given.set_id ? getRuleSet(given.set_id) : undefined;
  if (!set) throw new CommandError('invalid', m().ruleNeedsOwner);
  if (set.shipped) throw new CommandError('conflict', m().ruleSetShipped);
  return { project_id: null, set_id: set.id };
};
const ownedRules = (owner: { project_id: string | null; set_id: string | null }): Rule[] => (owner.project_id ? rulesOf(owner.project_id) : rulesOfSet(owner.set_id ?? ''));

export const ruleSave = define({
  name: 'rule.save',
  effect: 'write',
  lead: 'draft',
  description: `Add or change a rule of a project (project_id) or of a set of rules (set_id): "when <event>, if <conditions>, run <command> with <input>". The event is one of rule.events (${TASK_EVENT_NAMES.join(', ')}); conditions are checks like a condition step's over the task's values ({{task.status}}, {{task.delivers}}, {{task.has.<step kind>}}, {{gate.state}}, {{evidence.<kind>.status}}, {{evidence.<kind>.data.<field>}}) and the event's fields ({{event.<field>}}); the command is one of rule.commands, its input values may hold the same values. A command that decides for a person runs only with decides: true. Rules run in the order of position. The rule runs the command as itself, named with the person who turned it on, and the task's feed and the decision log say so.`,
  input: z.object({
    project_id: z.string().optional(), set_id: z.string().optional(), id: z.string().optional(), name: z.string().trim().min(1).max(NAME_CHARS),
    event: eventShape, checks: z.array(checkShape).max(CHECKS_MAX).default([]), combine: z.enum(COMBINE).default('all'),
    command: z.string(), input: z.record(z.string(), z.string()).default({}), decides: z.boolean().default(false), position: z.number().int().min(0).optional(), off: z.boolean().default(false),
  }),
  run: (given, actor) => {
    const by = given.set_id ? personOnly(actor) : personOrLead(actor);
    const owner = ownerOf(given);
    const problem = ruleProblem(given);
    if (problem) throw new CommandError('invalid', problem);
    const owned = ownedRules(owner);
    const fields = { ...rowOf(given, given.position ?? owned.length), off: given.off ? 1 : 0, turned_on_by: owner.project_id ? by : '' };
    if (!given.id) {
      if (owned.length >= RULES_MAX) throw new CommandError('conflict', m().rulesTooMany(RULES_MAX));
      return shownRule(addRule({ ...owner, from_set: '', shipped: '', ...fields }));
    }
    const rule = owned.find((one) => one.id === given.id);
    if (!rule) throw new CommandError('not_found', m().ruleMissing);
    const saved = setRule(rule.id, { ...fields, position: given.position ?? rule.position });
    return saved ? shownRule(saved) : null;
  },
});

export const ruleRemove = define({
  name: 'rule.remove',
  effect: 'destructive',
  description: 'Remove a rule of a project or of a set a person made. The rules of a set DuckDock ships stay; copy the set to change them.',
  input: z.object({ id: z.string() }),
  run: ({ id }, actor) => {
    personOnly(actor);
    const rule = getRule(id);
    if (!rule) throw new CommandError('not_found', m().ruleMissing);
    if (rule.set_id && getRuleSet(rule.set_id)?.shipped) throw new CommandError('conflict', m().ruleSetShipped);
    removeRule(id);
    return { ok: true };
  },
});

const laterUndone = (row: Decision, all: Decision[]) => all.some((other) => other.task_id === row.task_id && other.kind === 'undone' && other.ts > row.ts);
const byPeople = (row: Decision) => row.decider_kind === 'person';

export const ruleReport = define({
  name: 'rule.report',
  effect: 'read',
  description: 'What the decision log of a project says over a number of days: how many decisions there were of each kind and by whom, and for each rule how many decisions it took, how many of the people\'s acceptances it would have taken on its own, and how many of those were later undone. Use it to judge a rule before turning it on.',
  input: z.object({ project_id: z.string(), days: z.number().int().min(1).max(REPORT_DAYS_MAX).default(REPORT_DAYS) }),
  run: ({ project_id, days }) => {
    const rows = decisionsSince(project_id, Date.now() - days * DAY_MS);
    const kinds = Object.fromEntries([...new Set(rows.map((row) => `${row.decider_kind}:${row.kind}`))].map((key) => [key, rows.filter((row) => `${row.decider_kind}:${row.kind}` === key).length]));
    const people = rows.filter(byPeople);
    const ruled = rulesOf(project_id).map((rule) => {
      const would = people.filter((row) => readJson(row.would, wouldShape, []).includes(rule.id));
      return { id: rule.id, name: rule.name, took: rows.filter((row) => row.rule_id === rule.id).length, people: people.length, would: would.length, undone: would.filter((row) => laterUndone(row, rows)).length };
    });
    return { days, decisions: rows.length, kinds, rules: ruled };
  },
});

export const ruleSetsList = define({
  name: 'rule_set.list',
  effect: 'read',
  description: 'The sets of rules: the ones DuckDock ships (solo, team, many projects) and the ones people made, each with its rules. A set is only data: rules made of the same events, conditions and commands a person can use. A shipped set can be viewed and copied; a copy can be changed and used in a project.',
  input: z.object({}),
  run: () => ruleSetList().map(shownSet),
});

export const ruleSetSave = define({
  name: 'rule_set.save',
  effect: 'write',
  description: 'Make a set of rules, or rename one a person made.',
  input: z.object({ id: z.string().optional(), name: z.string().trim().min(1).max(NAME_CHARS), about: z.string().trim().max(ABOUT_CHARS).default('') }),
  run: ({ id, name, about }, actor) => {
    personOnly(actor);
    if (!id) {
      if (ruleSetList().length >= SETS_MAX) throw new CommandError('conflict', m().ruleSetsTooMany(SETS_MAX));
      return shownSet(addRuleSet({ shipped: '', name, about }));
    }
    const set = getRuleSet(id);
    if (!set) throw new CommandError('not_found', m().ruleSetMissing);
    if (set.shipped) throw new CommandError('conflict', m().ruleSetShipped);
    const saved = setRuleSet(id, { name, about });
    return saved ? shownSet(saved) : null;
  },
});

const copyRules = (from: Rule[], owner: { project_id: string | null; set_id: string | null; from_set: string }, by: string, start: number): void => {
  from.forEach((rule, at) => addRule({ ...owner, shipped: '', off: 0, turned_on_by: by, ...rowOf({ ...draftOf(rule), name: shownRule(rule).name }, start + at) }));
};

export function applyDefaultRules(projectId: string): void {
  const sets = shippedSets().filter((template) => template.onByDefault).flatMap((template) => { const set = shippedSet(template.key); return set ? [set] : []; });
  for (const set of sets) copyRules(rulesOfSet(set.id), { project_id: projectId, set_id: null, from_set: set.id }, ON_BY_DEFAULT, rulesOf(projectId).length);
}

export const ruleSetCopy = define({
  name: 'rule_set.copy',
  effect: 'write',
  description: 'Copy a set of rules, a shipped one too, into a new set a person can change.',
  input: z.object({ id: z.string(), name: z.string().trim().max(NAME_CHARS).optional() }),
  run: ({ id, name }, actor) => {
    personOnly(actor);
    const set = getRuleSet(id);
    if (!set) throw new CommandError('not_found', m().ruleSetMissing);
    if (ruleSetList().length >= SETS_MAX) throw new CommandError('conflict', m().ruleSetsTooMany(SETS_MAX));
    const shown = shownSet(set);
    const copy = addRuleSet({ shipped: '', name: name || m().ruleSetCopyName(shown.name), about: shown.about });
    copyRules(rulesOfSet(set.id), { project_id: null, set_id: copy.id, from_set: '' }, '', 0);
    return shownSet(copy);
  },
});

export const ruleSetApply = define({
  name: 'rule_set.apply',
  effect: 'write',
  description: 'Use a set of rules in a project: its rules are copied into the project, turned on and signed with the person, after the rules the project already has. Rules copied from the same set before are replaced. Each copy is then the project\'s own rule.',
  input: z.object({ set_id: z.string(), project_id: z.string() }),
  run: ({ set_id, project_id }, actor) => {
    const by = personOnly(actor);
    const set = getRuleSet(set_id);
    if (!set) throw new CommandError('not_found', m().ruleSetMissing);
    if (!getProject(project_id)) throw new CommandError('not_found', m().projectMissing);
    const from = rulesOfSet(set.id);
    const problem = from.map((rule) => ruleProblem(draftOf(rule))).find((one) => one !== null);
    if (problem) throw new CommandError('invalid', problem);
    removeRulesFromSet(project_id, set.id);
    const kept = rulesOf(project_id);
    if (kept.length + from.length > RULES_MAX) throw new CommandError('conflict', m().rulesTooMany(RULES_MAX));
    const start = kept.reduce((most, rule) => Math.max(most, rule.position + 1), 0);
    copyRules(from, { project_id, set_id: null, from_set: set.id }, by, start);
    return rulesOf(project_id).map(shownRule);
  },
});

export const ruleSetRemove = define({
  name: 'rule_set.remove',
  effect: 'destructive',
  description: 'Remove a set of rules a person made. Projects keep the rules they copied from it.',
  input: z.object({ id: z.string() }),
  run: ({ id }, actor) => {
    personOnly(actor);
    const set = getRuleSet(id);
    if (!set) throw new CommandError('not_found', m().ruleSetMissing);
    if (set.shipped) throw new CommandError('conflict', m().ruleSetShipped);
    removeRuleSet(id);
    return { ok: true };
  },
});
