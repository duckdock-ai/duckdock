interface Step { from: string; to: string; label: string }
interface Region { steps: Step[] }
export interface StepKey { key: string; text: string }

const LETTERS = 26;
const FIRST_LETTER = 65;
const KEY_JOIN = ', ';

export function letterOf(index: number): string {
  const tail = String.fromCharCode(FIRST_LETTER + (index % LETTERS));
  return index < LETTERS ? tail : `${letterOf(Math.floor(index / LETTERS) - 1)}${tail}`;
}

export function keyedSteps<R extends Region>(regions: R[], join: string): { regions: R[]; keys: StepKey[] } {
  const said = (step: Step) => step.label.split(join).map((part) => part.trim()).filter(Boolean);
  const counts = new Map<string, number>();
  for (const region of regions) for (const step of region.steps) for (const text of said(step)) counts.set(text, (counts.get(text) ?? 0) + 1);
  if (![...counts.values()].some((n) => n > 1)) return { regions, keys: [] };
  const keys = [...counts.keys()].map((text, i) => ({ key: letterOf(i), text }));
  const keyOf = new Map(keys.map((one) => [one.text, one.key]));
  return { regions: regions.map((region) => ({ ...region, steps: region.steps.map((step) => ({ ...step, label: said(step).map((text) => keyOf.get(text) ?? text).join(KEY_JOIN) })) })), keys };
}
