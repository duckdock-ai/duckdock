import { homedir } from 'node:os';
import { posix } from 'node:path';
import { DUCKDOCK_HOME } from '../platform/home.js';
import type { Messages } from '../platform/i18n.js';
import { commandLines, expandBraces, MAX_SHELL_NESTING, nestedScript, PROGRAM_OUTPUT, shellPieces, type ShellPiece } from '../platform/shellWords.js';

export type DenyKey = { [K in keyof Messages]: Messages[K] extends string ? K : never }[keyof Messages];

export const GLOB_MARK = /[*?[{]/;
export const WILDCARD_ONLY = /^[*?]+$/;
export const ASSIGNMENT = /^[A-Za-z_][A-Za-z0-9_]*=/;
export const SHORT_OPTIONS = /^-[A-Za-z]+$/;
const VERSION_SUFFIX = /[\d.]+$/;
export const OPEN_PROGRAM = new Set(['-exec', '-execdir', '-ok', '-okdir']);
export const WRAPPERS = [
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
export const SHELLS = ['sh', 'bash', 'zsh', 'dash', 'ksh', 'mksh', 'ash', 'yash', 'fish', 'csh', 'tcsh'];
export const SHELL_CODE_FLAG = /^-[A-Za-z]*c[A-Za-z]*$/;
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
const MAX_COMMAND_CHARS = 128_000;
const MAX_SIMPLE_COMMANDS = 25_000;
const MAX_VARIANTS = 16;
const INVISIBLE = /[\u00AD\u180E\u200B-\u200F\u202A-\u202E\u2060-\u2064\u2066-\u2069\uFEFF]/u;
const CONTROL_CODES = { lastLow: 0x1f, tab: 0x09, newline: 0x0a, carriageReturn: 0x0d, delete: 0x7f } as const;
const KEPT_CONTROLS: number[] = [CONTROL_CODES.tab, CONTROL_CODES.newline, CONTROL_CODES.carriageReturn];
const VARIABLE = /\$(?:\{([A-Za-z_][A-Za-z0-9_]*|[0-9@*#?$!-])(?:(:?[-=?+])([^}]*))?\}|([A-Za-z_][A-Za-z0-9_]*|[0-9@*#?$!-]))/g;
const ASSIGNED_VALUE = /^([A-Za-z_][A-Za-z0-9_]*)=(.*)$/s;
const LITERAL_VARIABLES = new Set(['HOME', 'DUCKDOCK_HOME']);
const DEFAULTING = new Set([':-', '-', ':=', '=']);
const ALTERNATE = new Set([':+', '+']);
const PROGRAM_SUBSTITUTED = /^(\$\(|`)/;

const DEVICE = /^\/dev\/(sd[a-z]|hd[a-z]|nvme\d|disk\d|rdisk\d|xvd[a-z]|vd[a-z]|mmcblk\d)/;
const DISK_TOOLS = ['mkfs', 'mkfs.*', 'newfs', 'newfs_*', 'wipefs', 'fdisk', 'sfdisk', 'gdisk', 'parted'];
const DISK_ERASE = /^(erase|zero|random|secureErase|partitionDisk|reformat)/;
const OUTPUT_FILE = 'of=';
const POWER_PROGRAMS = ['shutdown', 'reboot', 'halt', 'poweroff'];
const POWER_SUBCOMMANDS = ['poweroff', 'reboot', 'halt', 'kexec'];
const POWER_LEVELS = ['0', '6'];
const KILL_ALL = '-1';
const SIGNAL_WITH_VALUE = ['-s', '-n'];
const OTHER_USERS = ['su', 'doas', 'pkexec', 'runas'];
const SETUID_MODE = /^([ugoa]*[+=][rwxXt]*s|[2467][0-7]{3})$/;
const ROOT_OWNER = /^(root|0)(:.*)?$/;
const KEYCHAIN_READS = /^(find-(generic|internet)-password|dump-keychain|export)$/;
const DATA_WRITERS = ['rm', 'rmdir', 'mv', 'cp', 'ln', 'touch', 'mkdir', 'tee', 'truncate', 'chmod', 'chown', 'install', 'rsync', 'dd', 'sqlite3', 'sed', 'unlink', 'shred'];
const DATA_FOLDER_WORDS = /^\$\{?DUCKDOCK_HOME\}?/;
const DUCKDOCK_CLI = 'duckdock';
const EVAL = 'eval';
const EXPRESSION_START = /^[-(!]/;
const DELETE_ACTION = '-delete';
const REDIRECT_TARGET = />$/;

const firstOperand = (args: string[]) => args.find((word) => !word.startsWith('-')) ?? '';
function expandedPath(word: string): string {
  const home = HOME_WORDS.find((one) => word === one || word.startsWith(`${one}/`));
  const folder = word.replace(DATA_FOLDER_WORDS, DUCKDOCK_HOME);
  return posix.normalize(home ? homedir() + word.slice(home.length) : folder);
}
const inDataFolder = (word: string) => { const path = expandedPath(word.startsWith(OUTPUT_FILE) ? word.slice(OUTPUT_FILE.length) : word); return path === DUCKDOCK_HOME || path.startsWith(`${DUCKDOCK_HOME}/`); };
function killsEveryone(args: string[]): boolean {
  const first = args[0] ?? '';
  const from = SIGNAL_WITH_VALUE.includes(first) ? 2 : first.startsWith('-') && first !== END_OF_OPTIONS ? 1 : 0;
  return args.slice(from).filter((word) => word !== END_OF_OPTIONS).includes(KILL_ALL);
}
function findErasesSystem(args: string[]): boolean {
  const end = args.findIndex((word) => EXPRESSION_START.test(word));
  return args.includes(DELETE_ACTION) && (end < 0 ? args : args.slice(0, end)).some(systemPath);
}
function changesDuckDock(args: string[]): boolean {
  const [area, action] = args.filter((word) => !word.startsWith('-'));
  return area === 'run' || (area === 'config' && (action === 'set' || action === 'unset')) || (area === 'users' && action !== undefined && action !== 'list');
}

interface FloorRule { programs: string[]; when?: (args: string[]) => boolean; denial: DenyKey }
const FLOOR_RULES: FloorRule[] = [
  { programs: ['find'], when: findErasesSystem, denial: 'denyEraseSystem' },
  { programs: DISK_TOOLS, denial: 'denyDiskErase' },
  { programs: ['diskutil'], when: (args) => DISK_ERASE.test(firstOperand(args)), denial: 'denyDiskErase' },
  { programs: ['dd'], when: (args) => args.some((word) => word.startsWith(OUTPUT_FILE) && DEVICE.test(word.slice(OUTPUT_FILE.length))), denial: 'denyDiskErase' },
  { programs: POWER_PROGRAMS, denial: 'denyPower' },
  { programs: ['systemctl', 'launchctl'], when: (args) => POWER_SUBCOMMANDS.includes(firstOperand(args)), denial: 'denyPower' },
  { programs: ['init', 'telinit'], when: (args) => POWER_LEVELS.includes(firstOperand(args)), denial: 'denyPower' },
  { programs: ['kill'], when: killsEveryone, denial: 'denyPower' },
  { programs: OTHER_USERS, denial: 'denyPrivilege' },
  { programs: ['chmod'], when: (args) => args.some((word) => SETUID_MODE.test(word)), denial: 'denyPrivilege' },
  { programs: ['chown'], when: (args) => ROOT_OWNER.test(firstOperand(args)), denial: 'denyPrivilege' },
  { programs: ['security'], when: (args) => KEYCHAIN_READS.test(firstOperand(args)), denial: 'denyKeychain' },
  { programs: ['secret-tool'], when: (args) => firstOperand(args) === 'lookup', denial: 'denyKeychain' },
  { programs: DATA_WRITERS, when: (args) => args.some(inDataFolder), denial: 'denySelf' },
  { programs: [DUCKDOCK_CLI], when: changesDuckDock, denial: 'denySelf' },
];
const ruleNames = (rule: FloorRule, word: string) => rule.programs.some((name) => named(baseName(word), name) || (GLOB_MARK.test(name) && new Bun.Glob(name).match(baseName(word))));
function floorRuleDenial(piece: ShellPiece): DenyKey | null {
  if (REDIRECT_TARGET.test(piece.lead)) {
    const target = piece.argv[0] ?? '';
    if (DEVICE.test(target)) return 'denyDiskErase';
    if (inDataFolder(target)) return 'denySelf';
  }
  for (const at of programsAt(piece.argv)) {
    const word = piece.argv[at] ?? '';
    const rule = FLOOR_RULES.find((one) => ruleNames(one, word) && (!one.when || one.when(piece.argv.slice(at + 1))));
    if (rule) return rule.denial;
  }
  return null;
}
export function codeWords(argv: string[]): string[] {
  return programsAt(argv).flatMap((at) => {
    const word = argv[at] ?? '';
    const rest = argv.slice(at + 1);
    if (nameIn(word, [EVAL])) return [rest.join(' ')];
    const flag = nameIn(word, SHELLS) ? rest.findIndex((one) => SHELL_CODE_FLAG.test(one)) : -1;
    const code = flag < 0 ? undefined : rest[flag + 1];
    return code === undefined ? [] : [code];
  });
}

const GIT_DENY: [string, DenyKey][] = [['push', 'denyGitPush'], ['worktree', 'denyWorktree']];
const GIT_PROGRAM = 'git';
export const GIT_DASHED = /^git-(.+)$/;
const GIT_VALUE_OPTIONS = new Set(['-C', '-c', '--git-dir', '--work-tree', '--namespace', '--super-prefix', '--config-env', '--attr-source', '--exec-path']);
const GIT_ALIAS = /^alias\.([^=]+)=(.*)$/s;
export const SHELL_ALIAS = '!';

export const baseName = (word: string) => word.split('/').at(-1) ?? word;
const named = (word: string, name: string) => word === name || (GLOB_MARK.test(word) && !WILDCARD_ONLY.test(word) && new Bun.Glob(word).match(name));
export const nameIn = (word: string, names: string[]): string | undefined => {
  const program = baseName(word);
  if (!GLOB_MARK.test(program)) return names.find((name) => name === program);
  return WILDCARD_ONLY.test(program) ? undefined : names.find((name) => new Bun.Glob(program).match(name));
};
export const interpreterIn = (word: string) => nameIn(word, INTERPRETERS) ?? nameIn(baseName(word).replace(VERSION_SUFFIX, ''), INTERPRETERS);

export function programsAt(argv: string[]): number[] {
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

export function systemPath(word: string): boolean {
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

export interface Seen extends ShellPiece { unknown: boolean }
const substitutesSource = (word: string) => SUBSTITUTION.test(word) && shellPieces(word).some((piece) => FED.test(piece.lead) && isCodeSource(piece.argv));
const endsStatement = (lead: string) => STATEMENT_ENDS.some((end) => lead.includes(end)) || lead.replace(REDIRECT_AMPERSANDS, '').includes(BACKGROUND);
export function statementsOf(pieces: Seen[]): Seen[][] {
  const statements: Seen[][] = [];
  for (const piece of pieces) {
    const last = statements.at(-1);
    if (!last || endsStatement(piece.lead)) statements.push([piece]); else last.push(piece);
  }
  return statements;
}

function runsFetchedCode(statement: Seen[]): boolean {
  let runnerSeen = false;
  for (const [at, piece] of statement.entries()) {
    const runner = piece.unknown ? 'stdin' : runnerOf(piece.argv);
    const piped = piece.lead.includes(PIPE) && statement.slice(0, at).some((one) => isCodeSource(one.argv));
    if (runner === 'stdin' && piped) return true;
    if (piece.lead.includes(PROGRAM_OUTPUT) && isCodeSource(piece.argv)) return true;
    if (runnerSeen && FED.test(piece.lead) && isCodeSource(piece.argv)) return true;
    runnerSeen ||= runner !== null;
    if (runnerSeen && piece.argv.some(substitutesSource)) return true;
  }
  return false;
}

function assignmentsOf(pieces: ShellPiece[]): Map<string, string[]> {
  const values = new Map<string, string[]>();
  for (const word of pieces.flatMap((piece) => piece.argv)) {
    const assigned = ASSIGNED_VALUE.exec(word);
    if (assigned?.[1] !== undefined && assigned[2] !== undefined) values.set(assigned[1], [...(values.get(assigned[1]) ?? []), assigned[2]]);
  }
  return values;
}

interface Expanded { values: string[]; unresolved: boolean }
function choicesOf(match: RegExpExecArray, vars: Map<string, string[]>): Expanded {
  const [whole, braced, operator = '', word = '', plain] = match;
  const name = braced ?? plain ?? '';
  if (LITERAL_VARIABLES.has(name)) return { values: [whole], unresolved: false };
  const known = vars.get(name);
  if (ALTERNATE.has(operator)) return { values: [word, ''], unresolved: false };
  const fallback = DEFAULTING.has(operator) ? [word] : [];
  if (known) return { values: [...known, ...fallback], unresolved: false };
  return fallback.length ? { values: fallback, unresolved: false } : { values: [''], unresolved: true };
}
const product = (lists: string[][]): string[][] => lists.reduce<string[][]>((all, list) => all.flatMap((done) => list.map((one) => [...done, one])).slice(0, MAX_VARIANTS), [[]]);
function spliced(word: string, matches: RegExpExecArray[], picked: string[]): string {
  let text = '';
  let from = 0;
  for (const [at, match] of matches.entries()) {
    text += word.slice(from, match.index) + (picked[at] ?? '');
    from = match.index + match[0].length;
  }
  return text + word.slice(from);
}
function expandWord(word: string, vars: Map<string, string[]>): Expanded {
  const matches = [...word.matchAll(VARIABLE)];
  if (!matches.length) return { values: [word], unresolved: false };
  const choices = matches.map((match) => choicesOf(match, vars));
  return { values: product(choices.map((one) => one.values)).map((picked) => spliced(word, matches, picked)), unresolved: choices.some((one) => one.unresolved) };
}
function seenOf(piece: ShellPiece, vars: Map<string, string[]>): Seen[] {
  const words = piece.argv.flatMap(expandBraces);
  const expanded = words.map((word) => expandWord(word, vars));
  const unknown = programsAt(words).some((at) => expanded[at]?.unresolved === true || PROGRAM_SUBSTITUTED.test(words[at] ?? '') || WILDCARD_ONLY.test(baseName(words[at] ?? '')));
  return product(expanded.map((one) => one.values)).map((argv) => ({ argv: argv.filter((word, at) => word !== '' || words[at] === ''), lead: piece.lead, unknown }));
}

const hasControl = (text: string) => [...text].some((ch) => {
  const code = ch.codePointAt(0) ?? 0;
  return (code <= CONTROL_CODES.lastLow && !KEPT_CONTROLS.includes(code)) || code === CONTROL_CODES.delete;
});
function findingOf(command: string): DenyKey | null {
  if (INVISIBLE.test(command)) return 'denyInvisible';
  if (hasControl(command)) return 'denyControl';
  return command.length > MAX_COMMAND_CHARS ? 'denyUnchecked' : null;
}

export function gitOptionsEnd(argv: string[], from: number): { at: number; aliases: Map<string, string> } {
  const aliases = new Map<string, string>();
  let at = from;
  while ((argv[at] ?? '').startsWith('-')) {
    const option = argv[at] ?? '';
    const alias = option === '-c' ? GIT_ALIAS.exec(argv[at + 1] ?? '') : null;
    if (alias?.[1] && alias[2] !== undefined) aliases.set(alias[1], alias[2]);
    at += GIT_VALUE_OPTIONS.has(option) ? 2 : 1;
  }
  return { at, aliases };
}
function gitSubcommand(argv: string[], from: number): string {
  const { at, aliases } = gitOptionsEnd(argv, from);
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

interface Nested { word: string; code: boolean }
function nestedOf(pieces: Seen[]): Nested[] {
  const code = new Set(pieces.flatMap((piece) => codeWords(piece.argv)));
  const words = pieces.flatMap((piece) => piece.argv).filter((word) => nestedScript(word) && !code.has(word));
  return [...[...code].map((word) => ({ word, code: true })), ...[...new Set(words)].map((word) => ({ word, code: false }))];
}

export function seenPieces(command: string, code = true): Seen[] | null {
  const pieces = shellPieces(command);
  if (pieces.length > MAX_SIMPLE_COMMANDS) return null;
  const vars = assignmentsOf(pieces);
  const seen = pieces.flatMap((piece) => seenOf(piece, vars));
  return code ? seen : seen.map((piece) => ({ ...piece, lead: piece.lead.replaceAll(PROGRAM_OUTPUT, '') }));
}

function shellDenial(command: string, depth: number, code = true): DenyKey | null {
  const pieces = seenPieces(command, code);
  if (!pieces) return 'denyUnchecked';
  if (pieces.some((piece) => programIn(piece.argv, PRIVILEGE) !== undefined)) return 'denySudo';
  if (pieces.some((piece) => removesSystem(piece.argv))) return 'denyRmRoot';
  if (statementsOf(pieces).some(runsFetchedCode)) return 'denyPipeToShell';
  const ruled = pieces.map(floorRuleDenial).find((denial) => denial !== null);
  if (ruled) return ruled;
  const nested = nestedOf(pieces);
  if (depth >= MAX_SHELL_NESTING) return nested.length ? 'denyUnchecked' : null;
  for (const one of nested) {
    const denial = shellDenial(one.word, depth + 1, one.code);
    if (denial) return denial;
  }
  return null;
}

function hasUnknownProgram(command: string, depth: number, code = true): boolean {
  const pieces = seenPieces(command, code) ?? [];
  if (pieces.some((piece) => piece.unknown || piece.lead.includes(PROGRAM_OUTPUT))) return true;
  return depth < MAX_SHELL_NESTING && nestedOf(pieces).some((one) => hasUnknownProgram(one.word, depth + 1, one.code));
}

const readable = (command: string) => command.normalize('NFKC');
export const commandDenial = (command: string): DenyKey | null => findingOf(command) ?? shellDenial(readable(command), 0) ?? gitDenial(readable(command));
export const unknownProgram = (command: string): boolean => hasUnknownProgram(readable(command), 0);
