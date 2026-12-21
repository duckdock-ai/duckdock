export interface Reach { part: 'skills' | 'commands' | 'agents' | 'hooks' | 'mcp'; runtimes: string[]; event?: string }
export interface ReachWords { listed(items: string[]): string; runtimes: Record<string, string>; reachParts: Record<Reach['part'], string>; reachPartsInList: Record<Reach['part'], string>; allWorkEverywhere(parts: string): string; worksEverywhere(part: string): string; worksOn(part: string, runtimes: string): string; hookOnlyOn(event: string, runtimes: string): string }

const capital = (text: string): string => `${text.charAt(0).toUpperCase()}${text.slice(1)}`;

export function reachLines(words: ReachWords, reach: Reach[], engines: readonly string[]): string[] {
  const named = (runtimes: string[]) => words.listed(runtimes.map((one) => words.runtimes[one] ?? one));
  const whole = (one: Reach) => !one.event && engines.every((engine) => one.runtimes.includes(engine));
  if (reach.length && reach.every(whole)) return [words.allWorkEverywhere(capital(words.listed(reach.map((one) => words.reachPartsInList[one.part]))))];
  return reach.map((one) => {
    if (one.event) return words.hookOnlyOn(one.event, named(one.runtimes));
    return whole(one) ? words.worksEverywhere(words.reachParts[one.part]) : words.worksOn(words.reachParts[one.part], named(one.runtimes));
  });
}
