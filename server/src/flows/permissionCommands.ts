import { z } from 'zod';
import {
  answeredAsks, createPermissionRule, getAgent, getAsk, getPermissionRule, getProject, getTask, livePermissionRules, openAsks, revokePermissionRule, setPermissionRule, templateRulesOf, unaskedAsks,
  ASK_CHOICES, RULE_EFFECTS, RULE_PLACES, RULE_SCOPES, type Ask, type PermissionRule,
} from '../db.js';
import { announce } from '../platform/bus.js';
import { CommandError, define, isPerson, mayManage, personOf, type Actor } from '../platform/command.js';
import { m } from '../platform/i18n.js';
import { askKindIds, ruleMatchShape } from './askKinds.js';
import { answerAsk, optionsOf, patternsOf, personKey } from './asks.js';
import { reasonOf, type AskReason } from './askReason.js';
import { applyTemplate, replaceTemplateRules, templateRules } from './permissionTemplates.js';
import { isPreset, PERMISSION_TEMPLATES } from '../shapes/permissionTemplates.shared.js';
import { readJson } from '../platform/stored.js';

const MAX_NOTE_CHARS = 4_000;
const MAX_PATTERN_CHARS = 1_000;
const MAX_RISK_CHARS = 300;
const seenShape = z.record(z.string(), z.unknown());

export interface AskShown extends Omit<Ask, 'options' | 'patterns' | 'input'> { options: string[]; patterns: string[]; reason: AskReason }
export const askShown = (ask: Ask): AskShown => {
  const { options: _options, patterns: _patterns, input: _input, ...rest } = ask;
  return { ...rest, options: optionsOf(ask), patterns: patternsOf(ask), reason: reasonOf(ask) };
};

const kindName = z.string().refine((kind) => askKindIds().includes(kind), { message: 'unknown kind' });
const patternShape = z.string().trim().min(1).max(MAX_PATTERN_CHARS);
const noteShape = z.string().trim().max(MAX_NOTE_CHARS);
const riskShape = z.string().trim().max(MAX_RISK_CHARS);
const ruleFields = {
  pattern: patternShape,
  match: ruleMatchShape.nullish(),
  effect: z.enum(RULE_EFFECTS),
  place: z.enum(RULE_PLACES).default('any'),
  note: noteShape.default(''),
  risk: riskShape.default(''),
  remember: z.boolean().default(true),
};
const ruleChange = {
  pattern: patternShape.optional(), match: ruleMatchShape.nullish(), effect: z.enum(RULE_EFFECTS).optional(), place: z.enum(RULE_PLACES).optional(),
  note: noteShape.optional(), risk: riskShape.optional(), remember: z.boolean().optional(),
};

function mayChange(rule: Pick<PermissionRule, 'scope' | 'scope_id'>, actor: Actor): void {
  if (!isPerson(actor) && actor.kind !== 'lead') throw new CommandError('forbidden', m().ask.onlyPerson);
  if (rule.scope === 'person' && rule.scope_id === personKey(personOf(actor)?.id)) return;
  if (!mayManage(actor)) throw new CommandError('forbidden', m().permissionNeedsManage);
}
const changed = (projectId: string) => announce({ type: 'asks', project_id: projectId });

export const askAnswer = define({
  name: 'ask.answer',
  effect: 'write',
  lead: 'never',
  description: 'Answer a question DuckDock put to a person about what an agent wants to do: run a command, use a tool, reach a host, edit a path, or go on after repeated refusals. choice is one of the options of that question: once, task (for this task), session (for this conversation or folder session), project (a rule for the project, with the pattern DuckDock worked out), always (a rule for the person who answers), refuse (note goes back to the agent), stop. A rule made by an answer never overrides a rule that denies.',
  input: z.object({ id: z.string(), choice: z.enum(ASK_CHOICES), note: z.string().trim().max(MAX_NOTE_CHARS).default('') }),
  run: (input, actor): AskShown => askShown(answerAsk(input.id, input.choice, input.note, actor)),
});

