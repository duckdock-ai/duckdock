import { z } from 'zod';
import { addRule, decisionsSince, evidenceKindByKey, getProject, getRule, projectEvidenceSince, removeRule, rulesOf, setEvidenceKind, setRule, updateProject, RULE_EVENTS, type Decision, type Rule } from '../db.js';
import { CommandError, define, isPerson, mayManage, type Actor } from '../platform/command.js';
import { m } from '../platform/i18n.js';
import { DAY_MS } from '../platform/units.js';
import { readJson } from '../platform/stored.js';
import { COMBINE, OPERATORS } from '../shapes/condition.shared.js';
import { projectGateOf } from '../projects/projectGate.js';
import { RISK_LEVELS } from '../projects/riskPaths.js';
import { EVIDENCE_KIND } from './evidence.js';
import { isTrustStep, RULE_COMMANDS, TRUST_STEPS, TRUST_TEMPLATES, type TrustStep } from './rules.js';

const STATS_DAYS = 30;
const NAME_CHARS = 80;
const RULES_MAX = 40;
const checkShape = z.object({ left: z.string(), operator: z.enum(OPERATORS), right: z.string() });
const wouldShape = z.array(z.string());
const levelShape = z.object({ level: z.enum(RISK_LEVELS).optional() });

function personOnly(actor: Actor): string {
  if (!isPerson(actor) || !mayManage(actor)) throw new CommandError('forbidden', m().trustPersonOnly);
  return actor.kind === 'operator' ? actor.person?.name ?? m().operator : actor.name;
}

const ruleOfStep = (projectId: string, step: TrustStep): Rule | undefined => rulesOf(projectId).find((rule) => rule.template === step);
const isOn = (rule: Rule | undefined): boolean => !!rule && rule.off === 0;

function blockDefaults(projectId: string): void {
  const project = getProject(projectId);
  if (!project || projectGateOf(project.gate).criteria.length) return;
  updateProject(projectId, { gate: JSON.stringify({ criteria: [{ left: '{{evidence.check.status}}', operator: 'equals', right: 'passed' }, { left: '{{evidence.risk.status}}', operator: 'equals', right: 'passed' }], combine: 'all', block: false }) });
}

function switchStep(projectId: string, step: TrustStep, on: boolean, by: string): void {
  const rule = ruleOfStep(projectId, step);
  const template = TRUST_TEMPLATES[step];
  if (rule) setRule(rule.id, { off: on ? 0 : 1, ...(on ? { turned_on_by: by } : {}) });
  else if (on) addRule({ project_id: projectId, template: step, name: m().trustNames[step], event: 'waits_for_person', checks: JSON.stringify(template.checks), combine: 'all', command: template.command, input: JSON.stringify(template.command ? { [template.command === 'task.approve' ? 'id' : 'task_id']: '{{task.id}}' } : {}), off: 0, turned_on_by: by });
  const risk = evidenceKindByKey(EVIDENCE_KIND.risk);
  if (step === 'risk' && risk) setEvidenceKind(risk.id, { off: on ? 0 : 1 });
  if (step === 'block' && on) blockDefaults(projectId);
}

export const trustSet = define({
  name: 'trust.set',
  effect: 'write',
  lead: 'never',
  description: 'Turn a step of the project\'s trust ladder on or off: risk (assess the risk of every task that waits for a person), block (hold every decision whose criteria are not met), auto_accept (accept a low-risk task that meets its criteria and delivers nothing), auto_merge (accept and so merge a low-risk task that meets its criteria and passed the check). A step turns on only after the one before it; turning one off turns off the ones after it. A person only.',
  input: z.object({ project_id: z.string(), step: z.enum(TRUST_STEPS), on: z.boolean() }),
  run: ({ project_id, step, on }, actor) => {
    const by = personOnly(actor);
    if (!getProject(project_id)) throw new CommandError('not_found', m().projectMissing);
    const at = TRUST_STEPS.indexOf(step);
    const before = TRUST_STEPS[at - 1];
    if (on && before && !isOn(ruleOfStep(project_id, before))) throw new CommandError('conflict', m().trustOrder(m().trustNames[before]));
    if (on) switchStep(project_id, step, true, by);
    else for (const later of TRUST_STEPS.slice(at)) if (ruleOfStep(project_id, later)) switchStep(project_id, later, false, by);
    return { ok: true };
  },
});

