export type PluralForms = Partial<Record<Intl.LDMLPluralRule, string>> & { other: string };

const rules = new Map<string, Intl.PluralRules>();
const rulesOf = (locale: string, type: Intl.PluralRuleType = 'cardinal'): Intl.PluralRules => {
  const key = `${locale}:${type}`;
  const known = rules.get(key);
  if (known) return known;
  const made = new Intl.PluralRules(locale, { type });
  rules.set(key, made);
  return made;
};

export const pluralWord = (locale: string, n: number, forms: PluralForms): string => forms[rulesOf(locale).select(n)] ?? forms.other;
export const ordinal = (locale: string, n: number, suffixes: PluralForms): string => `${n}${suffixes[rulesOf(locale, 'ordinal').select(n)] ?? suffixes.other}`;
export const counted = (locale: string, n: number, forms: PluralForms): string => `${n} ${pluralWord(locale, n, forms)}`;