function ofProject(projectId: string | undefined) {
  return (rule: PermissionRule) => {
    if (!projectId) return true;
    if (rule.scope === 'project') return rule.scope_id === projectId;
    return !rule.ask_id || getAsk(rule.ask_id)?.project_id === projectId;
  };
}
export const permissionList = define({
  name: 'permission.list',
  effect: 'read',
  description: 'What agents are allowed to do and what they asked: the open questions, the answered ones with who answered and how, and the rules in force with where each came from (a template, a person, an answer). Give project_id to keep to one project.',
  input: z.object({ project_id: z.string().optional() }),
  run: (input) => ({
    open: openAsks().filter((ask) => !input.project_id || ask.project_id === input.project_id).map(askShown),
    answered: answeredAsks().filter((ask) => !input.project_id || ask.project_id === input.project_id).map(askShown),
    unasked: unaskedAsks().filter((ask) => !input.project_id || ask.project_id === input.project_id).map((ask) => ({ ...askShown(ask), seen: readJson(ask.input, seenShape, {}) })),
    rules: livePermissionRules().filter(ofProject(input.project_id)),
    template: input.project_id ? getProject(input.project_id)?.permission_template ?? '' : '',
  }),
});

export const permissionTemplates = define({
  name: 'permission.templates',
  effect: 'read',
  description: 'The shipped rule sets (presets) a project, an agent or a task can use: read (agents only read; pages and web search open), ask (every command but reading goes through a person), auto (work inside the sandbox, pages and web search run without asking; pushes, secrets, publishing, leaving the working copy and the shell reaching unlisted hosts still ask) and full (fewer questions, any host). Each with every rule it holds, to look at or copy.',
  input: z.object({}),
  run: () => PERMISSION_TEMPLATES.map((id) => ({ id, rules: templateRules(id).map((rule) => ({ ...rule, risk: rule.risk ? m()[rule.risk] : '' })) })),
});

const presetTarget = z.object({ project_id: z.string().optional(), agent_id: z.string().optional(), task_id: z.string().optional() });
type PresetTarget = z.infer<typeof presetTarget>;
function ownerOf(input: PresetTarget): { scope: 'project' | 'agent' | 'task'; id: string } {
  if (!input.project_id && input.agent_id && !input.task_id) {
    if (!getAgent(input.agent_id)) throw new CommandError('not_found', m().agentMissing);
    return { scope: 'agent', id: input.agent_id };
  }
  if (!input.project_id || !getProject(input.project_id)) throw new CommandError('not_found', m().projectMissing);
  if (input.task_id) {
    if (getTask(input.task_id)?.project_id !== input.project_id) throw new CommandError('not_found', m().taskNotFound);
    return { scope: 'task', id: input.task_id };
  }
  if (input.agent_id) {
    if (!getAgent(input.agent_id)) throw new CommandError('not_found', m().agentMissing);
    return { scope: 'agent', id: input.agent_id };
  }
  return { scope: 'project', id: input.project_id };
}
const presetAt = (scope: 'project' | 'agent' | 'task', id: string): string => templateRulesOf(scope, id).find((rule) => isPreset(rule.template))?.template ?? '';

export const permissionTemplateApply = define({
  name: 'permission.template_apply',
  effect: 'write',
  lead: 'draft',
  description: 'Give a project, an agent (agent_id, in every project; project_id may be left out) or one task of a project (task_id) the rules of a shipped preset: read, ask, auto or full (see permission.templates). The rules an earlier preset gave the same owner are replaced; the rules people added stay. The preset of a task wins over its agent\'s, which wins over the project\'s. An empty template takes an agent or a task back to the preset above it. Changing it needs the right to manage the project. The hard floor applies whatever the preset.',
  input: presetTarget.extend({ template: z.enum(['', ...PERMISSION_TEMPLATES]) }),
  run: (input, actor) => {
    const owner = ownerOf(input);
    mayChange({ scope: owner.scope === 'agent' ? 'workspace' : 'project', scope_id: input.project_id ?? '' }, actor);
    const by = personOf(actor)?.name ?? m().operator;
    if (owner.scope === 'project' && !input.template) throw new CommandError('invalid', m().presetNeeded);
    const rules = owner.scope === 'project' && input.template ? applyTemplate(owner.id, input.template, by) : replaceTemplateRules(owner, input.template || '', input.template ? templateRules(input.template) : [], by);
    changed(input.project_id ?? '');
    return { template: input.template, rules };
  },
});

