const COMMAND_TOOL = 'command';
const WORD_GAP = /_+/g;

export interface RunningStep { name: string; target: string }
export interface StepWords { commands: Record<string, string>; tools: Record<string, string>; command: string; other: (tool: string) => string }
const ownOf = (table: Record<string, string>, key: string): string | undefined => (Object.hasOwn(table, key) ? table[key] : undefined);

export function stepNow(words: StepWords, step: RunningStep): string {
  if (step.name === COMMAND_TOOL) return ownOf(words.commands, step.target) ?? words.command;
  return ownOf(words.tools, step.name) ?? words.other(step.name.replace(WORD_GAP, ' ').trim());
}
