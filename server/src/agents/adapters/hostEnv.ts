const DUCKDOCK_DECIDES = ['CLAUDE_CODE_EFFORT_LEVEL'];

export function hostEnv(): Record<string, string> {
  return Object.fromEntries(Object.entries(process.env).filter((entry): entry is [string, string] => entry[1] !== undefined && !DUCKDOCK_DECIDES.includes(entry[0])));
}
