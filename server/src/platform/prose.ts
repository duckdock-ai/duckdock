import { m } from './i18n.js';

export const PROSE_RULE_IDS = ['P1', 'P2', 'P3', 'P4', 'P5', 'P6', 'P7'] as const;
export type ProseRule = (typeof PROSE_RULE_IDS)[number];
export interface ProseFinding { rule: ProseRule; excerpt: string }

const FILLER = /\b(seamless(?:ly)?|robust|leverag(?:e|es|ed|ing)|delv(?:e|es|ing)|crucial|comprehensive|cutting[- ]edge|game[- ]chang(?:er|ing)|state[- ]of[- ]the[- ]art|unlock(?:s|ing)? the power|elevat(?:e|es|ing)|empower(?:s|ing)?)\b|бесшовн\p{L}*|передов\p{L}* решени\p{L}*|раскры\p{L}* потенциал/giu;
const NOT_JUST = /\bnot (?:just|only|merely) [^.,;]{1,60}, but\b|(?<!\p{L})не просто [^.,;]{1,60}, а(?!\p{L})|(?<!\p{L})не только [^.,;]{1,60}, но и(?!\p{L})/giu;
const VAGUE = /\b(?:significantly|dramatically|greatly|much) (?:faster|better|smaller|slower)\b|(?<!\p{L})значительно (?:быстрее|лучше|меньше)(?!\p{L})/giu;
const EXCERPT_CHARS = 60;
const MAX_FINDINGS = 7;

const CHECKS: [ProseRule, RegExp][] = [['P3', FILLER], ['P4', NOT_JUST], ['P2', VAGUE]];

export function proseFindings(text: string): ProseFinding[] {
  return CHECKS.flatMap(([rule, pattern]) => [...text.matchAll(pattern)].map((found) => ({ rule, excerpt: found[0].slice(0, EXCERPT_CHARS) }))).slice(0, MAX_FINDINGS);
}

export const proseRulesText = (): string => [m().proseRulesTitle, ...PROSE_RULE_IDS.map((id) => `${id}. ${m().proseRules[id]}`)].join('\n');
