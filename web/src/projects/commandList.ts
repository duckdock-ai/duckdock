export interface NamedCommand { name: string; command: string }

export const filledCommands = (list: NamedCommand[]) => list.map((c) => ({ name: c.name.trim(), command: c.command.trim() })).filter((c) => c.name && c.command);
export const sameCommands = (a: NamedCommand[], b: NamedCommand[]) => JSON.stringify(filledCommands(a)) === JSON.stringify(filledCommands(b));
