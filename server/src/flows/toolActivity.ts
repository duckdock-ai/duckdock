import { m } from '../platform/i18n.js';

type Doing = ReturnType<typeof m>['doingTool'];
const MCP = /^mcp__([^_]+(?:_[^_]+)*?)__(.+)$/;
const BY_TOOL: Record<string, (words: Doing, what: string) => string> = {
  Read: (words, what) => words.read(what), NotebookRead: (words, what) => words.read(what),
  Write: (words, what) => words.edit(what), Edit: (words, what) => words.edit(what), MultiEdit: (words, what) => words.edit(what), NotebookEdit: (words, what) => words.edit(what),
  Bash: (words, what) => words.run(what), BashOutput: (words) => words.run(''),
  Grep: (words, what) => words.search(what), Glob: (words, what) => words.search(what),
  WebFetch: (words) => words.web, WebSearch: (words) => words.web,
  Task: (words) => words.helper, Agent: (words) => words.helper,
  TodoWrite: (words) => words.plan,
};
const OWN: Record<string, (words: Doing) => string> = { report_result: (words) => words.report, memory_search: (words) => words.knowledge, memory_read: (words) => words.knowledge };
const spoken = (tool: string) => tool.replace(/[_-]+/g, ' ').trim();

export function toolActivity(name: string, summary: string): string {
  const words = m().doingTool;
  const known = BY_TOOL[name];
  if (known) return known(words, summary);
  const mcp = MCP.exec(name);
  const tool = mcp?.[2] ?? name;
  const own = OWN[tool];
  return own ? own(words) : words.other(spoken(tool));
}
