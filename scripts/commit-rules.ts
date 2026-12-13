const TYPES = ['feat', 'fix', 'docs', 'style', 'refactor', 'perf', 'test', 'build', 'ci', 'chore', 'revert'] as const;
const MAX_HEADER = 72;
const HEADER = new RegExp(`^(${TYPES.join('|')})(\\([a-z0-9][a-z0-9-]*\\))?!?: \\S.*[^.]$`);

const AI_IDENTITY = /anthropic|openai|claude|copilot|cursor|codex|devin|gemini|chatgpt|\bgpt\b|windsurf|aider/i;
const AI_TRAILER = /^co-authored-by:.*$/gim;
const AI_PHRASES = [
  /generated (with|by)\b/i,
  /written (with|by) (an? )?(ai|agent|llm)/i,
  /\bai[- ](generated|assisted|written)\b/i,
  /🤖/u,
];

export type Finding = { line: string; reason: string };

export const aiMentions = (text: string): Finding[] => {
  const found: Finding[] = [];
  for (const trailer of text.match(AI_TRAILER) ?? []) {
    if (AI_IDENTITY.test(trailer)) found.push({ line: trailer, reason: 'names an AI as a co-author' });
  }
  for (const line of text.split('\n')) {
    if (AI_PHRASES.some((phrase) => phrase.test(line))) found.push({ line, reason: 'says an AI took part' });
  }
  return found;
};

export const headerProblem = (header: string): string | null => {
  if (header.length > MAX_HEADER) return `the first line is longer than ${MAX_HEADER} characters`;
  if (!HEADER.test(header)) return `the first line is not "type(scope): summary" with a type from ${TYPES.join(', ')}, without a final dot`;
  return null;
};

const SKIPPED = /^(Merge |Revert ")/;

export const messageProblems = (message: string): string[] => {
  const text = message.split('\n').filter((line) => !line.startsWith('#')).join('\n').trim();
  const header = text.split('\n')[0] ?? '';
  const problems: string[] = [];
  const shape = SKIPPED.test(header) ? null : headerProblem(header);
  if (shape) problems.push(shape);
  for (const finding of aiMentions(text)) problems.push(`"${finding.line.trim()}" ${finding.reason}`);
  return problems;
};
