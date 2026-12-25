import { livePermissionRulesOf, liveTemplateRulesOf, permissionRuleUsed, revokePermissionRule, type PermissionRule, type RuleScope } from '../db.js';
import { isPreset } from '../shapes/permissionTemplates.shared.js';
import { m } from '../platform/i18n.js';
import { ANY, askKindNamed, type AskKind, type Where } from './askKinds.js';

export interface Scoped { project: string; person: string; step: string; agent: string; task: string; session: string }
export interface Asking { kind: string; subject: string; where: Where; scoped: Scoped; unmatchedAsks?: boolean }
export type Decision =
  | { effect: 'allow'; rule?: PermissionRule }
  | { effect: 'deny'; reason: string }
  | { effect: 'ask'; risk: string; patterns: string[] | null; rule: string | null };

const USED_ONCE = 'once';
const SCOPE_KEYS: [RuleScope, keyof Scoped | null][] = [['workspace', null], ['person', 'person'], ['project', 'project'], ['step', 'step'], ['agent', 'agent'], ['task', 'task'], ['session', 'session']];
export const scopesOf = (scoped: Scoped): { scope: RuleScope; id: string }[] =>
  SCOPE_KEYS.flatMap(([scope, key]) => (key === null ? [{ scope, id: '' }] : scoped[key] ? [{ scope, id: scoped[key] }] : []));

const isDefault = (rule: PermissionRule) => rule.pattern === ANY && !rule.match;
const placeFits = (rule: PermissionRule, where: Where) => rule.place === 'any' || (rule.place === 'inside') === where.boxed;
const denied = (rule: PermissionRule): Decision => ({ effect: 'deny', reason: rule.risk || rule.note || m().permissionRuleDenies(rule.pattern) });

interface Weighed { kind: AskKind; asking: Asking; rules: PermissionRule[] }
const touched = ({ kind, asking }: Weighed, rules: PermissionRule[]) => rules.filter((rule) => kind.touches(rule, asking.subject, asking.where));
const withEffect = (rules: PermissionRule[], effect: PermissionRule['effect']) => rules.filter((rule) => rule.effect === effect);

function asked(weighed: Weighed, rules: PermissionRule[]): Decision {
  const patterns = rules.some((rule) => !rule.remember) ? null : weighed.kind.patternsOf(weighed.asking.subject);
  const cause = rules.find((rule) => rule.risk) ?? rules[0];
  return { effect: 'ask', risk: cause?.risk ?? '', patterns, rule: cause?.id ?? null };
}

function standingDecision(weighed: Weighed): Decision | 'none' {
  const standing = weighed.rules.filter((rule) => !isDefault(rule) && rule.origin !== 'answer');
  const asks = touched(weighed, withEffect(standing, 'ask'));
  if (asks.length) return asked(weighed, asks);
  const allows = withEffect(standing, 'allow');
  if (allows.length && weighed.kind.covers(allows, weighed.asking.subject, weighed.asking.where)) {
    const used = touched(weighed, allows);
    for (const rule of used) permissionRuleUsed(rule.id);
    return used[0] ? { effect: 'allow', rule: used[0] } : { effect: 'allow' };
  }
  const defaults = touched(weighed, weighed.rules.filter(isDefault));
  const deny = withEffect(defaults, 'deny')[0];
  if (deny) return denied(deny);
  const ask = withEffect(defaults, 'ask');
  if (ask.length) return asked(weighed, ask);
  const allow = withEffect(defaults, 'allow')[0];
  if (!allow) return 'none';
  permissionRuleUsed(allow.id);
  return { effect: 'allow', rule: allow };
}

const PRESET_SCOPES: RuleScope[] = ['task', 'agent', 'step', 'project'];
const isPresetRule = (rule: PermissionRule) => rule.origin === 'template' && isPreset(rule.template);
export function presetOwner(scopes: { scope: RuleScope; id: string }[]): { scope: RuleScope; id: string } | null {
  const presets = liveTemplateRulesOf(scopes.filter((one) => PRESET_SCOPES.includes(one.scope))).filter(isPresetRule);
  for (const scope of PRESET_SCOPES) {
    const owner = scopes.find((one) => one.scope === scope);
    if (owner && presets.some((rule) => rule.scope === owner.scope && rule.scope_id === owner.id)) return owner;
  }
  return null;
}
const keptBy = (owner: { scope: RuleScope; id: string } | null) => (rule: PermissionRule) => !isPresetRule(rule) || (owner !== null && rule.scope === owner.scope && rule.scope_id === owner.id);

function settledByAnswer(weighed: Weighed, remembered: boolean): boolean {
  const answers = withEffect(weighed.rules.filter((rule) => rule.origin === 'answer' && !isDefault(rule)), 'allow');
  const exact = answers.find((rule) => rule.pattern === weighed.asking.subject);
  if (exact) {
    if (exact.once) revokePermissionRule(exact.id, USED_ONCE); else permissionRuleUsed(exact.id);
    return true;
  }
  const lasting = answers.filter((rule) => !rule.once);
  if (!remembered || !lasting.length || !weighed.kind.covers(lasting, weighed.asking.subject, weighed.asking.where)) return false;
  for (const rule of touched(weighed, lasting)) permissionRuleUsed(rule.id);
  return true;
}

export function decide(asking: Asking): Decision {
  const kind = askKindNamed(asking.kind);
  if (!kind) return { effect: 'ask', risk: m().permissionUnknownKind(asking.kind), patterns: null, rule: null };
  const scopes = scopesOf(asking.scoped);
  const rules = livePermissionRulesOf(asking.kind, scopes).filter(keptBy(presetOwner(scopes))).filter((rule) => placeFits(rule, asking.where));
  const weighed: Weighed = { kind, asking, rules };
  const deny = touched(weighed, withEffect(rules.filter((rule) => !isDefault(rule)), 'deny'))[0];
  if (deny) return denied(deny);
  const standing = standingDecision(weighed);
  if (standing === 'none' && kind.unmatched === 'allow' && !asking.unmatchedAsks) return { effect: 'allow' };
  const ask = standing === 'none' ? { effect: 'ask' as const, risk: kind.unmatchedRisk?.() ?? '', patterns: kind.patternsOf(asking.subject), rule: null } : standing;
  if (ask.effect !== 'ask') return ask;
  return settledByAnswer(weighed, ask.patterns !== null) ? { effect: 'allow' } : ask;
}