const accepted = (row: Decision) => row.decider_kind === 'person' && (row.kind === 'accepted' || row.kind === 'overridden');
const laterUndone = (row: Decision, all: Decision[]) => all.some((other) => other.task_id === row.task_id && other.kind === 'undone' && other.ts > row.ts);
function stepStats(step: TrustStep, rows: Decision[], projectId: string, since: number) {
  if (step === 'risk') {
    const levels = projectEvidenceSince(projectId, EVIDENCE_KIND.risk, since).map((row) => readJson(row.data, levelShape, {}).level ?? 'low');
    return { assessed: levels.length, low: levels.filter((one) => one === 'low').length, medium: levels.filter((one) => one === 'medium').length, high: levels.filter((one) => one === 'high').length };
  }
  const people = rows.filter(accepted);
  const would = people.filter((row) => readJson(row.would, wouldShape, []).includes(step));
  return { decided: people.length, would: would.length, undone: would.filter((row) => laterUndone(row, rows)).length, by_rule: rows.filter((row) => row.decider_kind === 'rule' && isTrustStep(step) && row.rule_id === ruleOfStep(projectId, step)?.id).length };
}

export const trustState = define({
  name: 'trust.state',
  effect: 'read',
  description: `The project's trust ladder: for each step whether it is on, who turned it on, whether it can be turned on now, and what the last ${STATS_DAYS} days say: how many tasks were assessed and at which risk, how many decisions people made, how many of them the step would have taken on its own, how many of those were later undone, and how many the rule took.`,
  input: z.object({ project_id: z.string() }),
  run: ({ project_id }) => {
    const since = Date.now() - STATS_DAYS * DAY_MS;
    const rows = decisionsSince(project_id, since);
    return TRUST_STEPS.map((step, at) => {
      const rule = ruleOfStep(project_id, step);
      const before = TRUST_STEPS[at - 1];
      return { step, on: isOn(rule), by: rule?.turned_on_by ?? '', can: !before || isOn(ruleOfStep(project_id, before)), stats: stepStats(step, rows, project_id, since), days: STATS_DAYS };
    });
  },
});

export const ruleList = define({
  name: 'rule.list',
  effect: 'read',
  description: 'The rules of a project: when (the event), the conditions over the task and its evidence, the command the rule runs as itself, and who turned it on.',
  input: z.object({ project_id: z.string() }),
  run: ({ project_id }) => rulesOf(project_id),
});

export const ruleSave = define({
  name: 'rule.save',
  effect: 'write',
  lead: 'draft',
  description: `Add or change a rule of a project: "when <event>, if <conditions>, run <command>". The event is ${RULE_EVENTS.join(', ')}; conditions are checks like a condition step's, over values such as {{evidence.check.status}}, {{evidence.risk.data.level}}, {{gate.state}} and {{task.delivers}}; the command is one of ${RULE_COMMANDS.join(', ')}, with an input whose values may hold {{task.id}}. The rule runs the command as itself, named with who turned it on, and every decision it makes goes into the decision log.`,
  input: z.object({
    project_id: z.string(), id: z.string().optional(), name: z.string().trim().min(1).max(NAME_CHARS),
    event: z.enum(RULE_EVENTS).default('waits_for_person'), checks: z.array(checkShape).default([]), combine: z.enum(COMBINE).default('all'),
    command: z.string(), input: z.record(z.string(), z.string()).default({}), off: z.boolean().default(false),
  }),
  run: (given, actor) => {
    const by = personOrLead(actor);
    if (!RULE_COMMANDS.includes(given.command)) throw new CommandError('invalid', m().ruleCommandRefused(given.command, RULE_COMMANDS.join(', ')));
    if (!given.id && rulesOf(given.project_id).length >= RULES_MAX) throw new CommandError('conflict', m().rulesTooMany(RULES_MAX));
    const fields = { name: given.name, event: given.event, checks: JSON.stringify(given.checks), combine: given.combine, command: given.command, input: JSON.stringify(given.input), off: given.off ? 1 : 0, turned_on_by: by };
    if (!given.id) return addRule({ project_id: given.project_id, template: '', ...fields });
    const rule = getRule(given.id);
    if (!rule || rule.project_id !== given.project_id) throw new CommandError('not_found', m().ruleMissing);
    return setRule(rule.id, fields);
  },
});

function personOrLead(actor: Actor): string {
  if (actor.kind === 'lead' && actor.behalf) return actor.behalf.name;
  return personOnly(actor);
}

export const ruleRemove = define({
  name: 'rule.remove',
  effect: 'destructive',
  description: 'Remove a rule of a project. A step of the trust ladder is turned off with trust.set instead.',
  input: z.object({ id: z.string() }),
  run: ({ id }, actor) => {
    personOnly(actor);
    const rule = getRule(id);
    if (!rule) throw new CommandError('not_found', m().ruleMissing);
    if (rule.template) throw new CommandError('conflict', m().ruleIsLadder);
    removeRule(id);
    return { ok: true };
  },
});
