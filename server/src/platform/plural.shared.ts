export type PluralForms = Partial<Record<Intl.LDMLPluralRule, string>> & { other: string };

const rules = new Map<string, Intl.PluralRules>();
const rulesOf = (locale: string): Intl.PluralRules => {
  const known = rules.get(locale);
  if (known) return known;
  const made = new Intl.PluralRules(locale);
  rules.set(locale, made);
  return made;
};

export const pluralWord = (locale: string, n: number, forms: PluralForms): string => forms[rulesOf(locale).select(n)] ?? forms.other;
export const counted = (locale: string, n: number, forms: PluralForms): string => `${n} ${pluralWord(locale, n, forms)}`;
