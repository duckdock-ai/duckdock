import { createPermissionRule, getProject, listProjects, revokePermissionRule, templateRulesOf, updateProject, type PermissionRuleFields, type RuleEffect, type RulePlace, type RuleScope } from '../db.js';
import { m } from '../platform/i18n.js';
import type { DenyKey as TextKey } from './commandFloor.js';
import { ANY, type RuleMatch } from './askKinds.js';
import { PRIVATE_NETWORK } from './policy.js';
import { CATALOGUE, EDIT_CATALOGUE, READ_ONLY_COMMANDS, RISK_CATEGORIES_TRUSTED, type CatalogueEntry, type EditEntry } from './catalogue.js';
import type { CommandMatch } from './commandMatch.js';
import { isPreset, type PermissionTemplate } from '../shapes/permissionTemplates.shared.js';

export const readOnlyRules = (): TemplateRule[] => READ_ONLY_COMMANDS.map(allowCommand);
export const DEFAULT_TEMPLATE: PermissionTemplate = 'auto';
export const PLAIN_FOLDER_TEMPLATE: PermissionTemplate = 'ask';
const REPLACED = 'template';
export const SESSION_MODE_TEMPLATE = 'here-';

export interface TemplateRule { kind: string; pattern: string; match?: RuleMatch; effect: RuleEffect; place: RulePlace; category: string; risk: TextKey | ''; remember: boolean }

const anyOf = (list: string[]) => (list.length > 1 ? `(${list.join(' | ')})` : list.join(''));
export const matchWords = (match: CommandMatch) => [anyOf(match.programs), ...(match.words ?? []).map(anyOf), ...(match.flags?.length ? [anyOf(match.flags)] : []), ...(match.text?.length ? [anyOf(match.text.map((one) => `"${one}"`))] : [])].join(' ');
function placesOf(inBox: RuleEffect, outside: RuleEffect): [RulePlace, RuleEffect][] {
  if (inBox === outside) return inBox === 'allow' ? [] : [['any', inBox]];
  return [['inside', inBox] as [RulePlace, RuleEffect], ['outside', outside] as [RulePlace, RuleEffect]].filter(([, effect]) => effect !== 'allow');
}
const catalogueRules = (entries: CatalogueEntry[]): TemplateRule[] => entries.flatMap((entry) =>
  placesOf(entry.inBox, entry.outside).map(([place, effect]) => ({ kind: 'command', pattern: matchWords(entry.match), match: entry.match, effect, place, category: entry.category, risk: entry.risk, remember: entry.remember })));
const editRules = (entries: EditEntry[]): TemplateRule[] => entries.flatMap((entry) =>
  entry.globs.flatMap((glob) => placesOf(entry.inBox, entry.outside).map(([place, effect]) => ({ kind: 'edit', pattern: glob, effect, place, category: entry.category, risk: entry.risk, remember: entry.remember }))));

const OPAQUE_RULE: TemplateRule = { kind: 'command', pattern: '(opaque)', match: { opaque: true }, effect: 'ask', place: 'outside', category: 'opaque', risk: 'riskOpaque', remember: false };
export const anyRule = (kind: string, effect: RuleEffect, risk: TextKey): TemplateRule => ({ kind, pattern: ANY, effect, place: 'any', category: 'default', risk, remember: true });
const PRIVATE_NETWORK_RULE: TemplateRule = { kind: 'host', pattern: PRIVATE_NETWORK, effect: 'deny', place: 'any', category: 'network', risk: 'riskPrivateNetwork', remember: false };
export const allowCommand = (match: CommandMatch): TemplateRule => ({ kind: 'command', pattern: matchWords(match), match, effect: 'allow', place: 'any', category: 'read-only', risk: '', remember: true });

const webReading = (): TemplateRule[] => [anyRule('page', 'allow', 'riskPageRead'), anyRule('search', 'allow', 'riskWebSearch')];
const askFirst = (shared: TemplateRule[]): TemplateRule[] => [...catalogueRules(CATALOGUE), ...shared, anyRule('command', 'ask', 'riskStrictCommand'), ...readOnlyRules(), anyRule('host', 'ask', 'riskHostNotListed')];

export function templateRules(template: PermissionTemplate): TemplateRule[] {
  const shared = [...editRules(EDIT_CATALOGUE), OPAQUE_RULE];
  switch (template) {
    case 'read': return [...askFirst(shared), anyRule('edit', 'deny', 'riskReadOnlySet'), ...webReading()];
    case 'ask': return askFirst(shared);
    case 'auto': return [...catalogueRules(CATALOGUE), ...shared, PRIVATE_NETWORK_RULE, anyRule('host', 'allow', 'riskHostNotListed'), ...webReading()];
    case 'full': return [...catalogueRules(CATALOGUE.filter((entry) => RISK_CATEGORIES_TRUSTED.includes(entry.category))), ...shared, anyRule('host', 'allow', 'riskHostNotListed'), ...webReading()];
    default: { const never: never = template; return never; }
  }
}

interface Owner { scope: RuleScope; id: string }
const rowOf = (rule: TemplateRule, owner: Owner, template: string, by: string): PermissionRuleFields => ({
  kind: rule.kind, pattern: rule.pattern, match: rule.match ? JSON.stringify(rule.match) : '', effect: rule.effect, place: rule.place, scope: owner.scope, scope_id: owner.id,
  origin: 'template', template, category: rule.category, risk: rule.risk ? m()[rule.risk] : '', remember: rule.remember ? 1 : 0, once: 0, note: '', by, ask_id: null,
});

export function replaceTemplateRules(owner: Owner, template: string, rules: TemplateRule[], by: string): number {
  const preset = isPreset(template) || !template;
  for (const rule of templateRulesOf(owner.scope, owner.id)) if (isPreset(rule.template) === preset) revokePermissionRule(rule.id, REPLACED);
  return rules.map((rule) => createPermissionRule(rowOf(rule, owner, template, by))).length;
}

export function applyTemplate(projectId: string, template: PermissionTemplate, by: string): number {
  const made = replaceTemplateRules({ scope: 'project', id: projectId }, template, templateRules(template), by);
  updateProject(projectId, { permission_template: template });
  return made;
}

export const templateOf = (projectId: string): string => getProject(projectId)?.permission_template ?? '';

const ruleKey = (rule: Pick<TemplateRule, 'kind' | 'pattern' | 'effect' | 'place'>, match: string) => `${rule.kind} ${rule.place} ${rule.effect} ${rule.pattern} ${match}`;
const wantedKey = (rule: TemplateRule) => ruleKey(rule, rule.match ? JSON.stringify(rule.match) : '');
const sameRules = (stored: string[], wanted: string[]) => stored.length === wanted.length && [...stored].sort().join('\n') === [...wanted].sort().join('\n');
function presetToSeed(projectId: string, kept: string): PermissionTemplate | null {
  const given = templateRulesOf('project', projectId).filter((rule) => isPreset(rule.template));
  const template = given[0]?.template ?? kept;
  const preset = isPreset(template) ? template : DEFAULT_TEMPLATE;
  return given.length && sameRules(given.map((rule) => ruleKey(rule, rule.match)), templateRules(preset).map(wantedKey)) ? null : preset;
}
export function seedTemplates(by: string): void {
  for (const project of listProjects()) {
    const preset = presetToSeed(project.id, project.permission_template);
    if (preset) applyTemplate(project.id, preset, by);
  }
}
