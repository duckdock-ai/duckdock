import { homedir } from 'node:os';
import { posix } from 'node:path';
import type { Messages } from '../platform/i18n.js';
import { commandLines, expandBraces, MAX_SHELL_NESTING, nestedScript, shellPieces, type ShellPiece } from './shellWords.js';

export type DenyKey = { [K in keyof Messages]: Messages[K] extends string ? K : never }[keyof Messages];

export const GLOB_MARK = /[*?[{]/;
const WILDCARD_ONLY = /^[*?]+$/;
const ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*=/;
const SHORT_OPTIONS = /^-[A-Za-z]+$/;
const VERSION_SUFFIX = /[\d.]+$/;
const OPEN_PROGRAM = new Set(['-exec', '-execdir', '-ok', '-okdir']);
const WRAPPERS = [
  'env', 'command', 'exec', 'builtin', 'nohup', 'timeout', 'nice', 'ionice', 'stdbuf', 'time', 'xargs', 'setsid', 'caffeinate',
  'unbuffer', 'chronic', 'watch', 'eval', 'sudo', 'doas', 'if', 'then', 'else', 'elif', 'do', 'while', 'until', '!', '{',
];
const PRIVILEGE = ['sudo'];
const REMOVE = ['rm'];
const RECURSIVE_LONG = '--recursive';
const END_OF_OPTIONS = '--';
const HOME_WORDS = ['~', '$HOME', '${HOME}'];
const ROOT = '/';
const ANY_CHILD = /\/\.?\*$/;
const SYSTEM_FOLDERS = [
  '/bin', '/boot', '/dev', '/etc', '/home', '/lib', '/lib64', '/opt', '/private', '/proc', '/root', '/sbin', '/srv', '/sys', '/usr',
  '/var', '/Applications', '/Library', '/System', '/Users', '/Volumes',
];

const FETCHERS = ['curl', 'wget', 'fetch', 'http', 'https', 'xh', 'nc', 'ncat', 'netcat', 'socat', 'aria2c'];
const TRANSFORMS = ['uudecode', 'printf', 'rev', 'tr'];
const DECODE_FLAG = /^(-[A-Za-z]*[dD][A-Za-z]*|--decode)$/;
const DECODERS: Record<string, RegExp> = {
  base64: DECODE_FLAG,
  base32: DECODE_FLAG,
  basenc: DECODE_FLAG,
  xxd: /^(-[A-Za-z]*r[A-Za-z]*|-revert)$/,
  openssl: /^-d$/,
  gpg: /^(-d|--decrypt)$/,
  echo: /^-[A-Za-z]*e[A-Za-z]*$/,
};
const SHELLS = ['sh', 'bash', 'zsh', 'dash', 'ksh', 'mksh', 'ash', 'yash', 'fish', 'csh', 'tcsh'];
const SHELL_CODE_FLAG = /^-[A-Za-z]*c[A-Za-z]*$/;
const SHELL_STDIN_FLAG = /^-[A-Za-z]*s[A-Za-z]*$/;
const SHELL_VALUE_OPTIONS = new Set(['-o', '+o', '-O', '+O', '--rcfile', '--init-file']);
const INTERPRETERS = ['python', 'node', 'nodejs', 'perl', 'ruby', 'php', 'lua'];
const INTERPRETER_CODE_FLAGS = new Set(['-c', '-e', '-E', '-m', '-p', '--eval', '--print']);
const INTERPRETER_VALUE_OPTIONS = new Set(['-W', '-X', '-I', '-M', '--require', '-r']);
const SOURCE_RUNNERS = ['eval', 'source', '.'];
const STDIN_OPERAND = '-';
const PIPE = '|';
const STATEMENT_ENDS = [';', '\n', '&&', '||'];
const REDIRECT_AMPERSANDS = /[<>]&|&>|\|&/g;
const BACKGROUND = '&';
const FED = /[(<`]/;
const SUBSTITUTION = /\$\(|`|<\(/;

const GIT_DENY: [string, DenyKey][] = [['push', 'denyGitPush'], ['worktree', 'denyWorktree']];
const GIT_PROGRAM = 'git';
const GIT_DASHED = /^git-(.+)$/;
const GIT_VALUE_OPTIONS = new Set(['-C', '-c', '--git-dir', '--work-tree', '--namespace', '--super-prefix', '--config-env', '--attr-source', '--exec-path']);
const GIT_ALIAS = /^alias\.([^=]+)=(.*)$/s;
const SHELL_ALIAS = '!';

const baseName = (word: string) => word.split('/').at(-1) ?? word;
const named = (word: string, name: string) => word === name || (GLOB_MARK.test(word) && new Bun.Glob(word).match(name));
const nameIn = (word: string, names: string[]): string | undefined => {
  const program = baseName(word);
  if (!GLOB_MARK.test(program)) return names.find((name) => name === program);
  return WILDCARD_ONLY.test(program) ? undefined : names.find((name) => new Bun.Glob(program).match(name));
};
const interpreterIn = (word: string) => nameIn(word, INTERPRETERS) ?? nameIn(baseName(word).replace(VERSION_SUFFIX, ''), INTERPRETERS);

function programsAt(argv: string[]): number[] {
  const found: number[] = [];
  let state: 'open' | 'arguments' | 'wrapped' = 'open';
  for (const [at, word] of argv.entries()) {
    if (state === 'wrapped') found.push(at);
    else if (state === 'arguments') state = OPEN_PROGRAM.has(word) ? 'open' : state;
    else if (!ASSIGNMENT.test(word)) {
      found.push(at);
      state = nameIn(word, WRAPPERS) ? 'wrapped' : 'arguments';
    }
  }
  return found;
}

const programIn = (argv: string[], names: string[]) => programsAt(argv).find((at) => nameIn(argv[at] ?? '', names) !== undefined);

function systemPath(word: string): boolean {
  const home = homedir();
  const homeWord = HOME_WORDS.find((one) => word === one || word.startsWith(`${one}/`));
  let path = posix.normalize(homeWord ? home + word.slice(homeWord.length) : word);
  while (ANY_CHILD.test(path)) path = path.replace(ANY_CHILD, '') || ROOT;
  if (path.length > ROOT.length) path = path.replace(/\/+$/, '');
  if (!path.startsWith(ROOT)) return false;
  const homeAndAbove = home.split(ROOT).map((_, at, parts) => parts.slice(0, at + 1).join(ROOT) || ROOT);
  const targets = [ROOT, ...SYSTEM_FOLDERS, ...homeAndAbove];
  return GLOB_MARK.test(path) && !WILDCARD_ONLY.test(path) ? targets.some((one) => new Bun.Glob(path).match(one)) : targets.includes(path);
}

function removesSystem(argv: string[]): boolean {
  const at = programIn(argv, REMOVE);
  if (at === undefined) return false;
  const rest = argv.slice(at + 1);
  const end = rest.indexOf(END_OF_OPTIONS);
  const options = end < 0 ? rest : rest.slice(0, end);
  const recursive = options.some((word) => word === RECURSIVE_LONG || (SHORT_OPTIONS.test(word) && /[rR]/.test(word)));
  const operands = [...options.filter((word) => !word.startsWith('-')), ...(end < 0 ? [] : rest.slice(end + 1))];
  return recursive && operands.some(systemPath);
}

function isCodeSource(argv: string[]): boolean {
  return programsAt(argv).some((at) => {
    const word = argv[at] ?? '';
    if (nameIn(word, [...FETCHERS, ...TRANSFORMS])) return true;
    const decoder = nameIn(word, Object.keys(DECODERS));
    const flag = decoder ? DECODERS[decoder] : undefined;
    return flag !== undefined && argv.slice(at + 1).some((one) => flag.test(one));
  });
}

type Runner = 'stdin' | 'code';
function operandsAfter(rest: string[], valued: Set<string>): string[] {
  const operands: string[] = [];
  for (let at = 0; at < rest.length; at += 1) {
    const word = rest[at] ?? '';
    if (valued.has(word)) at += 1;
    else if (!word.startsWith('-') || word === STDIN_OPERAND) operands.push(word);
  }
  return operands;
}
function shellRunner(rest: string[]): Runner | null {
  if (rest.some((word) => SHELL_CODE_FLAG.test(word))) return 'code';
  const operands = operandsAfter(rest, SHELL_VALUE_OPTIONS);
  return operands.length === 0 || operands[0] === STDIN_OPERAND || rest.some((word) => SHELL_STDIN_FLAG.test(word)) ? 'stdin' : null;
}
function interpreterRunner(rest: string[]): Runner | null {
  if (rest.some((word) => INTERPRETER_CODE_FLAGS.has(word))) return 'code';
  const operands = operandsAfter(rest, INTERPRETER_VALUE_OPTIONS);
  return operands.length === 0 || operands[0] === STDIN_OPERAND ? 'stdin' : null;
}
function runnerOf(argv: string[]): Runner | null {
  for (const at of programsAt(argv)) {
    const word = argv[at] ?? '';
    const rest = argv.slice(at + 1);
    const runner = nameIn(word, SOURCE_RUNNERS) ? 'code' : nameIn(word, SHELLS) ? shellRunner(rest) : interpreterIn(word) ? interpreterRunner(rest) : null;
    if (runner) return runner;
  }
  return null;
}

const substitutesSource = (word: string) => SUBSTITUTION.test(word) && shellPieces(word).some((piece) => FED.test(piece.lead) && isCodeSource(piece.argv));
const endsStatement = (lead: string) => STATEMENT_ENDS.some((end) => lead.includes(end)) || lead.replace(REDIRECT_AMPERSANDS, '').includes(BACKGROUND);
function statementsOf(pieces: ShellPiece[]): ShellPiece[][] {
  const statements: ShellPiece[][] = [];
  for (const piece of pieces) {
    const last = statements.at(-1);
    if (!last || endsStatement(piece.lead)) statements.push([piece]); else last.push(piece);
  }
  return statements;
}

function runsFetchedCode(statement: ShellPiece[]): boolean {
  let runnerSeen = false;
  for (const [at, piece] of statement.entries()) {
    const runner = runnerOf(piece.argv);
    const piped = piece.lead.includes(PIPE) && statement.slice(0, at).some((one) => isCodeSource(one.argv));
    if (runner === 'stdin' && piped) return true;
    if (runnerSeen && FED.test(piece.lead) && isCodeSource(piece.argv)) return true;
    runnerSeen ||= runner !== null;
    if (runnerSeen && piece.argv.some(substitutesSource)) return true;
  }
  return false;
}

function gitSubcommand(argv: string[], from: number): string {
  const aliases = new Map<string, string>();
  let at = from;
  while ((argv[at] ?? '').startsWith('-')) {
    const option = argv[at] ?? '';
    const alias = option === '-c' ? GIT_ALIAS.exec(argv[at + 1] ?? '') : null;
    if (alias?.[1] && alias[2] !== undefined) aliases.set(alias[1], alias[2]);
    at += GIT_VALUE_OPTIONS.has(option) ? 2 : 1;
  }
  const word = argv[at] ?? '';
  return aliases.get(word) ?? word;
}

function gitDenial(command: string): DenyKey | null {
  for (const argv of commandLines(command)) {
    for (const [at, word] of argv.entries()) {
      const program = baseName(word);
      const subcommand = named(program, GIT_PROGRAM) ? gitSubcommand(argv, at + 1) : GIT_DASHED.exec(program)?.[1];
      if (subcommand === undefined) continue;
      const denial = subcommand.startsWith(SHELL_ALIAS) ? gitDenial(subcommand.slice(SHELL_ALIAS.length)) : deniedSubcommand(subcommand);
      if (denial) return denial;
    }
  }
  return null;
}
function deniedSubcommand(subcommand: string): DenyKey | null {
  const first = subcommand.trim().split(/\s+/)[0] ?? '';
  return GIT_DENY.find(([name]) => named(first, name))?.[1] ?? null;
}

function shellDenial(command: string, depth: number): DenyKey | null {
  const pieces = shellPieces(command).map((piece) => ({ argv: piece.argv.flatMap(expandBraces), lead: piece.lead }));
  if (pieces.some((piece) => programIn(piece.argv, PRIVILEGE) !== undefined)) return 'denySudo';
  if (pieces.some((piece) => removesSystem(piece.argv))) return 'denyRmRoot';
  if (statementsOf(pieces).some(runsFetchedCode)) return 'denyPipeToShell';
  if (depth >= MAX_SHELL_NESTING) return null;
  for (const word of pieces.flatMap((piece) => piece.argv).filter(nestedScript)) {
    const nested = shellDenial(word, depth + 1);
    if (nested) return nested;
  }
  return null;
}

export const commandDenial = (command: string): DenyKey | null => shellDenial(command, 0) ?? gitDenial(command);
