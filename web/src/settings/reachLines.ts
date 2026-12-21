export interface Reach { part: 'skills' | 'commands' | 'agents' | 'hooks' | 'mcp'; runtimes: string[]; event?: string }
export interface ReachWords { runtimes: Record<string, string>; reachParts: Record<Reach['part'], string>; reachPartsInList: Record<Reach['part'], string>; allWorkEverywhere(parts: string): string; worksEverywhere(part: string): string; worksOn(part: string, runtimes: string): string; hookOnlyOn(event: string, runtimes: string): string }

const AND = ' and ';
const COMMA = ', ';
const listed = (items: string[]): string => (items.length < 2 ? items.join('') : `${items.slice(0, -1).join(COMMA)}${AND}${items.at(-1) ?? ''}`);
const ALL_RUNTIMES = 3;
const capital = (text: string): string => `${text.charAt(0).toUpperCase()}${text.slice(1)}`;

export function reachLines(words: ReachWords, reach: Reach[]): string[] {
  const named = (runtimes: string[]) => listed(runtimes.map((one) => words.runtimes[one] ?? one));
  const whole = (one: Reach) => !one.event && one.runtimes.length >= ALL_RUNTIMES;
  if (reach.length && reach.every(whole)) return [words.allWorkEverywhere(capital(listed(reach.map((one) => words.reachPartsInList[one.part]))))];
  return reach.map((one) => {
    if (one.event) return words.hookOnlyOn(one.event, named(one.runtimes));
    return whole(one) ? words.worksEverywhere(words.reachParts[one.part]) : words.worksOn(words.reachParts[one.part], named(one.runtimes));
  });
}
