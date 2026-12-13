const BEFORE_REGEX = /[(,=:[!&|?{};+\-*%~^<>]$/;
const WORD_BEFORE_REGEX = /(?:^|[^\w$.])(?:return|typeof|case|in|of|delete|void|throw|new|else|do|yield|await)$/;
const LOOK_BEHIND_CHARS = 12;
const TRIPLE = 3;

export type CodeKind = 'script' | 'style' | 'python';
const KINDS: Record<string, CodeKind> = { ts: 'script', tsx: 'script', js: 'script', jsx: 'script', mjs: 'script', cjs: 'script', css: 'style', py: 'python' };
export const codeKind = (path: string): CodeKind | undefined => KINDS[path.slice(path.lastIndexOf('.') + 1)];

function skipQuoted(code: string, at: number, quote: string): number {
  let i = at + 1;
  while (i < code.length && code[i] !== quote && code[i] !== '\n') i += code[i] === '\\' ? 2 : 1;
  return i + 1;
}
function skipRegex(code: string, at: number): number {
  let i = at + 1;
  let inClass = false;
  while (i < code.length && code[i] !== '\n' && (inClass || code[i] !== '/')) {
    if (code[i] === '\\') i++;
    else if (code[i] === '[') inClass = true;
    else if (code[i] === ']') inClass = false;
    i++;
  }
  return i + 1;
}
function startsRegex(code: string, at: number): boolean {
  if (code[at + 1] === '>') return false;
  const before = code.slice(Math.max(0, at - LOOK_BEHIND_CHARS), at).trimEnd();
  return before === '' || (BEFORE_REGEX.test(before) && !before.endsWith('</') && !before.endsWith('<')) || WORD_BEFORE_REGEX.test(before);
}
const lineOf = (code: string, at: number) => code.slice(0, at).split('\n').length;
const afterShebang = (code: string) => (code.startsWith('#!') ? Math.max(0, code.indexOf('\n')) : 0);

interface Templates { inText: boolean; braces: number[] }
function inTemplate(code: string, i: number, t: Templates): number | undefined {
  const c = code[i];
  if (t.inText) {
    if (c === '\\') return i + 2;
    if (c === '`') t.inText = false;
    if (c === '$' && code[i + 1] === '{') { t.braces.push(0); t.inText = false; return i + 2; }
    return i + 1;
  }
  if (c === '`') { t.inText = true; return i + 1; }
  if (!t.braces.length || (c !== '{' && c !== '}')) return undefined;
  const depth = t.braces.pop() ?? 0;
  if (c === '{') t.braces.push(depth + 1);
  else if (depth === 0) t.inText = true;
  else t.braces.push(depth - 1);
  return i + 1;
}
function afterComment(code: string, at: number): number {
  const block = code[at + 1] === '*';
  const end = block ? code.indexOf('*/', at + 2) : code.indexOf('\n', at);
  return end < 0 ? code.length : end + (block ? 2 : 1);
}
function scriptComments(code: string): number[] {
  const lines: number[] = [];
  const templates: Templates = { inText: false, braces: [] };
  let i = afterShebang(code);
  while (i < code.length) {
    const c = code[i];
    const moved = inTemplate(code, i, templates);
    if (moved !== undefined) i = moved;
    else if (c === "'" || c === '"') i = skipQuoted(code, i, c);
    else if (c === '/' && (code[i + 1] === '/' || code[i + 1] === '*')) { lines.push(lineOf(code, i)); i = afterComment(code, i); }
    else if (c === '/' && startsRegex(code, i)) i = skipRegex(code, i);
    else i++;
  }
  return lines;
}
function styleComments(code: string): number[] {
  const lines: number[] = [];
  for (let at = code.indexOf('/*'); at >= 0; at = code.indexOf('/*', at + 2)) lines.push(lineOf(code, at));
  return lines;
}
function pythonComments(code: string): number[] {
  const lines: number[] = [];
  let i = afterShebang(code);
  while (i < code.length) {
    const c = code[i];
    if (c === '#') { lines.push(lineOf(code, i)); const end = code.indexOf('\n', i); i = end < 0 ? code.length : end + 1; }
    else if (c === "'" || c === '"') {
      const triple = c.repeat(TRIPLE);
      if (code.startsWith(triple, i)) { const end = code.indexOf(triple, i + TRIPLE); i = end < 0 ? code.length : end + TRIPLE; }
      else i = skipQuoted(code, i, c);
    } else i++;
  }
  return lines;
}
const FINDERS: Record<CodeKind, (code: string) => number[]> = { script: scriptComments, style: styleComments, python: pythonComments };

export const commentLines = (code: string, kind: CodeKind): number[] => FINDERS[kind](code);
