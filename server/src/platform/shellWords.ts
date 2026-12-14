const BLANKS = new Set([' ', '\t', '\r']);
const SEPARATORS = new Set([';', '&', '|', '(', ')', '<', '>', '\n', '`']);
const IFS_NAMES = ['${IFS}', '$IFS'];
const DOUBLE_QUOTE_ESCAPES = new Set(['"', '\\', '$', '`', '\n']);
const ANSI_ESCAPES: Record<string, string> = { n: '\n', t: '\t', r: '\r', a: '\u0007', b: '\b', e: '\u001b', E: '\u001b', f: '\f', v: '\v', '\\': '\\', "'": "'", '"': '"', '?': '?' };
const HEX_RADIX = 16;
const OCTAL_RADIX = 8;
const HEX_DIGITS = /^[0-9a-fA-F]{1,2}/;
const OCTAL_DIGITS = /^[0-7]{1,3}/;
const BRACE_GROUP = /^(.*?)\{([^{}]*,[^{}]*)\}(.*)$/s;
const MAX_BRACE_WORDS = 64;
const NESTED_SCRIPT = /[\s;&|`<>()]|\$\(/;
export const MAX_SHELL_NESTING = 4;
export const PROGRAM_OUTPUT = '@';
const ASSIGNED = /^[A-Za-z_][A-Za-z0-9_]*=/;

export interface ShellPiece { argv: string[]; lead: string }
interface Scan { text: string; at: number; word: string | null; argv: string[]; lead: string; pieces: ShellPiece[] }

const add = (scan: Scan, piece: string) => { scan.word = (scan.word ?? '') + piece; };
const endWord = (scan: Scan) => { if (scan.word !== null) scan.argv.push(scan.word); scan.word = null; };
function endCommand(scan: Scan, separator: string) {
  endWord(scan);
  if (scan.argv.length) {
    scan.pieces.push({ argv: scan.argv, lead: scan.lead });
    scan.lead = '';
  }
  scan.argv = [];
  scan.lead += separator;
}

function singleQuoted(scan: Scan) {
  const close = scan.text.indexOf("'", scan.at + 1);
  const end = close < 0 ? scan.text.length : close;
  add(scan, scan.text.slice(scan.at + 1, end));
  scan.at = end + 1;
}

function doubleQuoted(scan: Scan) {
  add(scan, '');
  scan.at += 1;
  while (scan.at < scan.text.length) {
    const ch = scan.text[scan.at] ?? '';
    const next = scan.text[scan.at + 1] ?? '';
    if (ch === '"') { scan.at += 1; return; }
    if (ch === '\\' && DOUBLE_QUOTE_ESCAPES.has(next)) { if (next !== '\n') add(scan, next); scan.at += 2; continue; }
    add(scan, ch);
    scan.at += 1;
  }
}

function ansiEscape(rest: string): [string, number] {
  const head = rest[0] ?? '';
  const named = ANSI_ESCAPES[head];
  if (named !== undefined) return [named, 1];
  const hex = head === 'x' ? HEX_DIGITS.exec(rest.slice(1))?.[0] : undefined;
  if (hex) return [String.fromCharCode(parseInt(hex, HEX_RADIX)), 1 + hex.length];
  const octal = OCTAL_DIGITS.exec(rest)?.[0];
  if (octal) return [String.fromCharCode(parseInt(octal, OCTAL_RADIX)), octal.length];
  return [`\\${head}`, 1];
}

function ansiQuoted(scan: Scan) {
  add(scan, '');
  scan.at += 2;
  while (scan.at < scan.text.length) {
    const ch = scan.text[scan.at] ?? '';
    if (ch === "'") { scan.at += 1; return; }
    if (ch !== '\\') { add(scan, ch); scan.at += 1; continue; }
    const [decoded, used] = ansiEscape(scan.text.slice(scan.at + 1));
    add(scan, decoded);
    scan.at += 1 + used;
  }
}

const atProgram = (scan: Scan) => scan.word === null && scan.argv.every((word) => ASSIGNED.test(word));
const opens = (scan: Scan, separator: string) => endCommand(scan, atProgram(scan) ? `${separator}${PROGRAM_OUTPUT}` : separator);

function step(scan: Scan) {
  const ch = scan.text[scan.at] ?? '';
  const next = scan.text[scan.at + 1] ?? '';
  const ifs = IFS_NAMES.find((name) => scan.text.startsWith(name, scan.at));
  if (ch === '\\') { if (next !== '\n') add(scan, next); scan.at += 2; }
  else if (ch === "'") singleQuoted(scan);
  else if (ch === '"') doubleQuoted(scan);
  else if (ch === '$' && next === "'") ansiQuoted(scan);
  else if (ch === '$' && next === '(') { opens(scan, '$('); scan.at += 2; }
  else if (ch === '`') { opens(scan, ch); scan.at += 1; }
  else if (ifs) { endWord(scan); scan.at += ifs.length; }
  else if (BLANKS.has(ch)) { endWord(scan); scan.at += 1; }
  else if (SEPARATORS.has(ch)) { endCommand(scan, ch); scan.at += 1; }
  else { add(scan, ch); scan.at += 1; }
}

export function shellPieces(text: string): ShellPiece[] {
  const scan: Scan = { text, at: 0, word: null, argv: [], lead: '', pieces: [] };
  while (scan.at < text.length) step(scan);
  endCommand(scan, '');
  return scan.pieces;
}

export const nestedScript = (word: string): boolean => NESTED_SCRIPT.test(word);

export function expandBraces(word: string): string[] {
  const group = BRACE_GROUP.exec(word);
  if (!group) return [word];
  const [, before = '', choices = '', after = ''] = group;
  return choices.split(',').flatMap((choice) => expandBraces(`${before}${choice}${after}`)).filter(Boolean).slice(0, MAX_BRACE_WORDS);
}

export function commandLines(text: string, depth = 0): string[][] {
  const lines = shellPieces(text).map((piece) => piece.argv.flatMap(expandBraces));
  if (depth >= MAX_SHELL_NESTING) return lines;
  const nested = lines.flat().filter(nestedScript).flatMap((word) => commandLines(word, depth + 1));
  return [...lines, ...nested];
}
