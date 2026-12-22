import { z } from 'zod';
import type { Ask, AskChoice, PermissionRule } from '../db.js';
import type { Actor } from '../platform/command.js';
import { m } from '../platform/i18n.js';
import { readJson } from '../platform/stored.js';
import { commandAllowedBy, commandPatterns, commandTouchedBy, pathPatternMatches, toolPatternMatches, type CommandMatcher } from './commandPatterns.js';
import { TARGET_CLASSES, type CommandMatch } from './commandMatch.js';
import { opaqueCommand } from './catalogue.js';
import { unknownProgram } from './commandFloor.js';
import { hostRuleMatches } from './policy.js';

export interface Where { folder: string; boxed: boolean }
export interface AskKind {
  id: string;
  touches: (rule: PermissionRule, subject: string, where: Where) => boolean;
  covers: (rules: PermissionRule[], subject: string, where: Where) => boolean;
  patternsOf: (subject: string) => string[] | null;
  unmatched: 'allow' | 'ask';
  unmatchedRisk?: () => string;
  answered?: (ask: Ask, choice: AskChoice, actor: Actor) => void;
}

export const ANY = '*';
export const ANY_SEARCH = 'any';
const OPAQUE = z.object({ opaque: z.literal(true) });
const words = z.array(z.string().min(1));
export const commandMatchShape = z.object({
  programs: words.min(1),
  words: z.array(words.min(1)).optional(),
  exact: z.boolean().optional(),
  noOperands: z.boolean().optional(),
  printsLines: z.boolean().optional(),
  flags: words.optional(),
  values: words.optional(),
  without: words.optional(),
  globalWithout: words.optional(),
  settings: words.optional(),
  target: z.enum(TARGET_CLASSES).optional(),
  text: words.optional(),
  textWithout: words.optional(),
  pipedTo: words.optional(),
}) satisfies z.ZodType<CommandMatch>;
export const ruleMatchShape = z.union([OPAQUE, commandMatchShape]);
export type RuleMatch = z.infer<typeof ruleMatchShape>;

const anyOf = (rule: PermissionRule) => rule.pattern === ANY && !rule.match;
const nullableMatch = ruleMatchShape.nullable();
const matchOf = (rule: PermissionRule): RuleMatch | null => (rule.match ? readJson(rule.match, nullableMatch, null) : null);
const isOpaque = (subject: string) => opaqueCommand(subject) || unknownProgram(subject);
function matcherOf(rule: PermissionRule): CommandMatcher | 'opaque' | null {
  if (!rule.match) return rule.pattern;
  const match = matchOf(rule);
  if (!match) return null;
  return 'opaque' in match ? 'opaque' : match;
}

const commandKind: AskKind = {
  id: 'command',
  touches: (rule, subject, where) => {
    if (anyOf(rule)) return true;
    const matcher = matcherOf(rule);
    if (matcher === 'opaque') return isOpaque(subject);
    return matcher !== null && commandTouchedBy([matcher], subject, where);
  },
  covers: (rules, subject, where) => {
    if (rules.some(anyOf)) return true;
    const matchers = rules.map(matcherOf).filter((one): one is CommandMatcher => one !== null && one !== 'opaque');
    return matchers.length > 0 && commandAllowedBy(matchers, subject, where);
  },
  patternsOf: (subject) => (isOpaque(subject) ? null : commandPatterns(subject)),
  unmatched: 'allow',
};

function simpleKind(id: string, matches: (pattern: string, subject: string) => boolean, unmatched: Pick<AskKind, 'unmatched' | 'unmatchedRisk'> = { unmatched: 'allow' }): AskKind {
  const touches = (rule: PermissionRule, subject: string) => anyOf(rule) || matches(rule.pattern, subject);
  return { id, touches, covers: (rules, subject) => rules.some((rule) => touches(rule, subject)), patternsOf: (subject) => [subject], ...unmatched };
}

const kinds = new Map<string, AskKind>();
export function registerAskKind(kind: AskKind): void {
  kinds.set(kind.id, kind);
}
export const askKindNamed = (id: string): AskKind | undefined => kinds.get(id);
export const askKindIds = (): string[] => [...kinds.keys()];

registerAskKind(commandKind);
registerAskKind(simpleKind('edit', pathPatternMatches));
registerAskKind(simpleKind('host', (pattern, subject) => hostRuleMatches(subject, pattern), { unmatched: 'ask', unmatchedRisk: () => m().riskHostNotListed }));
registerAskKind(simpleKind('page', (pattern, subject) => hostRuleMatches(subject, pattern), { unmatched: 'ask', unmatchedRisk: () => m().riskPageNotListed }));
registerAskKind({ ...simpleKind('search', (pattern, subject) => pattern === ANY_SEARCH || pattern === subject, { unmatched: 'ask', unmatchedRisk: () => m().riskWebSearch }), patternsOf: () => [ANY_SEARCH] });
registerAskKind(simpleKind('tool', toolPatternMatches));
registerAskKind(simpleKind('app', toolPatternMatches, { unmatched: 'ask' }));
registerAskKind({ id: 'pause', touches: () => false, covers: () => false, patternsOf: () => null, unmatched: 'ask' });
