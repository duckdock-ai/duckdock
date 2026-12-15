import { getPermissionRule, getProject, type Ask, type PermissionRule, type RuleScope } from '../db.js';
import { m } from '../platform/i18n.js';
import { ANY } from './askKinds.js';
import { SESSION_MODE_TEMPLATE } from './permissionTemplates.js';
import type { AskReason } from './askReason.shared.js';

export type { AskReason } from './askReason.shared.js';

const PAUSE = 'pause';
const OPAQUE = 'opaque';
const SHOWN_SCOPES: RuleScope[] = ['workspace', 'person', 'project'];
const word = (words: Record<string, string>, key: string) => words[key] ?? key;

function textOf(rule: PermissionRule, ask: Ask): string {
  const because = m().ask.because;
  const place = word(because.places, rule.place);
  if (rule.template.startsWith(SESSION_MODE_TEMPLATE)) return because.mode(word(because.modes, rule.template.slice(SESSION_MODE_TEMPLATE.length)));
  if (rule.origin !== 'template') return because.setBy(rule.pattern, rule.by, place);
  const set = word(because.sets, rule.template || (getProject(ask.project_id)?.permission_template ?? ''));
  if (rule.pattern === ANY && !rule.match) return because.setDefault(set, place);
  return rule.category === OPAQUE ? because.opaque(set, place) : because.fromSet(rule.pattern, set, place);
}

export function reasonOf(ask: Ask): AskReason {
  if (ask.kind === PAUSE) return { text: m().ask.because.paused(ask.subject.split('\n').length), rule_id: null };
  const rule = ask.cause_rule_id ? getPermissionRule(ask.cause_rule_id) : undefined;
  if (!rule) return { text: m().ask.because.noRule, rule_id: null };
  return { text: textOf(rule, ask), rule_id: SHOWN_SCOPES.includes(rule.scope) && !rule.revoked_at ? rule.id : null };
}