export const permissionPresets = define({
  name: 'permission.presets',
  effect: 'read',
  description: 'Which preset holds for a project, one of its agents and one of its tasks: the preset each of them was given, empty when it follows the one above. The narrowest given one is what a run of that task uses.',
  input: presetTarget,
  run: (input) => {
    ownerOf(input);
    return { project: input.project_id ? presetAt('project', input.project_id) : '', agent: input.agent_id ? presetAt('agent', input.agent_id) : '', task: input.task_id ? presetAt('task', input.task_id) : '' };
  },
});

export const permissionRuleSet = define({
  name: 'permission.rule_set',
  effect: 'write',
  lead: 'draft',
  description: 'Add a rule for what agents may do. kind: command, tool, host, search, edit, app or one a plugin adds. pattern: for a command the words it starts with and * for any further words (git push *), for an edit a path glob, for a host a name or *.domain, for search the query or any for every search (web search in a project open only to its list of addresses), for a tool a name with *; * alone is the default for the kind. effect: allow, ask or deny; deny anywhere wins, then ask, then allow. place: any, inside (the isolated box) or outside. scope: workspace, person (your own), project, step, agent, task or session, with scope_id naming it.',
  input: z.object({ kind: kindName, scope: z.enum(RULE_SCOPES), scope_id: z.string().default(''), ...ruleFields }),
  run: (input, actor): PermissionRule => {
    const scopeId = input.scope === 'person' ? personKey(personOf(actor)?.id) : input.scope === 'workspace' ? '' : input.scope_id;
    if (input.scope !== 'workspace' && !scopeId) throw new CommandError('invalid', m().permissionScopeNeeded);
    mayChange({ scope: input.scope, scope_id: scopeId }, actor);
    const rule = createPermissionRule({
      kind: input.kind, pattern: input.pattern, match: input.match ? JSON.stringify(input.match) : '', effect: input.effect, place: input.place, scope: input.scope, scope_id: scopeId,
      origin: 'set', template: '', category: '', risk: input.risk, remember: input.remember ? 1 : 0, once: 0, note: input.note, by: personOf(actor)?.name ?? m().operator, ask_id: null,
    });
    changed(input.scope === 'project' ? scopeId : '');
    return rule;
  },
});

function ruleOf(id: string, actor: Actor): PermissionRule {
  const rule = getPermissionRule(id);
  if (!rule || rule.revoked_at) throw new CommandError('not_found', m().permissionRuleMissing);
  mayChange(rule, actor);
  return rule;
}

export const permissionRuleUpdate = define({
  name: 'permission.rule_update',
  effect: 'write',
  lead: 'draft',
  description: 'Change a rule: its pattern, effect, place, note or risk line. Only what is given changes.',
  input: z.object({ id: z.string(), ...ruleChange }),
  run: (input, actor): PermissionRule => {
    const rule = ruleOf(input.id, actor);
    const { id: _id, match, remember, ...rest } = input;
    setPermissionRule(rule.id, { ...Object.fromEntries(Object.entries(rest).filter(([, value]) => value !== undefined)), ...(match !== undefined ? { match: match ? JSON.stringify(match) : '' } : {}), ...(remember !== undefined ? { remember: remember ? 1 : 0 } : {}) });
    changed(rule.scope === 'project' ? rule.scope_id : '');
    return getPermissionRule(rule.id) ?? rule;
  },
});

export const permissionRuleRevoke = define({
  name: 'permission.rule_revoke',
  effect: 'write',
  lead: 'ask',
  description: 'Take a rule out of force. It stays in the record with who revoked it and when; a rule an answer made links back to that answer.',
  input: z.object({ id: z.string() }),
  run: (input, actor) => {
    const rule = ruleOf(input.id, actor);
    revokePermissionRule(rule.id, personOf(actor)?.name ?? m().operator);
    changed(rule.scope === 'project' ? rule.scope_id : '');
    return { ok: true };
  },
});
