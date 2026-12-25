export interface NamedCommand { name: string; command: string }

export const filledCommands = (list: NamedCommand[]) => list.map((c) => ({ name: c.name.trim(), command: c.command.trim() })).filter((c) => c.name && c.command);
export const sameCommands = (a: NamedCommand[], b: NamedCommand[]) => JSON.stringify(filledCommands(a)) === JSON.stringify(filledCommands(b));

export function savedCommandOf(list: NamedCommand[], stored: NamedCommand[], at: number): NamedCommand | undefined {
  const row = list[at];
  if (!row) return undefined;
  const named = stored.find((one) => one.name === row.name.trim());
  if (named) return named;
  const same = stored[at];
  return same && !list.some((other) => other.name.trim() === same.name) ? same : undefined;
}
