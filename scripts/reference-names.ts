const STUDIED = /(?<![\w/-])(hermes|nous research|openclaw|opencode|n8n|gstack)(?![\w/-])/gi;
const INTEGRATIONS = ['Notion', 'Linear', 'Jira', 'Cursor', 'Codex'];
const NAMES = INTEGRATIONS.join('|');
const CITING = ['as in', 'as with', 'like', 'after', 'the way', 'following', 'follows', 'unlike'].flatMap((words) => [words, `${words.charAt(0).toUpperCase()}${words.slice(1)}`]).join('|');
const CITED = new RegExp(`\\b((${CITING})\\s+(the\\s+)?(${NAMES})\\b|as (${NAMES}) (does|did|has|keeps|shows)\\b|\\b(${NAMES})('s\\b|\\s(keeps|likewise|allows|measured|gives its)\\b))`, 'g');
const BINARY = '\u0000';

export const REFERENCE_EXEMPT = ['THIRD_PARTY.md', 'scripts/reference-names.ts', 'server/test/referenceNames.test.ts'];
const SKIPPED_FILE = /(\.lock|\.(png|jpe?g|gif|ico|icns|webp|woff2?|ttf|otf|pdf|zip))$/i;

export type Mention = { line: number; name: string };

export const referenceMentions = (text: string): Mention[] => {
  if (text.includes(BINARY)) return [];
  return text.split('\n').flatMap((line, index) => [
    ...[...line.matchAll(STUDIED)].map((match) => ({ line: index + 1, name: match[0] })),
    ...[...line.matchAll(CITED)].map((match) => ({ line: index + 1, name: match[0] })),
  ]);
};

export const scannedFile = (path: string): boolean => !REFERENCE_EXEMPT.includes(path) && !SKIPPED_FILE.test(path);
